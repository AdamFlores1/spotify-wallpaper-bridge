@echo off
setlocal
rem Remove Mark-of-the-Web only from this project's own PowerShell scripts.
rem This does not change any PowerShell execution-policy scope and never uses Bypass.
set "PROJECT_ROOT=%~dp0.."
powershell.exe -NoLogo -NoProfile -Command "$ErrorActionPreference = 'Stop'; $root = [IO.Path]::GetFullPath($env:PROJECT_ROOT); $policy = Get-ExecutionPolicy; if ($policy -eq 'AllSigned' -or $policy -eq 'Restricted') { Write-Host ('Blocked by effective PowerShell policy: ' + $policy); Get-ExecutionPolicy -List | Format-Table -AutoSize; exit 2 }; foreach ($relativeDir in @('tools','tests')) { $dir = Join-Path $root $relativeDir; if (Test-Path -LiteralPath $dir) { Get-ChildItem -LiteralPath $dir -Filter '*.ps1' -File -Recurse | ForEach-Object { Unblock-File -LiteralPath $_.FullName -ErrorAction Stop } } }; Write-Host 'Prepared this project''s PowerShell scripts for the current policy. No execution policy was changed.'"
set "RC=%ERRORLEVEL%"
exit /b %RC%
