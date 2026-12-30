@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0tools\Open-Preview.ps1"
set "CODE=%ERRORLEVEL%"
if not "%CODE%"=="0" echo Preview launch failed with code %CODE%.
exit /b %CODE%
