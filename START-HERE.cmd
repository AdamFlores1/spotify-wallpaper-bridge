@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0tools\Start-Bridge.ps1"
set "CODE=%ERRORLEVEL%"
echo.
echo If the launcher reports port 47691 is occupied, the bridge is already running.
echo Otherwise run DIAGNOSE.cmd or EXPORT-REPORT.cmd and review the sanitized report.
pause
exit /b %CODE%
