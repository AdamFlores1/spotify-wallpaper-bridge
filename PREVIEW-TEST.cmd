@echo off
cd /d "%~dp0"
call "%~dp0tools\Prepare-PowerShell.cmd"
if errorlevel 1 (
  echo PowerShell script preparation was blocked. Review the policy message above.
  pause
  exit /b 1
)
powershell.exe -NoProfile -File "%~dp0tests\Test-PreviewTicket.ps1"
set CODE=%ERRORLEVEL%
echo.
echo Preview ticket test exit code: %CODE%
pause
exit /b %CODE%
