@echo off
cd /d "%~dp0"
call "%~dp0tools\Prepare-PowerShell.cmd"
if errorlevel 1 (
  echo PowerShell script preparation was blocked. Review the policy message above.
  pause
  exit /b 1
)
powershell.exe -NoProfile -File "%~dp0tools\Start-Bridge.ps1" -SelfTest
set CODE=%ERRORLEVEL%
echo.
echo Self-test exit code: %CODE%
pause
exit /b %CODE%
