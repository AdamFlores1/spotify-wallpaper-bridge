@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0tools\Start-Bridge.ps1" -DiagnosticsOnly
set "CODE=%ERRORLEVEL%"
echo.
echo Diagnostic exit code: %CODE%
pause
exit /b %CODE%
