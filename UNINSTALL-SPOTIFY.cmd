@echo off
setlocal
cd /d "%~dp0"
echo This will remove only the Spotify Wallpaper Bridge Spicetify extension and run spicetify apply.
choice /M "Uninstall Spotify Wallpaper Bridge extension"
if errorlevel 2 exit /b 0
echo.
powershell.exe -NoProfile -File "%~dp0tools\Setup-Desktop.ps1" -Remove
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" echo Installer exited with code %RC%.
pause
exit /b %RC%
