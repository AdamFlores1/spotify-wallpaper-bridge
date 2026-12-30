// Loopback HTTP surface: Host/Origin guard, key check, /v1 endpoints and the local preview page.
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;

internal static class BridgeServer {
    public static void MapEndpoints(WebApplication app, Engine engine, string secret, string dataDir, int Port, string Version) {
        var approvedOrigins = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
            "https://xpui.app.spotify.com", "https://open.spotify.com", $"http://127.0.0.1:{Port}"
        };
        bool ValidKey(HttpContext c) {
            var supplied = c.Request.Query["key"].ToString();
            var a = Encoding.UTF8.GetBytes(supplied); var b = Encoding.UTF8.GetBytes(secret);
            return a.Length == b.Length && CryptographicOperations.FixedTimeEquals(a, b);
        }
        app.Use(async (context, next) => {
            var c = context.Request;
            // Hard reject DNS-rebinding hostnames and any forwarded/nonloopback access.
            if (!string.Equals(c.Host.Host, "127.0.0.1", StringComparison.Ordinal) || c.Host.Port != Port) {
                engine.RecordRejectedRequest("host_rejected", c.Host.Value ?? string.Empty);
                context.Response.StatusCode = 403; return;
            }
            var origin = c.Headers["Origin"].ToString();
            if (!string.IsNullOrEmpty(origin) && !approvedOrigins.Contains(origin)) {
                engine.RecordRejectedRequest("origin_rejected", origin);
                context.Response.StatusCode = 403; return;
            }
            if (!string.IsNullOrEmpty(origin)) {
                context.Response.Headers["Access-Control-Allow-Origin"] = origin;
                context.Response.Headers["Vary"] = "Origin";
                context.Response.Headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
                context.Response.Headers["Access-Control-Allow-Headers"] = "Content-Type";
                if (c.Headers.ContainsKey("Access-Control-Request-Private-Network"))
                    context.Response.Headers["Access-Control-Allow-Private-Network"] = "true";
            }
            context.Response.Headers["Cache-Control"] = "no-store";
            context.Response.Headers["X-Content-Type-Options"] = "nosniff";
            context.Response.Headers["Referrer-Policy"] = "no-referrer";
            if (c.Method == "OPTIONS") { context.Response.StatusCode = 204; return; }
            await next();
        });
        app.MapGet("/health", () => Results.Json(new { ok = true, prototype = Version }));
        app.MapGet("/v1/state", (HttpContext c) => ValidKey(c) ? Results.Json(engine.Snapshot(secret, Port)) : Results.StatusCode(403));
        app.MapGet("/v1/media", (HttpContext c) => {
            if (!ValidKey(c)) return Results.StatusCode(403);
            var path = engine.GetMediaPath();
            return path is not null && File.Exists(path)
                ? Results.File(path, "video/webm", enableRangeProcessing: true)
                : Results.NotFound();
        });
        app.MapGet("/v1/still", (HttpContext c) => {
            if (!ValidKey(c)) return Results.StatusCode(403);
            var path = engine.GetStillPath();
            return path is not null && File.Exists(path) ? Results.File(path, "image/jpeg") : Results.NotFound();
        });
        // Canvas relay: the client supplies its own canvas URL (read from its player metadata), but this
        // Spotify build cannot decode the canvas H.264 MP4 itself - media element, MediaSource and
        // WebCodecs all reject avc1 (verified live 2026-11-14). The helper therefore fetches the
        // allow-listed MP4 and transcodes it to a VP8 WebM, the rendition family the Live wallpaper
        // already plays in this client. The URL shape is re-validated here even though the extension
        // validated it too, fetched without cookies or redirects, and never logged; the rendition is
        // held in process memory only, and both temp files are deleted before the response returns.
        app.MapGet("/v1/canvas", async (HttpContext c) => {
            if (!ValidKey(c)) return Results.StatusCode(403);
            return await engine.CanvasAsync(c);
        });
        app.MapPost("/v1/action/{action}", async (HttpContext c, string action) => {
            if (!ValidKey(c)) return Results.StatusCode(403);
            if (c.Request.ContentLength is > 1024) return Results.BadRequest();
            if (action.Equals("next", StringComparison.Ordinal)) {
                bool sent = await engine.NextAsync();
                return Results.Json(new { accepted = sent, message = sent ? "Wallpaper Engine command sent; waiting for detection" : "Wallpaper Engine command unavailable" });
            }
            if (action.Equals("retry", StringComparison.Ordinal)) {
                bool accepted = engine.RequestRetry();
                return Results.Json(new { accepted, message = accepted ? "Media retry requested" : "No eligible source or preparation in progress" });
            }
            return Results.NotFound();
        });
        // Preview launch uses a 60-second, single-use nonce; never put the persistent secret in browser history.
        var previewTicketFile = Path.Combine(dataDir, "preview-ticket.txt");
        var previewGate = new object();
        app.MapGet("/preview", (HttpContext c) => {
            var ticket = c.Request.Query["nonce"].ToString();
            bool allowed = false;
            lock (previewGate) {
                if (ticket.Length == 64 && ticket.All(Uri.IsHexDigit) && File.Exists(previewTicketFile)) {
                    try {
                        var record = File.ReadAllText(previewTicketFile).Trim().Split('|');
                        if (record.Length == 2 && long.TryParse(record[0], out var expiry) &&
                            expiry >= DateTimeOffset.UtcNow.ToUnixTimeSeconds()) {
                            var a = Encoding.ASCII.GetBytes(record[1]);
                            var b = Encoding.ASCII.GetBytes(ticket);
                            allowed = a.Length == b.Length && CryptographicOperations.FixedTimeEquals(a, b);
                        }
                        if (allowed || record.Length != 2 || !long.TryParse(record[0], out var expired) ||
                            expired < DateTimeOffset.UtcNow.ToUnixTimeSeconds()) File.Delete(previewTicketFile);
                    } catch (IOException) { }
                }
            }
            if (!allowed) return (IResult)Results.StatusCode(403);
            var html = """
        <!doctype html><meta charset="utf-8"><title>Wallpaper Bridge — local preview</title>
        <style>body{margin:0;background:#18181b;color:#fff;font:15px system-ui}#vid{width:100vw;height:100vh;object-fit:cover}#hud{position:fixed;top:16px;left:16px;background:#171717dd;padding:16px;border-radius:10px;max-width:450px}button{padding:8px;margin:4px}</style>
        <video id="vid" muted autoplay playsinline loop></video><div id="hud"><h3>Local media preview (not Spotify)</h3><p id="status">Connecting…</p><button onclick="next()">Next wallpaper</button></div>
        <script>
        history.replaceState(null,'','/preview');
        const key=__PREVIEW_KEY__;let last='';
        async function next(){await fetch('/v1/action/next?key='+encodeURIComponent(key),{method:'POST'});}
        async function poll(){try{let r=await fetch('/v1/state?key='+encodeURIComponent(key),{cache:'no-store'});if(!r.ok)throw Error(r.status);let s=await r.json();document.querySelector('#status').textContent=s.status+' · '+s.type+' · '+(s.message||'')+(s.detection&&String(s.status).startsWith('Detection')?' · '+s.detection:'');if(s.revision!==last){last=s.revision;let v=document.querySelector('#vid');if(s.mediaUrl){v.src=s.mediaUrl;v.play().catch(e=>{document.querySelector('#status').textContent='Preview playback failed: '+e.name;});}else{v.pause();v.removeAttribute('src');v.load();}}}catch(e){document.querySelector('#status').textContent='Helper unavailable: '+e.message}}
        setInterval(poll,2000);poll();
        </script>
        """;
            return (IResult)Results.Text(html.Replace("__PREVIEW_KEY__", JsonSerializer.Serialize(secret)), "text/html", Encoding.UTF8);
        });
    }
}
