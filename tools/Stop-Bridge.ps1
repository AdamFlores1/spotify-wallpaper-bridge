[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
$root = Split-Path -Parent $PSScriptRoot
$expectedDll = [IO.Path]::GetFullPath((Join-Path $root 'src\BridgeHelper\bin\Release\net10.0\BridgeHelper.dll'))
$expectedExe = [IO.Path]::GetFullPath((Join-Path $root 'prebuilt\BridgeHelper.exe'))
$listeners=Get-NetTCPConnection -LocalPort 47691 -State Listen -ErrorAction SilentlyContinue
if(-not $listeners){Write-Host 'Bridge already stopped (nothing is listening on 127.0.0.1:47691).';exit 0}
$ownerIds=@($listeners|Select-Object -ExpandProperty OwningProcess -Unique)
foreach($procId in $ownerIds){
  $p=Get-Process -Id $procId -ErrorAction SilentlyContinue
  if(-not $p){continue}

  # A PID and generic process name are not sufficient: another dotnet application could
  # legitimately own this port. Confirm the command line or executable path points to
  # this exact project before allowing the manual stop to terminate anything.
  $details=Get-CimInstance -ClassName Win32_Process -Filter ("ProcessId = {0}" -f [int]$procId) -ErrorAction SilentlyContinue
  if(-not $details){
    Write-Host ('Cannot verify the owner of port 47691 (pid '+$procId+'); refusing to stop it. Use Ctrl+C in the Bridge console.')
    continue
  }
  $isProjectHelper=$false
  if($p.ProcessName -eq 'BridgeHelper' -and $details.ExecutablePath){
    try{$actualExe=[IO.Path]::GetFullPath([string]$details.ExecutablePath)}catch{$actualExe=''}
    $isProjectHelper=[string]::Equals($actualExe,$expectedExe,[StringComparison]::OrdinalIgnoreCase)
  } elseif($p.ProcessName -eq 'dotnet' -and $details.CommandLine){
    $isProjectHelper=([string]$details.CommandLine).IndexOf($expectedDll,[StringComparison]::OrdinalIgnoreCase) -ge 0
  }
  if(-not $isProjectHelper){
    Write-Host ('Port 47691 is owned by '+$p.ProcessName+' (pid '+$procId+') but its command line does not identify this project helper; refusing to stop it.')
    continue
  }

  # This is an explicit manual stop of the confirmed helper only. Ctrl+C in the
  # foreground launcher remains the preferred graceful shutdown path.
  try{Add-Content -LiteralPath (Join-Path $env:LOCALAPPDATA 'SpotifyWallpaperBridge\bridge.log') -Value ('{0:O} manual_stopped_helper pid={1}' -f [DateTimeOffset]::UtcNow,$procId)}catch{}
  Stop-Process -Id $procId -Force
  Write-Host ('Stopped this project Bridge ('+$p.ProcessName+' pid '+$procId+').')
}
