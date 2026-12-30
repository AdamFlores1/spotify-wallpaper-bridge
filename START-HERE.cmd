@echo off
cd /d "%~dp0"
call "%~dp0tools\Prepare-PowerShell.cmd"
if errorlevel 1 (
  echo PowerShell script preparation was blocked. Review the policy message above.
  pause
  exit /b 1
)
powershell.exe -NoProfile -File "%~dp0tools\Start-Bridge.ps1"
echo.
echo If the launcher reports port 47691 is occupied, the bridge is already running
echo (autostart): STOP-BRIDGE.cmd stops it. Otherwise run tools\Export-Diagnostics.ps1
echo or open a GitHub issue with the build error.
pause
