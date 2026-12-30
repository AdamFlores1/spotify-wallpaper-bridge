// Shared state, construction, logging and retry.

internal sealed partial class Engine {
    private readonly object gate = new();
    private readonly string dataDir;
    private readonly int monitor;
    private readonly string? overrideFile;
    private string? lastSource, mediaFile, stillFile, currentType = "unknown";
    private string status = "Starting", message = "", color = "#252525", rev = "0";
    // Unix-ms anchor for the extension's copy phase (v0.2.8 sync): set only when the helper
    // OBSERVES a wallpaper transition mid-session (the previous wallpaper was known), because
    // that is the only case where this moment is close to when Wallpaper Engine actually
    // started the new item. The stamp is the midpoint between the last successful probe that
    // still saw the old source and the probe that first saw the new one: a timer rotation is
    // otherwise detected up to one slow poll (6 s) late, and the midpoint halves that error.
    // On the first detection after start the item may have played for hours, so the anchor
    // stays null and the extension plays from zero as before.
    private long? wallpaperChangedAt;
    // When the last successful source probe completed. The mid-transition anchor is built
    // from this and the current probe; detection outages leave it at the last good probe.
    private DateTimeOffset? lastObservationAt;
    // Duration of the SOURCE (not the retimed proxy) in seconds, published so the extension
    // reduces the phase offset modulo the same length the desktop loops (review finding 3).
    private double? sourceDurationSec;
    // Part of the cache fingerprint: bump whenever RenditionArgs changes, or existing
    // renditions are reused forever and an encoder upgrade silently does nothing.
    private const string EncoderProfile = "vp9-1080-crf32";
    private string? wallpaperExe, ffmpeg, ffprobe;
    private string detectionReason = "not-checked";
    // Detection attempts so far; used to re-probe the console chain periodically while the
    // config.json fallback is the active method (so an authoritative capture is still adopted
    // if it ever recovers).
    private int detectionTicks;
    private CancellationTokenSource? prepare;
    private readonly string logPath;
    private static readonly object logGate = new(); // separate from `gate`: file I/O must never block state or HTTP handlers; shared with the process-level exit handlers
    private const long MaxLogBytes = 1L*1024*1024;
    private const long MaxCacheBytes = 2L*1024*1024*1024;
    // Wakes the poll loop early (after a successful Next) and forces the fast cadence for a while.
    private readonly SemaphoreSlim wake = new(0);
    private long fastUntilTicks;
    // Wallpaper Engine rewrites config.json when the monitor's wallpaper changes (observed
    // 2026-11-18: the file's mtime was ~3.8 s before the next slow poll detected the new
    // item). Waking the poll on that write shrinks a timer rotation's anchor lag from up to
    // one slow poll to the detection time. The watcher never reads the file; the normal probe
    // still validates every source, and a write for any other reason costs at most one extra
    // probe per second.
    private FileSystemWatcher? configWatch;
    private long lastConfigWakeTicks;
    // Incremented on every wallpaper change; a stale preparation task may not touch state for a newer source.
    private int prepGen;
    private const string PreviewFixtureBase64 = "R0lGODlhEAAQAPf/MQAAABgO/1L5Mpj+/+j/AO8v8/8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCv8SCgD/ACH/C05FVFNDQVBFMi4wAwEAAAAh+QQFCgAHACwAAAAAEAAQAIIAAAAYDv9S+TKY/v/o/wDvL/P/EgoA/wAIegABADBgQIAAAgQCBChQYIDDAQIJCiigEKHBhxAHDmBYkYBBgg4FOuQYwKIAggAyOlzY8aOBlClHUizp8eRLkTJb2hQYc+NMkyhx+tQZtCdJoDeN/qxZ9CFLmi4jFqx5UaFChgQNmBTgdCFWglu5DrCKVepEhQcvPgwIACH5BAUKAP8ALAEADAAOAAQAAAgfAP8REPCv4ICCCAsSSPiPIMOH/w4GKFjgnwGICxkGBAAh+QQFCgD/ACwBAAwADgADAAAIGgAJCCDwr6DBggX+GTBw8N+AfwEaEhTQsGJAACH5BAUKAP8ALAEADQAOAAIAAAgTAAn8E/Cv4L8ABgsaSMgwYYGAAAAh+QQFCgD/ACwDAAwADAADAAAIFwAF/Bv4LwDBgwMH/FP4rwBCggYPGggIADs=";
    private int detectFailures;
    // Poll cadence: fast while a change is plausible or probing is unproven; slower once the source has been
    // stable, so the Wallpaper Engine client + cmd.exe are not launched through a pseudoconsole every 2 s forever.
    private const int FastPollMs = 2000, StablePollMs = 6000, StablePollsBeforeSlow = 3;
    private int stablePolls;
    private bool lastProbeOk;
    private enum CaptureMethod { None, Cli, PtyViaCmd, PtyDirect, ConfigJson }
    // The method that last produced a validated path; None until one does (or after a full failure).
    private CaptureMethod captureMethod = CaptureMethod.None;
    // Tolerates brief probe failures and pauses the probe chain after a full failure.
    private readonly DetectionGrace grace = new(allowedFailures: 3, lockout: TimeSpan.FromSeconds(30));
    // Probe-only metadata: character/line counts, never wallpaper file paths or process output.
    private string captureSummary="not-run";
    private bool preparing;
    private DateTimeOffset retryAfter = DateTimeOffset.MinValue;
    private const int MaxPreparationFailures = 4;
    private int preparationFailures;
    public Engine(string dir, int mon, string? source) {
        dataDir = dir; monitor = mon; overrideFile = source;
        logPath = Path.Combine(dir, "bridge.log");
        RefreshTools();
        wallpaperExe = DiscoverWallpaperEngine();
    }
    // Tool availability is re-checked before every preparation so installing FFmpeg while the helper
    // is running can recover without a restart (SWB_FFMPEG_DIR or a newly visible PATH entry).
    private void RefreshTools() {
        ffmpeg = FindTool("ffmpeg.exe", "ffmpeg"); ffprobe = FindTool("ffprobe.exe", "ffprobe");
    }
    // Logging is best-effort: a locked or full log must never stop detection or fail an HTTP request.
    private void Log(string eventName, string detail="") {
        var line = $"{DateTimeOffset.UtcNow:O} {eventName} {detail}";
        AppendLog(logPath, line);
        try { Console.WriteLine(line); } catch { }
    }
    // Static core so process-level handlers (registered outside this instance) record exits on the
    // same file and cadence. A forced external termination may bypass ProcessExit; manual stop
    // commands therefore record their own action before stopping the helper.
    internal static void AppendLog(string logPath, string line) {
        try {
            lock(logGate) {
                var info = new FileInfo(logPath);
                if (info.Exists && info.Length > MaxLogBytes) File.Move(logPath, logPath + ".1", true);
                File.AppendAllText(logPath, line + Environment.NewLine);
            }
        } catch { }
    }
    public void ReportLoopFault(Exception ex) {
        Log("detection_loop_stopped", ex.GetType().Name);
        lock(gate) {
            status = "Detection unavailable";
            message = "The detection loop stopped unexpectedly; restart the helper.";
            // A loop fault must not leave a previously successful probe reason next to "Detection unavailable".
            detectionReason = "detection-loop-stopped";
            rev = Guid.NewGuid().ToString("N");
        }
    }
    // Only log endpoint authority, never a request path, query string, or bearer credential.
    // Input is untrusted: a malformed authority is represented as "invalid".
    public void RecordRejectedRequest(string eventName, string untrustedValue) {
        if (eventName is not ("host_rejected" or "origin_rejected")) return;
        string authority = "invalid";
        try {
            var candidate = eventName == "host_rejected" ? "http://" + untrustedValue : untrustedValue;
            if (Uri.TryCreate(candidate, UriKind.Absolute, out var uri) &&
                (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps) &&
                !string.IsNullOrEmpty(uri.Host)) {
                var host = uri.Host.Length > 100 ? uri.Host[..100] : uri.Host;
                // URI parser only contributes the scheme, host and port; strips any secret-bearing path.
                authority = $"{uri.Scheme}://{host}:{uri.Port}";
            }
        } catch (UriFormatException) { }
        Log(eventName, $"authority={authority}");
    }
    public bool RequestRetry() {
        lock (gate) {
            if (lastSource is null || preparing || mediaFile is not null) return false;
            preparationFailures = 0;
            retryAfter = DateTimeOffset.MinValue;
            // A fresh poll will retry without clearing a previously validated still image.
            status = "Media unavailable";
            message = "Retry requested";
            return true;
        }
    }
}
