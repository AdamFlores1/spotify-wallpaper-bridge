@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0tools\Verify-Corrections.ps1"
set "CODE=%ERRORLEVEL%"
echo.
echo Validation finished. Review the summary before sharing any files.
pause
exit /b %CODE%
