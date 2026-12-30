// Spotify Wallpaper Bridge - first Windows prototype; no Spotify account access.
using System.Security.Cryptography;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Logging;

const int Port = 47691;
const string Version = "0.2.8";
// A bare "ffmpeg" must never resolve to a file in the current directory (the package folder).
Environment.SetEnvironmentVariable("NoDefaultCurrentDirectoryInExePath", "1");
string[] argv = Environment.GetCommandLineArgs().Skip(1).ToArray();
string? arg(string name) { var n = Array.IndexOf(argv, name); return n >= 0 && n + 1 < argv.Length ? argv[n + 1] : null; }
bool has(string name) => argv.Contains(name, StringComparer.OrdinalIgnoreCase);
var dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SpotifyWallpaperBridge");
Directory.CreateDirectory(dataDir);
var overrideFile = arg("--wallpaper");
var monitor = int.TryParse(arg("--monitor"), out var mon) && mon >= 0 && mon <= 16 ? mon : 0;
var engine = new Engine(dataDir, monitor, overrideFile);
if (has("--diagnose") || has("--probe-detection")) { await engine.DiagnoseAsync(); return; }
if (has("--self-test")) { Environment.ExitCode = await engine.SelfTestAsync(); return; }
var logPath = Path.Combine(dataDir, "bridge.log");
// Every exit becomes a log line so an unexpected termination is attributable afterwards.
AppDomain.CurrentDomain.UnhandledException += (_, e) => {
    var ex = e.ExceptionObject as Exception;
    Engine.AppendLog(logPath, $"{DateTimeOffset.UtcNow:O} helper_crashing exception={(ex is null ? e.ExceptionObject.GetType().Name : ex.GetType().Name)} terminating={e.IsTerminating}");
};
AppDomain.CurrentDomain.ProcessExit += (_, _) => {
    engine.StopConfigWatch();
    Engine.AppendLog(logPath, $"{DateTimeOffset.UtcNow:O} helper_process_exit code={Environment.ExitCode}");
};
TaskScheduler.UnobservedTaskException += (_, e) =>
    Engine.AppendLog(logPath, $"{DateTimeOffset.UtcNow:O} helper_unobserved_task exception={e.Exception.GetBaseException().GetType().Name}");
// One helper per session: a second instance would otherwise die on the port bind with a crash.
// An abandoned mutex (a crashed predecessor) is acquired, so a crash can never lock the bridge out.
using var singleton = new Mutex(false, @"Local\SpotifyWallpaperBridge.Helper");
bool owned;
try { owned = singleton.WaitOne(TimeSpan.Zero); } catch (AbandonedMutexException) { owned = true; }
if (!owned) {
    Engine.AppendLog(logPath, $"{DateTimeOffset.UtcNow:O} helper_instance_active");
    Environment.ExitCode = 2; return;
}
var keyFile = Path.Combine(dataDir, "session.key");
if (!File.Exists(keyFile)) File.WriteAllText(keyFile, Convert.ToHexString(RandomNumberGenerator.GetBytes(32)));
var secret = File.ReadAllText(keyFile).Trim();
if (secret.Length != 64 || !secret.All(Uri.IsHexDigit)) throw new InvalidOperationException("Invalid session.key; do not paste it into chats.");
var builder = WebApplication.CreateBuilder(argv);
builder.WebHost.UseUrls($"http://127.0.0.1:{Port}");
builder.Logging.ClearProviders();
builder.Logging.AddConsole();
builder.Logging.SetMinimumLevel(LogLevel.Warning); // Prevent request URLs (and local capability tokens) from reaching ordinary logs.
var app = builder.Build();
BridgeServer.MapEndpoints(app, engine, secret, dataDir, Port, Version);
var cts = new CancellationTokenSource();
app.Lifetime.ApplicationStopping.Register(() => cts.Cancel());
// Observe the detection loop: an escaped exception must surface in the status instead of silently freezing it.
_ = Task.Run(() => engine.RunAsync(cts.Token)).ContinueWith(
    t => engine.ReportLoopFault(t.Exception!.GetBaseException()), TaskContinuationOptions.OnlyOnFaulted);
// A broken or redirected console must not become a pre-log death: the banner is cosmetic.
try { Console.WriteLine("Spotify Wallpaper Bridge prototype - localhost only"); } catch { }
try { Console.WriteLine("For a local visual preview, run OPEN-PREVIEW.cmd. Ctrl+C stops the helper."); } catch { }
try { Console.WriteLine("Helper stores a private key in user-local AppData. Do not share it."); } catch { }
try {
    await app.RunAsync();
    Engine.AppendLog(logPath, $"{DateTimeOffset.UtcNow:O} helper_stopped reason=host");
} catch (Exception ex) when (ex is not OperationCanceledException) {
    // Includes a port-bind failure (a lost race or an occupied port): logged, then surfaced
    // by the starter's exit-code check instead of vanishing.
    Engine.AppendLog(logPath, $"{DateTimeOffset.UtcNow:O} helper_fatal exception={ex.GetType().Name}");
    throw;
}
