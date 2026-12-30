@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0tests\Test-PreviewTicket.ps1"
set "CODE=%ERRORLEVEL%"
echo.
echo Preview ticket test exit code: %CODE%
pause
exit /b %CODE%
