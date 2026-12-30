[CmdletBinding()]
param([switch]$SkipVerify)
$ErrorActionPreference='Stop'
# Builds the helper as a single self-contained exe into prebuilt\, so a machine without the
# .NET SDK can still run the bridge. The launcher prefers this exe only while it is newer than
# every BridgeHelper source file, so a stale prebuilt can never shadow newer code; rebuild here
# after changing the helper (or delete prebuilt\ to fall back to the SDK build).
#
# No IL trimming: Kestrel's options binding relies on reflection that trimming breaks. Native
# libraries are embedded (extracted at first run) and the file is compressed to keep it small.
#
# Note: an unsigned single-file exe is a classic SmartScreen / antivirus false-positive shape
# (the same file that ran fine from bin\ gets flagged). If Windows or the AV quarantines it,
# restore it and prefer the SDK build path instead; see README.
$root=Split-Path -Parent $PSScriptRoot
$project=Join-Path $root 'src\BridgeHelper\BridgeHelper.csproj'
$outDir=Join-Path $root 'prebuilt'
if(-not(Get-Command dotnet -ErrorAction SilentlyContinue)){
  throw 'Install .NET 10 SDK manually: winget install Microsoft.DotNet.SDK.10'
}
# Merge stderr: PowerShell 5.1 can turn a benign banner/warning on stderr into a terminating
# NativeCommandError, and the version check must survive such noise.
$ver=((& dotnet --version 2>&1) | Select-Object -Last 1)
if($LASTEXITCODE -ne 0 -or $ver -notmatch '^10\.') {throw ".NET 10 SDK required. Found: $ver. Install with winget install Microsoft.DotNet.SDK.10"}
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
& dotnet publish $project -c Release -r win-x64 --self-contained true `
  -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true `
  -p:EnableCompressionInSingleFile=true -p:DebugType=None -p:DebugSymbols=false --nologo -v q
if($LASTEXITCODE -ne 0){throw 'dotnet publish failed.'}
$published=Join-Path $root 'src\BridgeHelper\bin\Release\net10.0\win-x64\publish\BridgeHelper.exe'
$exe=Join-Path $outDir 'BridgeHelper.exe'
if(-not(Test-Path $published)){throw 'Publish did not produce BridgeHelper.exe.'}
Copy-Item $published $exe -Force
if(-not $SkipVerify){
  # --self-test binds no port, so it is safe while a live helper serves on 47691.
  & $exe --self-test
  if($LASTEXITCODE -ne 0){throw 'Prebuilt exe failed --self-test.'}
}
$exeHash=(Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash.ToLowerInvariant()
$sidecar=Join-Path $outDir 'BridgeHelper.exe.sha256'
[IO.File]::WriteAllText($sidecar,("$exeHash  BridgeHelper.exe" + [Environment]::NewLine),[Text.Encoding]::ASCII)
Write-Output ('OK: ' + $exe + ' (' + [math]::Round((Get-Item $exe).Length/1MB,1) + ' MB)')
Write-Output ('SHA-256: ' + $exeHash)
