@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0tools\Smoke-Test.ps1"
set "CODE=%ERRORLEVEL%"
echo.
echo Smoke-test exit code: %CODE%
pause
exit /b %CODE%
