// Finding and running external programs (FFmpeg, Wallpaper Engine).
using System.Diagnostics;
using System.Text;

internal sealed partial class Engine {
    private static string? FindTool(string name, string command) {
        var candidates = new List<string>();
        var envDir = Environment.GetEnvironmentVariable("SWB_FFMPEG_DIR");
        if (!string.IsNullOrWhiteSpace(envDir)) candidates.Add(envDir);
        candidates.AddRange((Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator));
        // Common user-level installers (winget shims, Chocolatey, portable C:\ffmpeg) without touching PATH.
        try { candidates.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Microsoft","WinGet","Links")); } catch {}
        candidates.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),"chocolatey","bin"));
        candidates.Add(Path.Combine(Path.GetPathRoot(Environment.SystemDirectory) ?? "C:\\","ffmpeg","bin"));
        foreach(var path in candidates) {
            if(string.IsNullOrWhiteSpace(path))continue;
            try { var f=Path.Combine(path,name); if(File.Exists(f)) return f; } catch{}
        }
        // Absolute path isn't needed if PATH resolves it at process launch.
        return command;
    }
    private static string? DiscoverWallpaperEngine() {
        foreach(var name in new[]{"wallpaper64","wallpaper32"}) {
            foreach(var proc in Process.GetProcessesByName(name)) {
                try { var path = proc.MainModule?.FileName; if(path is not null && File.Exists(path))return path; } catch{} finally{proc.Dispose();}
            }
        }
        var steamX86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
        var steamPath = Path.Combine(steamX86,"Steam","steamapps","common","wallpaper_engine");
        foreach(var name in new[]{"wallpaper64.exe","wallpaper32.exe"}) {
            var f=Path.Combine(steamPath,name);if(File.Exists(f))return f;
        }
        return null;
    }
    private static async Task<(int Exit,string Out,string Error)> ProcessAsync(string exe, IEnumerable<string> args, int timeoutMs, CancellationToken ct) {
        using var p = new Process();
        p.StartInfo = new ProcessStartInfo(exe){UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true,RedirectStandardInput=true};
        p.StartInfo.StandardInputEncoding = Encoding.UTF8;
        foreach(var a in args)p.StartInfo.ArgumentList.Add(a);
        p.Start();
        if(Path.GetFileNameWithoutExtension(exe).Equals("ffmpeg",StringComparison.OrdinalIgnoreCase)) {
            try {p.PriorityClass=ProcessPriorityClass.BelowNormal;} catch { /* May be unavailable on this OS. */ }
        }
        p.StandardInput.Close(); // Tools cannot read keystrokes from the helper terminal.
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(ct);
        linked.CancelAfter(timeoutMs);
        try {
            var stdout=p.StandardOutput.ReadToEndAsync(linked.Token);
            var stderr=p.StandardError.ReadToEndAsync(linked.Token);
            await p.WaitForExitAsync(linked.Token);
            return(p.ExitCode, await stdout,await stderr);
        } catch (OperationCanceledException) {
            try {p.Kill(entireProcessTree:true);}catch{}
            if (!ct.IsCancellationRequested) throw new TimeoutException("Local tool exceeded its timeout");
            throw;
        }
    }
    private static async Task<bool> HasTool(string? tool) {
        if(tool is null)return false;
        try { var r=await ProcessAsync(tool, new[]{"-version"},4000,CancellationToken.None);return r.Exit==0; }catch{return false;}
    }
    private static bool IsEngineRunning() {
        foreach(var name in new[]{"wallpaper64","wallpaper32"}) {
            var instances=Process.GetProcessesByName(name);
            try {if(instances.Length>0)return true;}
            finally {foreach(var instance in instances)instance.Dispose();}
        }
        return false;
    }
}
