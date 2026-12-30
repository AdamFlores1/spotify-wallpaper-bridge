@echo off
setlocal
cd /d "%~dp0"
echo Wallpaper Engine auto-detection probe - no manual wallpaper path needed.
echo Runs up to three read-only getWallpaper probes: redirected output, a pseudoconsole rooted at cmd.exe, and a direct pseudoconsole.
echo Does not install, configure, or alter Spotify or Wallpaper Engine, and starts no server.
echo.
echo NOTE: Wallpaper Engine itself may print the active wallpaper path into THIS window. That is expected.
echo Do not paste any line that contains a path.
echo.
dotnet build "src\BridgeHelper\BridgeHelper.csproj" -c Release --nologo
if errorlevel 1 (
    echo BUILD FAILED. Copy the compiler error text but not private paths.
    pause
    exit /b 1
)
echo.
dotnet "src\BridgeHelper\bin\Release\net10.0\BridgeHelper.dll" --probe-detection
set "RESULT=%ERRORLEVEL%"
echo.
echo Report ONLY: the WallpaperDetected= line, the DetectionCapture= line (counts, never paths),
echo and how many times a wallpaper path appeared in this window above (0, 1, 2 or 3).
pause
exit /b %RESULT%
