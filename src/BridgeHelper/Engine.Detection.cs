// Which wallpaper is active, the polling loop and Next wallpaper.
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

internal sealed partial class Engine {
    private static readonly System.Text.RegularExpressions.Regex TerminalSequences = new(
        @"\x1B\[[0-9;?]*[ -/]*[@-~]|\x1B\][^\x07\x1B]*(?:\x07|\x1B\\)|\x1B[()][0-9A-Za-z]|\x1B[=>78cDEHMN]",
        System.Text.RegularExpressions.RegexOptions.Compiled);
    private static readonly System.Text.RegularExpressions.Regex ControlCharacters = new(
        @"[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]", System.Text.RegularExpressions.RegexOptions.Compiled);
    // Removes pseudoconsole control traffic (modes, cursor moves, window-title OSC) so only text the
    // client actually printed remains. A window title can hold the client's own executable path and
    // must never be mistaken for a wallpaper.
    private static string StripTerminalSequences(string output) =>
        ControlCharacters.Replace(TerminalSequences.Replace(output, ""), "");
    // Counts only; never content. "visible" counts non-whitespace characters left after stripping.
    private static string DescribeCapture(string label, string output, string status) {
        var visible = StripTerminalSequences(output);
        var lines = visible.Split(new[]{'\r','\n'}, StringSplitOptions.RemoveEmptyEntries).Count(l => !string.IsNullOrWhiteSpace(l));
        var chars = visible.Count(c => !char.IsWhiteSpace(c));
        return $"{label}(raw={output.Length},visible={chars},lines={lines},status={status})";
    }
    private static string? ParseDetectedPath(string output) {
        // Never infer a wallpaper by scanning disk or from stale configuration:
        // validate only paths present in the client's own output.
        foreach(var line in StripTerminalSequences(output).Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries)) {
            var candidate=line.Trim().Trim('"').Trim();
            if (candidate.Length==0) continue;
            if (IsExistingAbsolutePath(candidate)) return Path.GetFullPath(candidate);
            // The client prints without a trailing newline, so a doubled write (or two probes
            // sharing one console) reads "P"+"P". Collapse only an exact doubled string whose
            // half names a real existing path; unequal or truncated text is never accepted.
            if (candidate.Length % 2 != 0) continue;
            var half=candidate.Length/2;
            if (string.Equals(candidate[..half], candidate[half..], StringComparison.Ordinal)
                && IsExistingAbsolutePath(candidate[..half]))
                return Path.GetFullPath(candidate[..half]);
        }
        return null;
    }
    private static bool IsExistingAbsolutePath(string path) {
        try {
            return Path.IsPathFullyQualified(path) && (File.Exists(path) || Directory.Exists(path));
        } catch (ArgumentException) { return false; }
          catch (NotSupportedException) { return false; }
          catch (System.Security.SecurityException) { return false; }
    }
    private async Task<(string? Path,string Reason)> ProbeAsync(CaptureMethod method, StringBuilder notes, CancellationToken ct) {
        if (method == CaptureMethod.Cli) {
            try {
                var r=await ProcessAsync(wallpaperExe!,new[]{"-control","getWallpaper","-monitor",monitor.ToString(CultureInfo.InvariantCulture)},5000,ct);
                notes.Append(DescribeCapture("cli",r.Out,"exit-"+r.Exit)).Append(';');
                var found=r.Exit==0 ? ParseDetectedPath(r.Out) : null;
                if(found is not null) return (found,"cli-ok");
                return (null, r.Exit==0 ? "cli-output-empty-or-invalid" : "cli-exit-"+r.Exit);
            } catch(Exception ex) when(ex is not OperationCanceledException) {
                notes.Append("cli(error=").Append(ex.GetType().Name).Append(");");
                return (null,"cli-"+ex.GetType().Name);
            }
        }
        var viaCmd = method == CaptureMethod.PtyViaCmd;
        if (method == CaptureMethod.ConfigJson) {
            var (cfgPath,cfgReason)=TryDetectFromConfigJson();
            notes.Append("config-json(").Append(cfgReason).Append(");");
            return (cfgPath,cfgReason);
        }
        var result=await WindowsPseudoConsole.QueryAsync(wallpaperExe!,monitor,6000,viaCmd,ct);
        notes.Append(DescribeCapture(viaCmd ? "pty-cmd" : "pty-direct",result.Output,result.Reason)).Append(';');
        if(!result.Completed) return (null,result.Reason);
        var path=ParseDetectedPath(result.Output);
        if(path is not null) return (path, viaCmd ? "pty-cmd-ok" : "pty-ok");
        return (null, StripTerminalSequences(result.Output).Trim().Length==0 ? "pty-no-visible-output" : "pty-no-usable-path");
    }
    // Wallpaper Engine also records the currently selected wallpaper for each monitor in its own
    // config.json (next to wallpaper64.exe). Reading that file spawns no process, so it stays safe
    // on every poll — including machines where the console probes cannot see Wallpaper Engine's
    // output. Only the reason token reaches the log; wallpaper paths are never echoed.
    private (string? Path,string Reason) TryDetectFromConfigJson() {
        if(wallpaperExe is null) return (null,"config-json-unavailable");
        string cfgFile;
        try{cfgFile=Path.Combine(Path.GetDirectoryName(wallpaperExe)!,"config.json");}
        catch(Exception ex) when(ex is ArgumentException or NotSupportedException){return (null,"config-json-unavailable");}
        if(!File.Exists(cfgFile)) return (null,"config-json-unavailable");
        JsonDocument doc;
        try{doc=JsonDocument.Parse(File.ReadAllText(cfgFile),ProjectJson);}
        catch(JsonException){return (null,"config-json-parse-failed");}
        catch(Exception ex) when(ex is IOException or UnauthorizedAccessException){return (null,"config-json-unavailable");}
        using(doc){
            try{
                var root=doc.RootElement;
                // Some installs nest settings directly under "general"; others wrap the same object
                // under a user-named key. Accept both shapes.
                JsonElement? user=null;
                if(root.ValueKind==JsonValueKind.Object){
                    if(root.TryGetProperty("general",out var direct)&&direct.ValueKind==JsonValueKind.Object) user=direct;
                    else foreach(var prop in root.EnumerateObject()){
                        if(prop.Value.ValueKind==JsonValueKind.Object&&prop.Value.TryGetProperty("general",out var nested)&&nested.ValueKind==JsonValueKind.Object){user=nested;break;}
                    }
                }
                if(user is null
                    || !user.Value.TryGetProperty("wallpaperconfig",out var wc) || wc.ValueKind!=JsonValueKind.Object
                    || !wc.TryGetProperty("selectedwallpapers",out var sw) || sw.ValueKind!=JsonValueKind.Object)
                    return (null,"config-json-unavailable");
                if(!sw.TryGetProperty("Monitor"+monitor.ToString(CultureInfo.InvariantCulture),out var entry)||entry.ValueKind!=JsonValueKind.Object)
                    return (null,"config-json-no-monitor");
                // The active wallpaper first, then the playlist entries it rotates through: the first
                // existing absolute path wins. steam:// and other URIs are not local files and are skipped.
                var file=entry.TryGetProperty("file",out var f)&&f.ValueKind==JsonValueKind.String?ValidateConfigPath(f.GetString()):null;
                if(file is not null) return (file,"config-json-ok");
                if(entry.TryGetProperty("playlist",out var pl)&&pl.ValueKind==JsonValueKind.Object
                    &&pl.TryGetProperty("items",out var items)&&items.ValueKind==JsonValueKind.Array){
                    foreach(var it in items.EnumerateArray()){
                        if(it.ValueKind!=JsonValueKind.String) continue;
                        var item=ValidateConfigPath(it.GetString());
                        if(item is not null) return (item,"config-json-ok");
                    }
                }
                return (null,"config-json-no-usable-path");
            } catch(Exception ex) when(ex is JsonException or InvalidOperationException) { return (null,"config-json-parse-failed"); }
        }
    }
    // A config.json entry counts only when it names an existing absolute local path; URIs (steam://)
    // and relative fragments are never promoted to a wallpaper source.
    private static string? ValidateConfigPath(string? raw) {
        if(string.IsNullOrWhiteSpace(raw)) return null;
        if(raw.Contains("://", StringComparison.Ordinal)) return null;
        try{ return IsExistingAbsolutePath(raw) ? Path.GetFullPath(raw) : null; }
        catch(Exception ex) when(ex is ArgumentException or NotSupportedException) { return null; }
    }
    private async Task<string?> DetectAsync(CancellationToken ct) {
        if(overrideFile is not null) {
            var ok = File.Exists(overrideFile);
            detectionReason = ok ? "override-ok" : "override-missing";
            captureSummary="override";
            return ok ? Path.GetFullPath(overrideFile) : null;
        }
        captureSummary="no-attempt";
        if(wallpaperExe is null || !File.Exists(wallpaperExe)){wallpaperExe=DiscoverWallpaperEngine();if(wallpaperExe is null){detectionReason="engine-not-found";return null;}}
        if(!IsEngineRunning()){detectionReason="engine-not-running";grace.Reset();captureMethod=CaptureMethod.None;return null;}
        // After a whole probe chain has failed, pause so Wallpaper Engine's GUI client is not launched on every poll.
        if(captureMethod==CaptureMethod.None && grace.InLockout(DateTimeOffset.UtcNow)) return null;
        // With no proven method, try the official command with redirected stdout, then the same command
        // under a pseudoconsole rooted at cmd.exe (so the client's parent console is the pseudoconsole),
        // then directly under a pseudoconsole, and finally Wallpaper Engine's own config.json (a plain
        // file read that spawns no process, so it is safe on every poll). A method that has worked is
        // then used alone — except that the config.json fallback periodically re-probes the whole
        // console chain, so the helper still upgrades to the authoritative CLI signal if capture
        // ever recovers on this PC.
        detectionTicks++;
        var fullChain = new[]{CaptureMethod.Cli,CaptureMethod.PtyViaCmd,CaptureMethod.PtyDirect,CaptureMethod.ConfigJson};
        var methods = captureMethod==CaptureMethod.None
                || (captureMethod==CaptureMethod.ConfigJson && detectionTicks%30==0)
            ? fullChain
            : new[]{captureMethod};
        var notes=new StringBuilder();
        string? found=null; var reason=detectionReason; var used=CaptureMethod.None;
        foreach(var method in methods) {
            ct.ThrowIfCancellationRequested();
            var probe=await ProbeAsync(method,notes,ct);
            reason=probe.Reason;
            if(probe.Path is not null){found=probe.Path;used=method;break;}
        }
        captureSummary=notes.ToString().TrimEnd(';');
        detectionReason=reason;
        lastProbeOk=found is not null;
        if(found is not null){captureMethod=used;return grace.Success(found);}
        var kept=grace.Failure(DateTimeOffset.UtcNow);
        if(kept is null) captureMethod=CaptureMethod.None;
        return kept;
    }
    // Short, whitelisted label for why a source is unsupported; never echoes file content or paths.
    private static string ClassifyUnsupported(string path) {
        try {
            var dir=Directory.Exists(path)?path:Path.GetDirectoryName(path);
            if(dir is not null) {
                var project=Path.Combine(dir,"project.json");
                if(File.Exists(project)) {
                    using var doc=JsonDocument.Parse(File.ReadAllText(project),ProjectJson);
                    if(doc.RootElement.TryGetProperty("type",out var typ) && typ.ValueKind==JsonValueKind.String) {
                        switch(typ.GetString()?.ToLowerInvariant()) {
                            case "scene": return "Scene";
                            case "web": return "Web";
                            case "application": return "Application";
                            case "video": return "Video";
                        }
                    }
                }
            }
            if(string.Equals(Path.GetExtension(path),".pkg",StringComparison.OrdinalIgnoreCase)) return "Scene";
        } catch { }
        return "Unknown";
    }
    // Scene/Web wallpapers cannot be rendered by this helper. Their own preview.gif (shipped inside the item
    // folder) is an approximate, low-resolution loop that can be shown instead; it is clearly labeled as a preview.
    private const long MaxScenePreviewBytes = 64L*1024*1024;
    private static string? ResolveScenePreview(string source) {
        try {
            if(ClassifyUnsupported(source) is not ("Scene" or "Web")) return null;
            var dir=Directory.Exists(source)?source:Path.GetDirectoryName(source);
            if(dir is null || !Directory.Exists(dir)) return null;
            var gif=new FileInfo(Path.Combine(dir,"preview.gif"));
            return gif.Exists && gif.Length>0 && gif.Length<=MaxScenePreviewBytes ? gif.FullName : null;
        } catch { return null; }
    }
    // Wallpaper Engine project.json files are hand-edited by authors; tolerate comments and trailing commas.
    private static readonly JsonDocumentOptions ProjectJson = new() { AllowTrailingCommas = true, CommentHandling = JsonCommentHandling.Skip };
    private static bool IsVideoExtension(string p) {
        var e = Path.GetExtension(p);
        return e.Equals(".mp4", StringComparison.OrdinalIgnoreCase) || e.Equals(".webm", StringComparison.OrdinalIgnoreCase);
    }
    private static string? ResolveVideo(string path) {
        try {
            if (File.Exists(path) && IsVideoExtension(path)) return path;
            var itemIsFolder = Directory.Exists(path);
            var dir = itemIsFolder ? path : Path.GetDirectoryName(path);
            if (dir is null || !Directory.Exists(dir)) return null;
            var project = Path.Combine(dir, "project.json");
            var hasProject = File.Exists(project);
            if (hasProject) {
                using var doc = JsonDocument.Parse(File.ReadAllText(project), ProjectJson);
                if (doc.RootElement.TryGetProperty("type", out var typ) && typ.ValueKind == JsonValueKind.String &&
                    !string.Equals(typ.GetString(), "video", StringComparison.OrdinalIgnoreCase)) return null;
                if (doc.RootElement.TryGetProperty("file", out var f) && f.ValueKind == JsonValueKind.String) {
                    var relative = f.GetString();
                    if (relative is not null && !Path.IsPathRooted(relative)) {
                        var candidate = Path.GetFullPath(Path.Combine(dir, relative));
                        if (candidate.StartsWith(Path.GetFullPath(dir) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) && File.Exists(candidate) && IsVideoExtension(candidate)) return candidate;
                    }
                }
            }
            // Folder fallback only for a real item: the path IS the item folder, or a project.json describes its folder.
            // A bare non-video file (for example an image) must never adopt an unrelated video that sits beside it.
            if (!itemIsFolder && !hasProject) return null;
            return Directory.EnumerateFiles(dir, "*", SearchOption.TopDirectoryOnly).FirstOrDefault(IsVideoExtension);
        } catch { return null; }
    }
    public async Task RunAsync(CancellationToken ct) {
        Log("helper_started",$"monitor={monitor} override={(overrideFile is null?"no":"yes")}");
        StartConfigWatch();
        while(!ct.IsCancellationRequested) {
            bool stable=false;
            try {
                lastProbeOk=false;
                var detected=await DetectAsync(ct);
                var detectedAt=DateTimeOffset.UtcNow;
                if(detected is null) {
                    detectFailures++;
                    if(detectFailures==1||detectFailures%15==0)Log("detection_unavailable",$"count={detectFailures}");
                    lock(gate) {
                        status="Detection unavailable";
                        message=overrideFile is not null
                            ? "Developer override file is missing or unreadable; restore it or restart with a valid path."
                            : DetectionMessage();
                    }
                } else {
                    detectFailures=0;
                    bool changed = !String.Equals(lastSource,detected,StringComparison.OrdinalIgnoreCase);
                    stable = !changed && overrideFile is null && lastProbeOk;
                    bool startPrepare = false; int gen = 0;
                    lock(gate) {
                        if (changed) {
                            // Capture the transition kind BEFORE lastSource is reassigned: an
                            // observed transition (a wallpaper the helper saw playing before)
                            // means WE started this item between the previous successful probe
                            // and this one, so their midpoint is the best available phase
                            // anchor; the first detection after start is not (the item may
                            // have played for hours).
                            bool observedTransition = lastSource is not null;
                            var previousObservation = lastObservationAt;
                            lastSource=detected;mediaFile=null;stillFile=null;currentType="unknown";prepGen++;
                            retryAfter=DateTimeOffset.MinValue;
                            preparationFailures=0;
                            status="Preparing";message="Active wallpaper changed";
                            rev=Guid.NewGuid().ToString("N");
                            sourceDurationSec=null;
                            wallpaperChangedAt = observedTransition
                                ? MidpointAnchorMs(previousObservation,detectedAt)
                                : null;
                        } else if (mediaFile is not null && status=="Detection unavailable") {
                            status="Live ready";message="Source detection recovered; local media available";
                        }
                        if (!preparing && mediaFile is null && DateTimeOffset.UtcNow>=retryAfter &&
                            (changed || status=="Media unavailable" || status=="Detection unavailable" || status=="Unsupported wallpaper" || status=="Preparing")) {
                            preparing=true;
                            status="Preparing";message="Preparing wallpaper media";
                            startPrepare=true;gen=prepGen;
                        }
                    }
                    if (changed) {
                        // The preparation task owns its CTS lifetime: this loop cancels it and drops the
                        // reference; the task disposes it in its finally. Cancelling an already-disposed
                        // CTS (the task finished first) is tolerated, so a disposed token is never used.
                        try { prepare?.Cancel(); } catch (ObjectDisposedException) { }
                        prepare = null;
                        Log("wallpaper_changed",$"sourceId={ShortHash(detected)}");
                    }
                    if (changed || startPrepare) {
                        if (changed && !startPrepare) { // Cancel a prior preparation; retry on the next poll.
                            lock(gate){preparing=false;retryAfter=DateTimeOffset.UtcNow;}
                        } else if (startPrepare) {
                            var prepareCts=CancellationTokenSource.CreateLinkedTokenSource(ct);
                            prepare=prepareCts;
                            var sourceToken=prepareCts.Token;
                            _=Task.Run(()=>PrepareAsync(detected,sourceToken,gen,prepareCts),ct);
                        }
                    }
                    // The probe that just completed is the new "last seen" edge for the next
                    // transition's midpoint. Failed probes never move it.
                    lastObservationAt=detectedAt;
                }
            }catch(OperationCanceledException)when(ct.IsCancellationRequested){break;}
            catch(Exception ex){Log("poll_error",ex.GetType().Name);}
            stablePolls = stable ? Math.Min(stablePolls+1,1000) : 0;
            var slow = stablePolls>=StablePollsBeforeSlow && DateTime.UtcNow.Ticks>=Volatile.Read(ref fastUntilTicks);
            try{await wake.WaitAsync(TimeSpan.FromMilliseconds(slow ? StablePollMs : FastPollMs),ct);}catch(OperationCanceledException){break;}
        }
    }
    // Best estimate of the transition moment: the midpoint between the last successful probe
    // that still saw the old source and the probe that first saw the new one. A timer
    // rotation is otherwise stamped up to one slow poll (6 s) late. A missing previous
    // observation (the session's first detection) falls back to the current probe; a clock
    // that moved backwards between probes is clamped to the current probe.
    private static long MidpointAnchorMs(DateTimeOffset? previous,DateTimeOffset current) =>
        (previous is { } prev && current>prev
            ? prev.AddTicks((current-prev).Ticks/2)
            : current).ToUnixTimeMilliseconds();
    // The watch is best-effort: Wallpaper Engine may be installed in a directory the helper
    // cannot watch, or config.json may never be written on some builds. Losing the watch only
    // restores the normal poll cadence; it never affects detection or playback.
    private void StartConfigWatch() {
        if(overrideFile is not null || wallpaperExe is null) return;
        try {
            var dir=Path.GetDirectoryName(wallpaperExe);
            if(string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return;
            var w=new FileSystemWatcher(dir,"config.json") {
                NotifyFilter=NotifyFilters.LastWrite|NotifyFilters.Size|NotifyFilters.FileName,
                IncludeSubdirectories=false
            };
            void Bump(object? sender, FileSystemEventArgs e) {
                var now=DateTime.UtcNow.Ticks;
                if(now-Volatile.Read(ref lastConfigWakeTicks)<TimeSpan.TicksPerSecond) return;
                Volatile.Write(ref lastConfigWakeTicks,now);
                // One path-free line per coalesced write: without it a rotation that happens
                // to be caught by the normal poll cannot be told apart from one the watcher
                // woke, so the best-effort watch would be unverifiable in the field.
                Log("config_wake");
                try { if(wake.CurrentCount==0) wake.Release(); } catch(SemaphoreFullException) { }
            }
            w.Changed+=Bump;
            w.Created+=Bump;
            w.Deleted+=Bump;
            w.Renamed+=(sender,e)=>Bump(sender,e);
            w.Error+=(_,_)=>{ }; // an overflow or transient I/O error must never kill the helper
            w.EnableRaisingEvents=true;
            configWatch=w;
            Log("config_watch","armed");
        } catch(Exception ex) when(ex is ArgumentException or IOException or UnauthorizedAccessException or System.Security.SecurityException) {
            Log("config_watch","unavailable reason="+ex.GetType().Name);
        }
    }
    public void StopConfigWatch() {
        try { configWatch?.Dispose(); } catch { }
        configWatch=null;
    }
    private string DetectionMessage() => detectionReason switch {
        "engine-not-found" => "Wallpaper Engine installation was not found.",
        "engine-not-running" => "Wallpaper Engine is not running. Start it and retry.",
        "cli-output-empty-or-invalid" => "Wallpaper Engine getWallpaper returned no usable path. Automatic detection is unresolved.",
        "pty-no-usable-path" => "Wallpaper Engine printed text to the Windows pseudoconsole, but it was not a valid wallpaper path.",
        "pty-no-visible-output" => "Wallpaper Engine printed no text into the Windows pseudoconsole. It may be writing to another console, or returning nothing.",
        _ when detectionReason.StartsWith("pty-", StringComparison.Ordinal) => "Windows console fallback could not detect the active wallpaper. Run DIAGNOSE.cmd.",
        "cli-no-usable-path" => "Wallpaper Engine returned no usable wallpaper path.",
        _ when detectionReason.StartsWith("cli-exit", StringComparison.Ordinal) => "Wallpaper Engine getWallpaper failed.",
        "config-json-ok" => "Active wallpaper resolved from Wallpaper Engine's config.json.",
        "config-json-unavailable" => "Wallpaper Engine's config.json could not be read. Run DIAGNOSE.cmd.",
        "config-json-parse-failed" => "Wallpaper Engine's config.json could not be parsed. Run DIAGNOSE.cmd.",
        "config-json-no-monitor" => "Wallpaper Engine's config.json records no wallpaper for this monitor. Set one in Wallpaper Engine and retry.",
        "config-json-no-usable-path" => "Wallpaper Engine's config.json names no existing local wallpaper for this monitor.",
        _ => "Wallpaper Engine CLI did not return a usable source. Run DIAGNOSE.cmd."
    };
    private static string ShortHash(string s)=>Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(s)))[..12];
    public async Task<bool> NextAsync() {
        if(overrideFile is not null||wallpaperExe is null)return false;
        try {
            var r=await ProcessAsync(wallpaperExe,new[]{"-control","nextWallpaper","-monitor",monitor.ToString(CultureInfo.InvariantCulture)},5000,CancellationToken.None);
            if(r.Exit==0) {
                // Poll quickly for a while so the change shows up in ~2 s instead of waiting out the slow cadence.
                Volatile.Write(ref fastUntilTicks, DateTime.UtcNow.AddSeconds(20).Ticks);
                if(wake.CurrentCount==0) wake.Release();
            }
            return r.Exit==0;
        }
        catch{return false;}
    }
}
