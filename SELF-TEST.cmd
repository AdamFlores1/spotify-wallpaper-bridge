@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0tools\Start-Bridge.ps1" -SelfTest
set "CODE=%ERRORLEVEL%"
echo.
echo Self-test exit code: %CODE%
pause
exit /b %CODE%
