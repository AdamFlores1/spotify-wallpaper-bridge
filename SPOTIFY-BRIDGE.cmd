@echo off
cd /d "%~dp0"
echo Starting Spotify and the Wallpaper Bridge. Keep this window open while the Bridge is in use.
powershell.exe -NoLogo -NoProfile -File "%~dp0tools\Start-Bridge.ps1" -WithSpotify
set "CODE=%ERRORLEVEL%"
echo.
if not "%CODE%"=="0" echo Bridge exited with code %CODE%. Review the message above or run DIAGNOSE.cmd.
pause
exit /b %CODE%
