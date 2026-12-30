// --diagnose and --self-test.

internal sealed partial class Engine {
    public async Task DiagnoseAsync() {
        RefreshTools();
        Console.WriteLine("Bridge prototype diagnosis (local paths and secrets intentionally omitted)");
        Console.WriteLine($".NET={Environment.Version}; Windows={OperatingSystem.IsWindows()}; wallpaperEngineFound={wallpaperExe is not null}; wallpaperEngineRunning={IsEngineRunning()}; ffmpegFound={await HasTool(ffmpeg)}; ffprobeFound={await HasTool(ffprobe)}");
        var candidate = await DetectAsync(CancellationToken.None);
        Console.WriteLine($"WallpaperDetected={candidate is not null}; detectionReason={detectionReason}; type={(candidate is null ? "unknown" : Path.GetExtension(candidate).ToLowerInvariant())}");
        Console.WriteLine($"DetectionCapture={captureSummary} (character counts only; no wallpaper paths)");
        Console.WriteLine("No account data accessed. Logs remain in your local AppData directory.");
    }
    public async Task<int> SelfTestAsync() {
        RefreshTools();
        var ffmpegOk = await HasTool(ffmpeg);
        var ffprobeOk = await HasTool(ffprobe);
        var cacheOk = true; var cacheDetail = "PASS";
        try {
            var probe = Path.Combine(dataDir,"selftest-write.tmp");
            File.WriteAllText(probe,"ok");
            if(File.ReadAllText(probe)!="ok")throw new Exception("cache read mismatch");
            var full = Path.GetFullPath(probe);
            bool Same(string? candidate) => string.Equals(candidate, full, StringComparison.OrdinalIgnoreCase);
            const string startup = "\x1b[?9001h\x1b[?1004h\x1b[?25l\x1b[2J\x1b[m\x1b[H";
            if(!Same(ParseDetectedPath("not-a-path\r\n\x1b[32m"+probe+"\x1b[0m\r\n"))) throw new Exception("detector path parsing mismatch");
            // ConPTY startup traffic plus a path printed without a trailing newline.
            if(!Same(ParseDetectedPath(startup+"\x1b]0;title\x07\x1b[?25h"+probe+"\x1b[?25l"))) throw new Exception("detector missed a path among terminal sequences");
            // A window title can contain the client's own executable path; it is not a wallpaper.
            if(ParseDetectedPath(startup+"\x1b]0;"+probe+"\x07\x1b[?25h") is not null) throw new Exception("detector accepted a window title");
            // ST-terminated title followed by a BEL-terminated one must not swallow the path between them.
            if(!Same(ParseDetectedPath("\x1b]0;a\x1b\\"+probe+"\r\n\x1b]0;b\x07"))) throw new Exception("detector lost a path between title sequences");
            if(ParseDetectedPath(startup) is not null) throw new Exception("detector accepted terminal startup traffic");
            // The client prints without a newline, so a doubled write reads "P"+"P". Accept only an exact doubled valid path.
            if(!Same(ParseDetectedPath(probe+probe))) throw new Exception("detector duplicated-path parsing mismatch");
            if(ParseDetectedPath(probe+probe+"x") is not null) throw new Exception("detector accepted ambiguous path");
            if(ParseDetectedPath("not-a-path\n127.0.0.1\n")=="127.0.0.1")throw new Exception("detector accepted invalid path");
            // Probe grace: brief failures keep the last good source; a sustained failure pauses probing.
            var gate = new DetectionGrace(3, TimeSpan.FromSeconds(30));
            var t0 = DateTimeOffset.UtcNow;
            if(gate.Failure(t0) is not null || !gate.InLockout(t0.AddSeconds(1))) throw new Exception("grace: failure without history must pause");
            gate.Reset();
            gate.Success("A");
            if(gate.Failure(t0)!="A" || gate.Failure(t0)!="A" || gate.Failure(t0)!="A") throw new Exception("grace: three failures must keep the last source");
            if(gate.Failure(t0) is not null || !gate.InLockout(t0.AddSeconds(29)) || gate.InLockout(t0.AddSeconds(31))) throw new Exception("grace: fourth failure must pause for 30 s");
            gate.Success("B");
            if(gate.Failure(t0)!="B") throw new Exception("grace: success must reset the failure count");
            // Unsupported-source classification: whitelisted labels only, and Scene/Web never resolve to a video.
            var kindDir = Path.Combine(dataDir,"selftest-kind-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(kindDir);
            try {
                var pkg = Path.Combine(kindDir,"scene.pkg"); File.WriteAllText(pkg,"x");
                File.WriteAllText(Path.Combine(kindDir,"project.json"),"{\"type\":\"Scene\",\"title\":\"<script>\"}");
                if(ClassifyUnsupported(pkg)!="Scene" || ResolveVideo(pkg) is not null) throw new Exception("classify: scene project");
                File.WriteAllText(Path.Combine(kindDir,"project.json"),"{\"type\":\"web\"}");
                if(ClassifyUnsupported(pkg)!="Web") throw new Exception("classify: web project");
                File.WriteAllText(Path.Combine(kindDir,"project.json"),"{\"type\":\"<b>evil</b>\"}");
                if(ClassifyUnsupported(pkg)!="Scene") throw new Exception("classify: unknown type must fall back to extension");
                File.Delete(Path.Combine(kindDir,"project.json"));
                var other = Path.Combine(kindDir,"thing.bin"); File.WriteAllText(other,"x");
                if(ClassifyUnsupported(other)!="Unknown") throw new Exception("classify: unknown");
                File.WriteAllText(Path.Combine(kindDir,"project.json"),"not json");
                if(ClassifyUnsupported(other)!="Unknown") throw new Exception("classify: malformed project.json");
            } finally { try{Directory.Delete(kindDir,true);}catch{} }
            // Scene preview resolution: only a real, bounded preview.gif beside a Scene/Web item.
            var prevDir = Path.Combine(dataDir,"selftest-prev-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(prevDir);
            try {
                var scenePkg = Path.Combine(prevDir,"scene.pkg"); File.WriteAllText(scenePkg,"x");
                File.WriteAllText(Path.Combine(prevDir,"project.json"),"{\"type\":\"scene\"}");
                if(ResolveScenePreview(scenePkg) is not null) throw new Exception("preview: none present must be null");
                File.WriteAllText(Path.Combine(prevDir,"preview.jpg"),"x");
                if(ResolveScenePreview(scenePkg) is not null) throw new Exception("preview: static image must not count");
                File.WriteAllText(Path.Combine(prevDir,"preview.gif"),"GIF89a");
                var found = ResolveScenePreview(scenePkg);
                if(found is null || !string.Equals(Path.GetFileName(found),"preview.gif",StringComparison.OrdinalIgnoreCase)) throw new Exception("preview: gif must resolve");
                File.WriteAllText(Path.Combine(prevDir,"project.json"),"{\"type\":\"video\"}");
                if(ResolveScenePreview(scenePkg) is not null) throw new Exception("preview: only Scene/Web items may use a preview");
                File.WriteAllText(Path.Combine(prevDir,"project.json"),"{\"type\":\"web\"}");
                if(ResolveScenePreview(scenePkg) is null) throw new Exception("preview: web item with gif must resolve");
                File.WriteAllText(Path.Combine(prevDir,"preview.gif"),"");
                if(ResolveScenePreview(scenePkg) is not null) throw new Exception("preview: empty gif must not count");
            } finally { try{Directory.Delete(prevDir,true);}catch{} }
            // ResolveVideo must not adopt an unrelated video that merely sits beside a non-video file.
            var rvDir = Path.Combine(dataDir,"selftest-rv-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(rvDir);
            try {
                var img = Path.Combine(rvDir,"photo.jpg"); File.WriteAllText(img,"x");
                var vid = Path.Combine(rvDir,"clip.mp4"); File.WriteAllText(vid,"x");
                bool Is(string? a, string b) => string.Equals(a,b,StringComparison.OrdinalIgnoreCase);
                if(ResolveVideo(img) is not null) throw new Exception("resolve: bare image must not adopt a neighbouring video");
                if(!Is(ResolveVideo(vid),vid)) throw new Exception("resolve: video file resolves to itself");
                if(!Is(ResolveVideo(rvDir),vid)) throw new Exception("resolve: item folder falls back to its video");
                File.WriteAllText(Path.Combine(rvDir,"project.json"),"{\"type\":\"video\"}");
                if(!Is(ResolveVideo(img),vid)) throw new Exception("resolve: project.json video item falls back to its video");
                File.WriteAllText(Path.Combine(rvDir,"project.json"),"{\"type\":\"scene\"}");
                if(ResolveVideo(img) is not null) throw new Exception("resolve: scene item must not resolve to a video");
                File.WriteAllText(Path.Combine(rvDir,"project.json"),"{\"type\":\"video\", // note\n \"file\":\"clip.mp4\",}");
                if(!Is(ResolveVideo(img),vid)) throw new Exception("resolve: comments and trailing commas must parse");
                // Completion marker: size-bound, so a damaged or legacy rendition is revalidated.
                var rend = Path.Combine(rvDir,"r.webm"); var mark = rend+".ok";
                File.WriteAllBytes(rend,new byte[7]);
                if(HasCompletionMarker(rend,mark)) throw new Exception("marker: absent marker must not validate");
                WriteCompletionMarker(rend,mark);
                if(!HasCompletionMarker(rend,mark)) throw new Exception("marker: matching size must validate");
                File.WriteAllBytes(rend,new byte[6]);
                if(HasCompletionMarker(rend,mark)) throw new Exception("marker: changed size must not validate");
                if(ScaledTimeout(null,60000,500,120000,1800000)!=120000 || ScaledTimeout(600,60000,500,120000,1800000)!=360000 ||
                   ScaledTimeout(99999,60000,500,120000,1800000)!=1800000) throw new Exception("timeout scaling");
                // Quality profile pin: a silent revert to VP8/720p would otherwise still
                // pass the end-to-end encode check. The profile tag is part of the cache
                // fingerprint, so changing it also invalidates older renditions.
                var renditionArgs=RenditionArgs("source","output",false);
                if(!renditionArgs.Any(a=>a.Contains("libvpx-vp9",StringComparison.Ordinal)) ||
                   !renditionArgs.Any(a=>a.Contains("crf",StringComparison.Ordinal)) ||
                   !renditionArgs.Any(a=>a.Contains("1920",StringComparison.Ordinal)) ||
                   string.IsNullOrEmpty(EncoderProfile))
                    throw new Exception("encoder profile: VP9 1080p expected");
                // Midpoint anchor (review finding 2): halve a slow-poll transition lag, fall
                // back to the current probe without history, and clamp a backwards clock.
                var at=DateTimeOffset.FromUnixTimeMilliseconds(1_000_000);
                if(MidpointAnchorMs(at.AddSeconds(-6),at)!=at.AddSeconds(-3).ToUnixTimeMilliseconds())
                    throw new Exception("anchor: midpoint");
                if(MidpointAnchorMs(null,at)!=at.ToUnixTimeMilliseconds())
                    throw new Exception("anchor: first observation");
                if(MidpointAnchorMs(at.AddSeconds(5),at)!=at.ToUnixTimeMilliseconds())
                    throw new Exception("anchor: backwards clock");
            } finally { try{Directory.Delete(rvDir,true);}catch{} }
            // Cache pruning keeps the current fingerprint, drops least-recently-used groups and abandoned partials.
            var pruneDir = Path.Combine(dataDir,"selftest-prune-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(pruneDir);
            try {
                void Make(string name,int bytes,int ageMinutes){var f=Path.Combine(pruneDir,name);File.WriteAllBytes(f,new byte[bytes]);File.SetLastWriteTimeUtc(f,DateTime.UtcNow.AddMinutes(-ageMinutes));}
                Make("aaaaaaaaaaaa.webm",10,300);Make("aaaaaaaaaaaa.jpg",1,300);
                Make("bbbbbbbbbbbb.webm",10,200);
                Make("cccccccccccc.webm",10,100);
                Make("dddddddddddd.webm.partial-x.webm",5,600);
                // Cap 25: dropping only the oldest group (11 bytes) is enough; the middle group must survive.
                PruneCacheCore(pruneDir,"cccccccccccc",25);
                var left = Directory.EnumerateFiles(pruneDir).Select(f=>Path.GetFileName(f)).OrderBy(n=>n,StringComparer.Ordinal).ToArray();
                if(left.Length!=2 || left[0]!="bbbbbbbbbbbb.webm" || left[1]!="cccccccccccc.webm") throw new Exception("prune: must evict least-recently-used groups first and drop stale partials");
            } finally { try{Directory.Delete(pruneDir,true);}catch{} }
            File.Delete(probe);
        } // Authored check labels (plain Exception) carry no paths; anything else is reported by type name only.
        catch(Exception ex) { cacheOk=false; cacheDetail="FAIL("+(ex.GetType()==typeof(Exception) ? ex.Message : ex.GetType().Name)+")"; }
        // End-to-end Scene-preview check with the real FFmpeg arguments: encode, completeness, and a pinned demuxer.
        var previewDetail = "SKIP";
        if(ffmpegOk && ffprobeOk) {
            var pvDir = Path.Combine(dataDir,"selftest-pv-"+Guid.NewGuid().ToString("N"));
            try {
                Directory.CreateDirectory(pvDir);
                var gif = Path.Combine(pvDir,"preview.gif");
                File.WriteAllBytes(gif,Convert.FromBase64String(PreviewFixtureBase64));
                var outFile = Path.Combine(pvDir,"out.webm");
                var enc = await ProcessAsync(ffmpeg!,RenditionArgs(gif,outFile,true).Select(a=>a=="__OUTPUT__"?outFile:a),60000,CancellationToken.None);
                if(enc.Exit!=0 || !File.Exists(outFile)) throw new Exception("preview encode failed");
                if(!await ProxyCompleteAsync(gif,outFile,CancellationToken.None,true,null)) throw new Exception("preview rendition failed completeness check");
                var fake = Path.Combine(pvDir,"fake.gif"); File.Copy(outFile,fake); // a WebM named .gif
                var badOut = Path.Combine(pvDir,"bad.jpg");
                var bad = await ProcessAsync(ffmpeg!,PosterArgs(fake,"0",true).Select(a=>a=="__OUTPUT__"?badOut:a),60000,CancellationToken.None);
                if(bad.Exit==0 && File.Exists(badOut)) throw new Exception("preview demuxer is not pinned to gif");
                previewDetail = "PASS";
            } catch(Exception ex) {
                previewDetail = "FAIL("+(ex.GetType()==typeof(Exception) ? ex.Message : ex.GetType().Name)+")";
            } finally { try{Directory.Delete(pvDir,true);}catch{} }
        }
        var engineState = wallpaperExe is null ? "NOT INSTALLED" : IsEngineRunning() ? "RUNNING" : "NOT RUNNING";
        var ok = cacheOk && ffmpegOk && ffprobeOk && !previewDetail.StartsWith("FAIL",StringComparison.Ordinal);
        Console.WriteLine($"selftest cache={cacheDetail} ffmpeg={(ffmpegOk?"PASS":"FAIL")} ffprobe={(ffprobeOk?"PASS":"FAIL")} previewEncode={previewDetail} WallpaperEngine={engineState}");
        Console.WriteLine($"selftest result={(ok?"PASS":"FAIL")} (WallpaperEngine not running is not a self-test failure)");
        return ok ? 0 : 1;
    }
}
