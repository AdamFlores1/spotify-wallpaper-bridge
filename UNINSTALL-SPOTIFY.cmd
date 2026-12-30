@echo off
setlocal
cd /d "%~dp0"
echo This will remove only the Spotify Wallpaper Bridge Spicetify extension and run spicetify apply.
choice /M "Uninstall Spotify Wallpaper Bridge extension"
if errorlevel 2 exit /b 0
echo.
call "%~dp0tools\Prepare-PowerShell.cmd"
if errorlevel 1 (
  echo PowerShell script preparation was blocked. Review the policy message above.
  pause
  exit /b 1
)
powershell.exe -NoProfile -File "%~dp0tools\Setup-Desktop.ps1" -Remove
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" echo Installer exited with code %RC%.
pause
exit /b %RC%
