// Isolated Windows-only ConPTY query. Experimentally provides a console to Wallpaper Engine's
// GUI-subsystem getWallpaper CLI, which can return 0 bytes when launched with redirected stdout.
// The client appears to print to its *parent's* console, so the default mode roots the pseudoconsole
// at cmd.exe (console subsystem) and lets cmd start the client; a direct mode is kept for comparison.
// This launches only the short-lived official CLI client (and cmd.exe); it does not attach to, inject
// into, terminate, or manipulate the running Wallpaper Engine process.
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

internal static class WindowsPseudoConsole {
    private const uint ExtendedStartupInfoPresent = 0x00080000;
    private const uint PseudoConsoleAttribute = 0x00020016;
    private const uint WaitObject0 = 0;
    private const uint WaitTimeout = 258;
    private const int MaxOutputBytes = 32 * 1024;

    [StructLayout(LayoutKind.Sequential)]
    private struct Coord { public short X, Y; public Coord(short x, short y) { X=x; Y=y; } }
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    private struct StartupInfo {
        public int cb;
        public IntPtr lpReserved, lpDesktop, lpTitle;
        public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public short wShowWindow, cbReserved2;
        public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct StartupInfoEx { public StartupInfo StartupInfo; public IntPtr lpAttributeList; }
    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessInformation { public IntPtr hProcess, hThread; public uint dwProcessId, dwThreadId; }

    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern bool CreatePipe(out SafeFileHandle read, out SafeFileHandle write, IntPtr attributes, uint size);
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern int CreatePseudoConsole(Coord size, SafeFileHandle input, SafeFileHandle output, uint flags, out IntPtr hpc);
    [DllImport("kernel32.dll")]
    private static extern void ClosePseudoConsole(IntPtr hpc);
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern bool InitializeProcThreadAttributeList(IntPtr attrs, int count, int flags, ref IntPtr size);
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern bool UpdateProcThreadAttribute(IntPtr attrs, uint flags, IntPtr attribute, IntPtr value, IntPtr valueSize, IntPtr previous, IntPtr returnSize);
    [DllImport("kernel32.dll")]
    private static extern void DeleteProcThreadAttributeList(IntPtr attrs);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, EntryPoint="CreateProcessW", SetLastError=true)]
    [return:MarshalAs(UnmanagedType.Bool)]
    private static extern bool CreateProcess(
        string executable, StringBuilder commandLine, IntPtr processAttributes, IntPtr threadAttributes,
        [MarshalAs(UnmanagedType.Bool)] bool inheritHandles, uint flags, IntPtr environment, string? directory,
        ref StartupInfoEx startup, out ProcessInformation process);
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern bool TerminateProcess(IntPtr handle, uint exitCode);
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern bool GetExitCodeProcess(IntPtr handle, out uint exitCode);
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern bool CloseHandle(IntPtr handle);

    // The result contains terminal output ONLY in memory; no wallpaper paths are written to logs.
    public static async Task<(bool Completed, string Output, string Reason)> QueryAsync(string executable, int monitor, int timeoutMs, bool viaCmd, CancellationToken cancellation) {
        if (!OperatingSystem.IsWindows()) return (false, "", "pty-not-windows");
        if (cancellation.IsCancellationRequested) return (false, "", "pty-cancelled");
        string application;
        StringBuilder command;
        if (viaCmd) {
            // Nothing user-supplied reaches the shell: monitor is an integer and the executable is the
            // discovered Wallpaper Engine client. Refuse any path with cmd metacharacters rather than escape.
            if (executable.IndexOfAny(new[] { '%', '^', '&', '|', '<', '>', '"', '!' }) >= 0) return (false, "", "pty-cmd-unsafe-path");
            application = Path.Combine(Environment.SystemDirectory, "cmd.exe");
            // /s strips the outer quotes; `start /b /wait` makes cmd stay alive until the GUI client exits.
            command = new StringBuilder($"\"{application}\" /d /s /c \"start \"\" /b /wait \"{executable}\" -control getWallpaper -monitor {monitor}\"");
        } else {
            application = executable;
            command = new StringBuilder($"\"{executable}\" -control getWallpaper -monitor {monitor}");
        }
        SafeFileHandle? inputRead=null, inputWrite=null, outputRead=null, outputWrite=null;
        IntPtr pseudo=IntPtr.Zero, attrs=IntPtr.Zero;
        ProcessInformation child=default;
        bool attrInitialized=false;
        bool childCompleted=false;
        Task<string>? outputTask=null;
        try {
            if (!CreatePipe(out var ir, out var iw, IntPtr.Zero, 0)) throw new Win32Exception(Marshal.GetLastWin32Error());
            inputRead=ir; inputWrite=iw;
            if (!CreatePipe(out var outputReader, out var outputWriter, IntPtr.Zero, 0)) throw new Win32Exception(Marshal.GetLastWin32Error());
            outputRead=outputReader; outputWrite=outputWriter;
            int hr=CreatePseudoConsole(new Coord(200, 20), inputRead, outputWrite, 0, out pseudo);
            if(hr!=0) return (false, "", "pty-create-failed");
            // Drain from the moment the pseudoconsole exists so its startup traffic can never block it.
            var reader=outputRead;
            outputTask=Task.Run(() => ReadOutput(reader), CancellationToken.None);
            IntPtr bytes=IntPtr.Zero;
            InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref bytes);
            if(bytes==IntPtr.Zero) return (false,"","pty-attributes-size");
            attrs=Marshal.AllocHGlobal(bytes);
            if(!InitializeProcThreadAttributeList(attrs, 1, 0, ref bytes)) throw new Win32Exception(Marshal.GetLastWin32Error());
            attrInitialized=true;
            // Per Microsoft's sample the attribute value is the HPCON itself (not a pointer to it).
            if(!UpdateProcThreadAttribute(attrs, 0, (IntPtr)PseudoConsoleAttribute, pseudo, (IntPtr)IntPtr.Size, IntPtr.Zero, IntPtr.Zero))
                throw new Win32Exception(Marshal.GetLastWin32Error());
            var startup=new StartupInfoEx { StartupInfo=new StartupInfo { cb=Marshal.SizeOf<StartupInfoEx>() }, lpAttributeList=attrs };
            if(!CreateProcess(application, command, IntPtr.Zero, IntPtr.Zero, false, ExtendedStartupInfoPresent,
                IntPtr.Zero, Path.GetDirectoryName(executable), ref startup, out child))
                throw new Win32Exception(Marshal.GetLastWin32Error());
            // Free only the child-side ends; the host keeps inputWrite open until the session is finished
            // (closing it early can signal a broken channel to the pseudoconsole).
            inputRead.Dispose(); inputRead=null;
            outputWrite.Dispose(); outputWrite=null;
            // Waiting on a background thread means cancellation cannot block helper HTTP requests.
            // Poll in short slices so cancellation is honored promptly and no thread blocks for the timeout.
            var deadline=Environment.TickCount64+timeoutMs;
            uint wait;
            while(true) {
                wait=WaitForSingleObject(child.hProcess,0);
                if(wait!=WaitTimeout || cancellation.IsCancellationRequested || Environment.TickCount64>=deadline) break;
                await Task.Delay(50, CancellationToken.None);
            }
            if(wait==WaitTimeout || cancellation.IsCancellationRequested) {
                // Terminate only the short-lived tree created above (cmd.exe and the client it started), not Wallpaper Engine itself.
                KillTree(child);
                return (false, "", wait==WaitTimeout ? "pty-timeout" : "pty-cancelled");
            }
            if(wait!=WaitObject0) return (false, "", "pty-wait-failed");
            childCompleted=true;
            var exitKnown=GetExitCodeProcess(child.hProcess,out var exit);
            // Give the pseudoconsole renderer a moment to flush the last frame before EOF.
            await Task.Delay(150, CancellationToken.None);
            ClosePseudoConsole(pseudo); pseudo=IntPtr.Zero;
            string output;
            try { output=await outputTask.WaitAsync(TimeSpan.FromSeconds(2), cancellation); }
            catch (TimeoutException) { return (false, "", "pty-drain-timeout"); }
            return (true, output, exitKnown && exit==0 ? "pty-completed" : "pty-exit-"+(exitKnown ? exit.ToString() : "unknown"));
        } catch (OperationCanceledException) { return (false, "", "pty-cancelled"); }
          catch (Exception ex) {
            // Type name only: never a message or stack trace, which could contain local paths.
            return (false, "", "pty-"+ex.GetType().Name);
        } finally {
            if(child.hProcess!=IntPtr.Zero) {
                if(!childCompleted) {
                    // Fail closed on setup exceptions: never leave the query child running.
                    if(GetExitCodeProcess(child.hProcess,out var runningCode) && runningCode==259)
                        KillTree(child);
                }
                CloseHandle(child.hProcess);
            }
            if(child.hThread!=IntPtr.Zero) CloseHandle(child.hThread);
            // Close the read side *before* closing a ConPTY to avoid synchronous drain deadlocks.
            outputRead?.Dispose();
            inputWrite?.Dispose();inputRead?.Dispose();outputWrite?.Dispose();
            if(pseudo!=IntPtr.Zero) ClosePseudoConsole(pseudo);
            if(attrInitialized) DeleteProcThreadAttributeList(attrs);
            if(attrs!=IntPtr.Zero) Marshal.FreeHGlobal(attrs);
        }
    }
    // Kills the process we created and its descendants (cmd.exe -> `start /wait` client). While we still hold
    // child.hProcess the PID cannot be reused, so this cannot target an unrelated process.
    private static void KillTree(ProcessInformation child) {
        try { using var p=Process.GetProcessById((int)child.dwProcessId); p.Kill(entireProcessTree:true); }
        catch { }
        TerminateProcess(child.hProcess, 1);
    }
    private static string ReadOutput(SafeFileHandle handle) {
        var buffer=new MemoryStream();
        try {
            using var stream=new FileStream(handle, FileAccess.Read, 4096, isAsync:false);
            var scratch=new byte[2048];
            int length;
            while((length=stream.Read(scratch,0,scratch.Length))>0) {
                if(buffer.Length+length>MaxOutputBytes) break;
                buffer.Write(scratch,0,length);
            }
        } catch (Exception ex) when (ex is IOException or ObjectDisposedException or UnauthorizedAccessException or ArgumentException) {
            // A closed or broken pseudoconsole pipe ends the read; keep whatever arrived.
        }
        return Encoding.UTF8.GetString(buffer.ToArray());
    }
}
