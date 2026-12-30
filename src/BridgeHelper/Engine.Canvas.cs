// Canvas relay for Art mode.
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Http;

internal sealed partial class Engine {
    // ---- Canvas relay (Art mode motion) ---------------------------------------------------
    // Only the observed canvas upload shape is accepted (artist or licensor uploads of MP4
    // canvases). The helper re-validates the full URL even though the extension already did,
    // so a compromised client page cannot point the helper at another host, scheme or file
    // type. Redirects are refused: the first response must already be the canvas bytes.
    // The anchor is \z, not $: .NET's $ also matches before a trailing newline, and the
    // trailing fragment must never slip past the shape check.
    private static readonly System.Text.RegularExpressions.Regex CanvasUrlShape = new(
        @"^https://canvaz\.scdn\.co/upload/[a-z]+/[A-Za-z0-9]+/video/[0-9a-fA-F]+\.cnvs\.mp4\z",
        System.Text.RegularExpressions.RegexOptions.Compiled);
    private const long MaxCanvasSourceBytes = 32L*1024*1024;
    private const long MaxCanvasRenditionBytes = 48L*1024*1024;
    private const double MaxCanvasSeconds = 120;
    private readonly CanvasRenditionCache canvasCache = new(48L*1024*1024);
    private readonly HttpClient canvasHttp = new(new HttpClientHandler{ UseCookies=false, AllowAutoRedirect=false })
        { Timeout = TimeSpan.FromSeconds(15) };
    public async Task<IResult> CanvasAsync(HttpContext c) {
        var src = c.Request.Query["src"].ToString();
        if (src.Length is < 48 or > 300 || !CanvasUrlShape.IsMatch(src)) return Results.BadRequest();
        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(src)))[..16];
        if (canvasCache.TryGet(hash, out var cached))
            return Results.File(new MemoryStream(cached, writable: false), "video/webm", enableRangeProcessing: true);
        RefreshTools(); // Allows recovery after FFmpeg is installed while the helper is running.
        if (!await HasTool(ffmpeg)) return Results.StatusCode(503);
        byte[] sourceMp4;
        try { sourceMp4 = await FetchCanvasSourceAsync(src, c.RequestAborted); }
        catch (OperationCanceledException) { throw; }
        catch (Exception) { Log("canvas_fetch_failed"); return Results.StatusCode(502); }
        if (sourceMp4.Length < 64 || !LooksLikeMp4(sourceMp4)) { Log("canvas_source_unusable"); return Results.StatusCode(502); }
        var work = Path.Combine(dataDir, "cache");
        Directory.CreateDirectory(work);
        // Named with ".partial" so the existing cache prune also sweeps any orphan a crash left
        // behind; both files are deleted in the finally even on the success path, so nothing
        // about a canvas ever persists beyond this request.
        var inputTemp = Path.Combine(work, "canvas-src-" + hash + ".partial.mp4");
        var outTemp = Path.Combine(work, "canvas-out-" + hash + ".partial.webm");
        try {
            await File.WriteAllBytesAsync(inputTemp, sourceMp4, c.RequestAborted);
            var duration = await MediaDurationAsync(inputTemp, c.RequestAborted);
            if (!duration.HasValue || duration.Value <= 0 || duration.Value > MaxCanvasSeconds) {
                Log("canvas_source_rejected"); return Results.StatusCode(502);
            }
            var result = await ProcessAsync(ffmpeg!, CanvasRenditionArgs(inputTemp, outTemp), 90000, c.RequestAborted);
            var outInfo = new FileInfo(outTemp);
            if (result.Exit != 0 || !outInfo.Exists || outInfo.Length == 0 || outInfo.Length > MaxCanvasRenditionBytes) {
                Log("canvas_transcode_failed"); return Results.StatusCode(502);
            }
            if (!await ProxyCompleteAsync(inputTemp, outTemp, c.RequestAborted, false, duration)) {
                Log("canvas_verify_failed"); return Results.StatusCode(502);
            }
            var rendition = await File.ReadAllBytesAsync(outTemp, c.RequestAborted);
            canvasCache.Put(hash, rendition);
            Log("canvas_ready", "bytes=" + rendition.Length);
            return Results.File(new MemoryStream(rendition, writable: false), "video/webm", enableRangeProcessing: true);
        } catch (OperationCanceledException) { Log("canvas_cancelled"); throw; }
        catch (Exception ex) { Log("canvas_error", ex.GetType().Name); return Results.StatusCode(500); }
        finally {
            try { File.Delete(inputTemp); } catch { }
            try { File.Delete(outTemp); } catch { }
        }
    }
    private async Task<byte[]> FetchCanvasSourceAsync(string url, CancellationToken ct) {
        using var req = new HttpRequestMessage(HttpMethod.Get, url);
        using var resp = await canvasHttp.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
        if (!resp.IsSuccessStatusCode) throw new IOException("canvas HTTP " + (int)resp.StatusCode);
        var media = resp.Content.Headers.ContentType?.MediaType;
        if (media is not null && !media.StartsWith("video/", StringComparison.OrdinalIgnoreCase) &&
            !media.Contains("mp4", StringComparison.OrdinalIgnoreCase)) throw new IOException("canvas content type rejected");
        await using var stream = await resp.Content.ReadAsStreamAsync(ct);
        var ms = new MemoryStream();
        try {
            var buffer = new byte[81920];
            long total = 0;
            int n;
            while ((n = await stream.ReadAsync(buffer, ct)) > 0) {
                total += n;
                if (total > MaxCanvasSourceBytes) throw new IOException("canvas source exceeds cap");
                await ms.WriteAsync(buffer.AsMemory(0, n), ct);
            }
            return ms.ToArray();
        } finally { ms.Dispose(); }
    }
    private static bool LooksLikeMp4(byte[] bytes) =>
        bytes.Length > 12 && bytes[4] == 0x66 && bytes[5] == 0x74 && bytes[6] == 0x79 && bytes[7] == 0x70; // "ftyp"
    // Same rendition family as wallpaper videos (VP8, realtime), but canvases are portrait, so
    // the size cap applies per side instead of the landscape 720p box; nothing is upscaled.
    private static string[] CanvasRenditionArgs(string video, string output) =>
        new[]{"-nostdin","-v","error","-y"}.Concat(InputArgs(false))
            .Concat(new[]{"-i",video,"-an","-vf",
                "scale=w=1280:h=1280:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=24",
                // 2500 kbps: portrait canvases re-encode from Spotify's H.264; 1500k showed
                // visible blocking once upscaled, which was part of the owner's blur
                // complaint. Still far under the 48 MB per-rendition cap at loop lengths.
                "-c:v","libvpx","-threads","2","-deadline","realtime","-cpu-used","5","-b:v","2500k","-pix_fmt","yuv420p",output}).ToArray();
}

// Session-scoped rendition memory for canvas relays: a bounded LRU that is never written to
// disk, so no track or canvas data persists beyond the helper process lifetime.
internal sealed class CanvasRenditionCache {
    private readonly object gate = new();
    private readonly long maxBytes;
    private readonly Dictionary<string, byte[]> map = new(StringComparer.Ordinal);
    private readonly List<string> order = new();
    private long bytes;
    public CanvasRenditionCache(long maxBytes) { this.maxBytes = maxBytes; }
    public bool TryGet(string hash, out byte[] value) {
        lock(gate) {
            if (!map.TryGetValue(hash, out var v)) { value = null!; return false; }
            order.Remove(hash); order.Add(hash); value = v; return true;
        }
    }
    public void Put(string hash, byte[] value) {
        lock(gate) {
            if (map.TryGetValue(hash, out var old)) { order.Remove(hash); bytes -= old.Length; }
            map[hash] = value; order.Add(hash); bytes += value.Length;
            while (bytes > maxBytes && order.Count > 1) {
                var oldest = order[0]; order.RemoveAt(0);
                bytes -= map[oldest].Length; map.Remove(oldest);
            }
        }
    }
}
