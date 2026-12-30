// FFmpeg renditions, the media cache and the state snapshot.
using System.Globalization;

internal sealed partial class Engine {
    // ffmpeg/ffprobe input options. A Scene preview is pinned to the GIF demuxer: FFmpeg otherwise detects the container
    // from content, so any file named preview.gif could be parsed as another (more complex) format.
    private static string[] InputArgs(bool preview) =>
        preview ? new[]{"-protocol_whitelist","file","-f","gif"} : new[]{"-protocol_whitelist","file"};
    private static string[] PosterArgs(string video,string seek,bool preview) =>
        new[]{"-nostdin","-v","error","-y","-ss",seek}.Concat(InputArgs(preview))
            .Concat(new[]{"-i",video,"-frames:v","1","-vf","scale=320:-2","-q:v","4","__OUTPUT__"}).ToArray();
    private static string[] PaletteArgs(string video,string seek,bool preview) =>
        new[]{"-nostdin","-v","error","-y","-ss",seek}.Concat(InputArgs(preview))
            .Concat(new[]{"-i",video,"-frames:v","1","-vf","scale=8:8","-pix_fmt","rgb24","-f","rawvideo","__OUTPUT__"}).ToArray();
    private static string[] RenditionArgs(string video,string output,bool preview) =>
        new[]{"-nostdin","-v","error","-y"}.Concat(InputArgs(preview))
            .Concat(new[]{"-i",video,"-an","-vf",
                // The even-dimension second scale applies to every source, not just GIF previews:
                // force_original_aspect_ratio=decrease does not guarantee even width/height and
                // libvpx rejects odd dimensions — the same normalization the preview and canvas
                // rendition paths already carry.
                // 1080p cap and VP9 (v0.2.8 quality round): resolution was the dominant quality
                // lever (720p stretched to 1.5x at 1080p and 2x at 1440p), so the copy now renders
                // up to the window's native 1920x1080 box. fps is preserved up to 30 and capped
                // above it — the old forced fps=24 only threw motion away.
                "scale=w=1920:h=1080:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,fps='min(source_fps,30)'",
                // VP9 constant quality replaced realtime VP8: at the same size the codec and
                // preset are a small gain, but the resolution cap is the real one. CRF 32 with
                // -b:v 0 is pure constant-quality mode (Google's VP9 guide calls 33 "good
                // quality"). row-mt lets libvpx use multiple cores; no -threads cap.
                "-c:v","libvpx-vp9","-row-mt","1","-deadline","good","-cpu-used","4",
                "-crf","32","-b:v","0","-pix_fmt","yuv420p",output}).ToArray();
    // Timeouts that grow with the media length, so a long wallpaper is not failed (and its cache deleted) by a fixed cap.
    private static int ScaledTimeout(double? seconds,double baseMs,double perSecondMs,double minMs,double maxMs) =>
        (int)Math.Clamp(baseMs+(seconds??0)*perSecondMs,minMs,maxMs);
    private async Task<double?> MediaDurationAsync(string path, CancellationToken ct, bool preview=false) {
        if(!await HasTool(ffprobe)) return null;
        try {
            var args=new[]{"-v","error"}.Concat(InputArgs(preview)).Concat(new[]{"-show_entries","format=duration","-of","default=noprint_wrappers=1:nokey=1",path});
            var r=await ProcessAsync(ffprobe!,args,12000,ct);
            return r.Exit==0 && double.TryParse(r.Out.Trim(),NumberStyles.Float,CultureInfo.InvariantCulture,out var seconds) &&
                double.IsFinite(seconds) && seconds>0 ? seconds : null;
        }catch(OperationCanceledException){throw;}
        catch{return null;}
    }
    private async Task<bool> ProxyCompleteAsync(string source,string rendition,CancellationToken ct,bool sourceIsPreview=false,double? knownSourceDuration=null) {
        if(!File.Exists(rendition) || new FileInfo(rendition).Length==0)return false;
        var src=knownSourceDuration ?? await MediaDurationAsync(source,ct,sourceIsPreview);
        var dest=await MediaDurationAsync(rendition,ct);
        // Fail closed: a WebM proxy should only be cached when duration can be verified.
        if(!src.HasValue || !dest.HasValue || Math.Abs(src.Value-dest.Value)>Math.Max(0.75,src.Value*0.03))return false;
        return await DecodesCompletelyAsync(rendition,ct,src.Value);
    }
    private async Task<bool> DecodesCompletelyAsync(string path,CancellationToken ct,double? seconds=null) {
        if(!await HasTool(ffprobe))return false;
        try {
            // A truncated Matroska file can still expose its original duration header, so duration alone
            // is insufficient. Counting every video frame fails closed on truncated/corrupt renditions.
            var r=await ProcessAsync(ffprobe!,new[]{"-v","error","-count_frames","-select_streams","v:0","-show_entries","stream=nb_read_frames","-of","default=noprint_wrappers=1:nokey=1",path},
                ScaledTimeout(seconds,60000,500,120000,1800000),ct);
            return r.Exit==0 && string.IsNullOrWhiteSpace(r.Error) &&
                long.TryParse(r.Out.Trim(),NumberStyles.Integer,CultureInfo.InvariantCulture,out var frames) && frames>0;
        }catch(OperationCanceledException){throw;}
        catch{return false;}
    }
    // A rendition is built under a temporary name and renamed only after verification, so a file at its final path is
    // complete by construction. The marker records the verified size: a matching size skips the (slow) full decode on
    // every re-selection, while a missing or mismatched marker (legacy or damaged file) forces full validation.
    private static bool HasCompletionMarker(string file,string marker) {
        try {
            return File.Exists(file) && File.Exists(marker) && new FileInfo(file).Length>0 &&
                File.ReadAllText(marker).Trim()==new FileInfo(file).Length.ToString(CultureInfo.InvariantCulture);
        } catch { return false; }
    }
    private static void WriteCompletionMarker(string file,string marker) {
        try { File.WriteAllText(marker,new FileInfo(file).Length.ToString(CultureInfo.InvariantCulture)); } catch { }
    }
    private static void TouchQuietly(string path) {
        try { if(File.Exists(path)) File.SetLastWriteTimeUtc(path,DateTime.UtcNow); } catch { }
    }
    // Keeps the cache under maxBytes by deleting whole least-recently-used fingerprints (never the current one) and
    // removes abandoned partial files. A group's recency is the newest write time among its files.
    private static int PruneCacheCore(string cacheDir,string keepFingerprint,long maxBytes) {
        int removed=0;
        foreach(var f in Directory.EnumerateFiles(cacheDir,"*.partial*")) {
            try { if(DateTime.UtcNow-File.GetLastWriteTimeUtc(f)>TimeSpan.FromHours(6)){File.Delete(f);removed++;} }
            catch(IOException){} catch(UnauthorizedAccessException){}
        }
        var groups=Directory.EnumerateFiles(cacheDir).Where(f=>!Path.GetFileName(f).Contains(".partial",StringComparison.Ordinal))
            .GroupBy(f=>Path.GetFileName(f).Split('.')[0],StringComparer.OrdinalIgnoreCase)
            .Select(g=>(Key:g.Key,Files:g.ToList(),Size:g.Sum(f=>new FileInfo(f).Length),Used:g.Max(f=>File.GetLastWriteTimeUtc(f)))).ToList();
        var total=groups.Sum(g=>g.Size);
        foreach(var g in groups.Where(x=>!string.Equals(x.Key,keepFingerprint,StringComparison.OrdinalIgnoreCase)).OrderBy(x=>x.Used)) {
            if(total<=maxBytes)break;
            foreach(var f in g.Files){try{File.Delete(f);removed++;}catch(IOException){}catch(UnauthorizedAccessException){}}
            total-=g.Size;
        }
        return removed;
    }
    private void PruneCache(string cacheDir,string keepFingerprint) {
        try { var n=PruneCacheCore(cacheDir,keepFingerprint,MaxCacheBytes); if(n>0)Log("cache_pruned",$"removed={n}"); }
        catch(Exception ex) when(ex is IOException or UnauthorizedAccessException){}
    }
    private bool IsCurrent(string source,int generation)=>lastSource==source && prepGen==generation;
    private async Task<bool> GenerateCachedAsync(string tool,string[] ffargs,string target,int timeout,CancellationToken ct) {
        var temp=target+".partial-"+Guid.NewGuid().ToString("N")+Path.GetExtension(target);
        try {
            var args=ffargs.Select(a=>a=="__OUTPUT__"?temp:a).ToArray();
            var result=await ProcessAsync(tool,args,timeout,ct);
            if(result.Exit!=0 || !File.Exists(temp) || new FileInfo(temp).Length==0)return false;
            File.Move(temp,target,true);return true;
        } finally {try{File.Delete(temp);}catch{}}
    }

    // `prepareCts` is the cancellation source this preparation was started with; the task disposes it
    // when it finishes, so neither a superseded nor a completed preparation can use a disposed token.
    private async Task PrepareAsync(string source, CancellationToken ct, int gen, CancellationTokenSource prepareCts) {
        try {
            RefreshTools(); // Allows recovery after FFmpeg is installed while the helper is running.
            var video=ResolveVideo(source);
            var isPreview=false;
            if(video is null) {
                var preview=ResolveScenePreview(source);
                if(preview is not null){video=preview;isPreview=true;}
            }
            if(video is null){
                var kind=ClassifyUnsupported(source);
                lock(gate){if(IsCurrent(source,gen)){
                    status="Unsupported wallpaper";currentType=kind;
                    message=kind=="Unknown"
                        ? "Active wallpaper is not a supported Video file (.mp4/.webm). Supported: Video wallpapers and Scene preview GIFs."
                        : kind=="Video"
                        ? "Active wallpaper is a Video item, but no .mp4/.webm file was found in it; other video formats are not supported."
                        : $"Active wallpaper type: {kind}. Supported: Video wallpapers, and Scene/Web items that ship a preview.gif; this item has neither.";
                    retryAfter=DateTimeOffset.MaxValue;}}
                return;
            }
            var info=new FileInfo(video);
            if(info.Length>2L*1024*1024*1024)throw new PrepareException("Video exceeds prototype 2GiB limit");
            var fingerprint=ShortHash(video+info.Length+info.LastWriteTimeUtc.Ticks+EncoderProfile);
            var cache=Path.Combine(dataDir,"cache");Directory.CreateDirectory(cache);
            var poster=Path.Combine(cache,fingerprint+".jpg");
            var palette=Path.Combine(cache,fingerprint+".rgb");
            var duration=await MediaDurationAsync(video,ct,isPreview);
            var seek=duration.HasValue?Math.Min(5,Math.Max(0,duration.Value*0.20)):0;
            var seekString=seek.ToString("0.###",CultureInfo.InvariantCulture);
            if(!File.Exists(poster)&&await HasTool(ffmpeg)) {
                await GenerateCachedAsync(ffmpeg!,PosterArgs(video,seekString,isPreview),poster,15000,ct);
            }
            if(!File.Exists(palette)&&await HasTool(ffmpeg)) {
                var made=await GenerateCachedAsync(ffmpeg!,PaletteArgs(video,seekString,isPreview),palette,15000,ct);
                if(made && new FileInfo(palette).Length!=192)File.Delete(palette);
            }
            string paletteColor="#252525";
            if(File.Exists(palette)) {
                var rgb=await File.ReadAllBytesAsync(palette,ct);
                if(rgb.Length==192) {
                    long red=0,green=0,blue=0;for(var i=0;i<rgb.Length;i+=3){red+=rgb[i];green+=rgb[i+1];blue+=rgb[i+2];}
                    var n=rgb.Length/3;paletteColor=$"#{red/n:X2}{green/n:X2}{blue/n:X2}";
                }
            }
            lock(gate){if(IsCurrent(source,gen)){
                color=paletteColor;stillFile=File.Exists(poster)?poster:null;currentType=isPreview?"Scene preview":"Video";
                status="Preparing video";message="Generating a WebM rendition if necessary";
                // Publish the poster/palette immediately; a cold proxy build must not delay Still/Color.
                rev=Guid.NewGuid().ToString("N");
            }}
            var rendition=Path.Combine(cache,fingerprint+".webm");
            bool direct=Path.GetExtension(video).Equals(".webm",StringComparison.OrdinalIgnoreCase);
            if(direct && await HasTool(ffprobe)) {
                var inspect=await ProcessAsync(ffprobe!,new[]{"-v","error","-protocol_whitelist","file","-select_streams","v:0","-show_entries","stream=codec_name,pix_fmt,width,height,r_frame_rate","-of","default=noprint_wrappers=1",video},10000,ct);
                var metadata=inspect.Out.Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries).Select(x=>x.Trim()).ToArray();
                int num(string prefix) => int.TryParse(metadata.FirstOrDefault(x=>x.StartsWith(prefix,StringComparison.Ordinal))?.Substring(prefix.Length),out var val)?val:0;
                var rate=metadata.FirstOrDefault(x=>x.StartsWith("r_frame_rate=",StringComparison.Ordinal))?.Substring("r_frame_rate=".Length)??"0/1";
                var parts=rate.Split('/');
                double fps=0;
                if(parts.Length==2 && double.TryParse(parts[0],NumberStyles.Float,CultureInfo.InvariantCulture,out var n) &&
                   double.TryParse(parts[1],NumberStyles.Float,CultureInfo.InvariantCulture,out var d) && d>0)fps=n/d;
                direct=inspect.Exit==0 && (metadata.Contains("codec_name=vp8")||metadata.Contains("codec_name=vp9")) &&
                    metadata.Contains("pix_fmt=yuv420p") && num("width=")>0 && num("width=")<=1920 &&
                    num("height=")>0 && num("height=")<=1080 && fps>0 && fps<=30.1;
            } else if(direct)direct=false; // Never assume file extension proves compatibility.
            if(direct)rendition=video;
            else {
                var okMarker=rendition+".ok";
                if(File.Exists(rendition)) {
                    if(HasCompletionMarker(rendition,okMarker)) TouchQuietly(okMarker);
                    else if(await ProxyCompleteAsync(video,rendition,ct,isPreview,duration)) WriteCompletionMarker(rendition,okMarker);
                    else { File.Delete(rendition); try{File.Delete(okMarker);}catch{} }
                }
                if(!File.Exists(rendition)) {
                if(!await HasTool(ffmpeg))throw new PrepareException("FFmpeg missing: set SWB_FFMPEG_DIR or install ffmpeg");
                var temp=rendition+".partial-"+Guid.NewGuid().ToString("N")+".webm";
                try {
                    // VP9 good takes ~2.7x realtime on 2 cores; the timeout budget grows with
                    // media length so a long wallpaper is not failed (and its cache deleted) by
                    // the slower preset.
                    var result=await ProcessAsync(ffmpeg!,RenditionArgs(video,temp,isPreview),ScaledTimeout(duration,180000,3000,600000,7200000),ct);
                    if(result.Exit!=0 || !await ProxyCompleteAsync(video,temp,ct,isPreview,duration))throw new PrepareException("FFmpeg proxy build failed or output duration mismatched");
                    File.Move(temp,rendition,true);
                    WriteCompletionMarker(rendition,okMarker);
                }finally{try{File.Delete(temp);}catch{}}
                }
            }
            ct.ThrowIfCancellationRequested();
            lock(gate){if(IsCurrent(source,gen)){mediaFile=rendition;sourceDurationSec=duration;status="Live ready";message=isPreview?"Approximate Scene preview (looping preview.gif, not the real wallpaper); Spotify integration must be verified":"WebM ready; Spotify integration must be verified";preparationFailures=0;retryAfter=DateTimeOffset.MinValue;rev=Guid.NewGuid().ToString("N");}}
            Log("media_ready",$"sourceId={fingerprint} rendition={(direct?"direct":"proxy")}");
            TouchQuietly(poster);
            PruneCache(cache,fingerprint);
        } catch(OperationCanceledException){Log("preparation_cancelled");}
        catch(Exception ex){
            lock(gate) {
                if(IsCurrent(source,gen)) {
                    preparationFailures++;
                    status="Media unavailable";
                    // Only messages authored for PrepareException are shown; framework exceptions show their type name only.
                    string reason = ex is PrepareException ? ex.Message : ex.GetType().Name;
                    if(preparationFailures >= MaxPreparationFailures) {
                        retryAfter=DateTimeOffset.MaxValue;
                        message=$"{reason}; automatic retries exhausted ({MaxPreparationFailures}). Use Retry or change wallpaper.";
                    } else {
                        var delaySeconds = 15 * (1 << (preparationFailures - 1));
                        retryAfter=DateTimeOffset.UtcNow.AddSeconds(delaySeconds);
                        message=$"{reason}; retry {preparationFailures}/{MaxPreparationFailures} after {delaySeconds}s";
                    }
                }
            }
            Log("preparation_error",ex.GetType().Name);
        }
        finally {
            lock(gate) {
                // A finished task clears the field so a later change never cancels its disposed CTS.
                if (ReferenceEquals(prepare,prepareCts)) prepare=null;
                if (IsCurrent(source,gen)) preparing=false;
            }
            prepareCts.Dispose();
        }
    }
    public object Snapshot(string key,int port) {
        lock(gate) {
            return new {status,message,type=currentType,color,revision=rev,mediaUrl=mediaFile is not null ? $"http://127.0.0.1:{port}/v1/media?key={key}" : null,
                stillUrl=stillFile is not null ? $"http://127.0.0.1:{port}/v1/still?key={key}" : null,
                monitor, automaticDetection=overrideFile is null, detection=detectionReason, lastSourceId=lastSource is null ? null : ShortHash(lastSource),
                wallpaperChangedAt, sourceDurationSec, phaseSyncable=currentType=="Video"};
        }
    }
    public string? GetMediaPath(){lock(gate)return mediaFile;}
    public string? GetStillPath(){lock(gate)return stillFile;}
}

// Messages of this type are authored for display and never contain paths or file content.
internal sealed class PrepareException : Exception {
    public PrepareException(string message) : base(message) { }
}
