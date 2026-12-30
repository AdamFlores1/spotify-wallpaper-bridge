@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0tools\Stop-Bridge.ps1"
set "CODE=%ERRORLEVEL%"
echo.
pause
exit /b %CODE%
