[CmdletBinding()]
param([string]$Wallpaper='', [int]$Monitor=0, [switch]$DiagnosticsOnly, [switch]$SelfTest, [switch]$WithSpotify)
$ErrorActionPreference='Stop'
# -WithSpotify starts Spotify (or asks an existing instance to show its window) before
# the helper starts. The helper stays in this visible console until Ctrl+C or a manual stop.
$root=Split-Path -Parent $PSScriptRoot
$project=Join-Path $root 'src\BridgeHelper\BridgeHelper.csproj'
$dll=Join-Path $root 'src\BridgeHelper\bin\Release\net10.0\BridgeHelper.dll'
$prebuilt=Join-Path $root 'prebuilt\BridgeHelper.exe'
try {
  # Every helper source file counts, both for rebuild detection and for prebuilt freshness:
  # editing only WindowsPseudoConsole.cs or DetectionGrace.cs must invalidate both.
  $sources=@(Get-ChildItem -LiteralPath (Join-Path $root 'src\BridgeHelper') -Filter '*.cs' -File | ForEach-Object { $_.FullName }) + @($project)
  # The single-file exe from tools\Build-Prebuilt.ps1 is preferred only while it is newer than
  # every helper source file: a stale prebuilt must never shadow newer code, so that case
  # falls back to the SDK build below.
  $usePrebuilt=$false; $prebuiltStale=$false
  if(Test-Path -LiteralPath $prebuilt){
    $exeTime=(Get-Item -LiteralPath $prebuilt).LastWriteTimeUtc
    foreach($s in $sources){if((Get-Item -LiteralPath $s).LastWriteTimeUtc -gt $exeTime){$prebuiltStale=$true;break}}
    $usePrebuilt=-not $prebuiltStale
  }
  if(-not $usePrebuilt){
    if(-not(Get-Command dotnet -ErrorAction SilentlyContinue)){
      throw 'Install .NET 10 SDK manually: winget install Microsoft.DotNet.SDK.10'
    }
    # Merge stderr: PowerShell 5.1 can turn a benign banner/warning on stderr into a terminating
    # NativeCommandError, and the version check must survive such noise.
    $ver=((& dotnet --version 2>&1) | Select-Object -Last 1)
    if($LASTEXITCODE -ne 0 -or $ver -notmatch '^10\.') {throw ".NET 10 SDK required. Found: $ver. Install with winget install Microsoft.DotNet.SDK.10"}
  }
  if(-not $DiagnosticsOnly -and -not $SelfTest){
    $client=[Net.Sockets.TcpClient]::new()
    try {
      $client.Connect('127.0.0.1',47691)
      throw 'Port 47691 is occupied. Stop the existing bridge or identify the listener; do not launch a second instance.'
    }catch [Net.Sockets.SocketException] {
      # Any connect failure means nothing is listening; the helper's own single-instance
      # guard and port bind are the authority. A non-refused socket error - possible right
      # after a session resume - must not kill the starter silently.
    }finally{$client.Dispose()}
  }
  Push-Location $root
  try {
    $runArgs=@()
    if($DiagnosticsOnly){$runArgs+='--diagnose'}
    elseif($SelfTest){$runArgs+='--self-test'}
    else {
      if($Wallpaper){$runArgs+=@('--wallpaper',$Wallpaper)}
      $runArgs+=@('--monitor',"$Monitor")
    }
    if($WithSpotify -and -not $DiagnosticsOnly -and -not $SelfTest){
      # Run the simple Spotify launcher in this same visible session. It never
      # terminates Spotify and reports any startup issue directly in the console.
      & (Join-Path $PSScriptRoot 'Ensure-Spotify.ps1')
    }
    if($usePrebuilt){
      Write-Host 'Using prebuilt BridgeHelper.exe (newer than all helper sources).'
      & $prebuilt @runArgs
    } else {
      if($prebuiltStale){Write-Host 'Prebuilt BridgeHelper.exe is stale; refresh it with tools\Build-Prebuilt.ps1. Using the SDK build.'}
      # Every helper source file counts: editing only WindowsPseudoConsole.cs or DetectionGrace.cs must also trigger a rebuild.
      $mustBuild=(-not (Test-Path -LiteralPath $dll))
      if(-not $mustBuild){
        $built=(Get-Item -LiteralPath $dll).LastWriteTimeUtc
        foreach($s in $sources){if((Get-Item -LiteralPath $s).LastWriteTimeUtc -gt $built){$mustBuild=$true;break}}
      }
      if($mustBuild){
        # Merge native stderr into the host stream: PowerShell 5.1 can otherwise turn a benign
        # build banner/warning on stderr into a terminating NativeCommandError.
        & dotnet build $project -c Release --nologo 2>&1 | ForEach-Object { Write-Host $_ }
        if($LASTEXITCODE -ne 0){throw '.NET build failed. Include the build output in a GitHub issue.'}
      } else {Write-Host 'Using up-to-date helper build.'}
      $allArgs=@($dll)+$runArgs
      & dotnet @allArgs
    }
    $code=$LASTEXITCODE
    if($DiagnosticsOnly -or $SelfTest){exit $code}
    # Ordinary console stops include Ctrl+C (130 / 0xC000013A). The helper runs in this
    # foreground session; use Ctrl+C for a graceful stop or STOP-BRIDGE.cmd for a manual stop.
    if($code -ne 0 -and $code -ne 130 -and $code -ne -1073741510 -and $code -ne -1){
      throw "Helper exited with code $code; export diagnostics."
    }
  } finally {Pop-Location}
} catch {
  # Record the failure type in the helper log before rethrowing; the details remain visible
  # in this console so the user can diagnose the failed start.
  try {
    Add-Content -LiteralPath (Join-Path $env:LOCALAPPDATA 'SpotifyWallpaperBridge\bridge.log') `
      -Value ('{0:O} starter_failed error={1}' -f [DateTimeOffset]::UtcNow,$_.Exception.GetType().Name)
  } catch { }
  throw
}
