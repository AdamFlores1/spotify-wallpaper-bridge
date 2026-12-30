@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0tools\Export-Diagnostics.ps1"
set "CODE=%ERRORLEVEL%"
echo.
if not "%CODE%"=="0" echo Diagnostic export failed with code %CODE%.
pause
exit /b %CODE%
