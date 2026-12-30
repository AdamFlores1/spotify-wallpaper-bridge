[CmdletBinding()]
param([switch]$SkipVerify)
$ErrorActionPreference='Stop'
# Cuts dist\SpotifyBridge-v<version>.zip from the files listed in MANIFEST.sha256 - the manifest
# is the single source of truth for what ships, so the package cannot drift from it. Every hash
# is verified first (a package is never cut from edited-but-unrecorded sources), the manifest
# itself ships inside the zip so the receiver can verify what they got, and the entry count is
# checked afterwards. Regenerate the manifest first whenever the file set or content changes;
# dist/, bin/, obj/ and generated run outputs are excluded from it by design.
#
# Zip entry names carry backslash separators under Windows PowerShell 5.1; Windows Explorer and
# 7-Zip read them correctly, and this package targets Windows only.
$root=Split-Path -Parent $PSScriptRoot
$manifest=Join-Path $root 'MANIFEST.sha256'
if(-not(Test-Path -LiteralPath $manifest)){throw 'MANIFEST.sha256 is missing; it defines the package contents.'}
# The zip must carry the same version the helper reports, so it is parsed from the helper's own constant.
$program=Get-Content -Raw (Join-Path $root 'src\BridgeHelper\Program.cs')
$version=[regex]::Match($program,'const string Version\s*=\s*"([^"]+)"').Groups[1].Value
if(-not $version){throw 'Could not parse the Version constant from Program.cs.'}
$dist=Join-Path $root 'dist'
$zip=Join-Path $dist ('SpotifyBridge-v'+$version+'.zip')
$staging=Join-Path $env:TEMP ('SpotifyBridge-package-'+[guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Force -Path $staging | Out-Null
try {
  $count=0
  foreach($line in (Get-Content -LiteralPath $manifest)){
    if([string]::IsNullOrWhiteSpace($line)){continue}
    $expected=$line.Substring(0,64)
    $rel=$line.Substring(66).Trim().Replace('/','\')
    $src=Join-Path $root $rel
    if(-not(Test-Path -LiteralPath $src)){throw ('Manifest lists a missing file: '+$rel)}
    if(-not $SkipVerify){
      $actual=(Get-FileHash -LiteralPath $src -Algorithm SHA256).Hash.ToLowerInvariant()
      if($actual -ne $expected.ToLowerInvariant()){throw ('Hash mismatch for '+$rel+' - regenerate MANIFEST.sha256 before packaging.')}
    }
    $dst=Join-Path $staging $rel
    $dstDir=Split-Path -Parent $dst
    if(-not(Test-Path -LiteralPath $dstDir)){New-Item -ItemType Directory -Force -Path $dstDir | Out-Null}
    Copy-Item -LiteralPath $src -Destination $dst -Force
    $count++
  }
  # The source manifest deliberately excludes generated binaries. When CI or a developer has
  # built the self-contained helper, include it as an additional verified release payload.
  $prebuiltExe=Join-Path $root 'prebuilt\BridgeHelper.exe'
  $prebuiltSidecar=$prebuiltExe+'.sha256'
  $prebuiltCount=0
  if(Test-Path -LiteralPath $prebuiltExe){
    if(-not(Test-Path -LiteralPath $prebuiltSidecar)){throw 'Prebuilt helper exists but its SHA-256 sidecar is missing; run tools\Build-Prebuilt.ps1 again.'}
    $sidecarText=(Get-Content -LiteralPath $prebuiltSidecar -Raw).Trim()
    if($sidecarText -notmatch '^([a-fA-F0-9]{64})\s+BridgeHelper\.exe$'){throw 'Prebuilt SHA-256 sidecar has an invalid format.'}
    $expectedExeHash=$Matches[1].ToLowerInvariant()
    $actualExeHash=(Get-FileHash -LiteralPath $prebuiltExe -Algorithm SHA256).Hash.ToLowerInvariant()
    if($actualExeHash -ne $expectedExeHash){throw 'Prebuilt helper hash does not match its SHA-256 sidecar.'}
    $prebuiltStage=Join-Path $staging 'prebuilt'
    New-Item -ItemType Directory -Force -Path $prebuiltStage | Out-Null
    Copy-Item -LiteralPath $prebuiltExe -Destination (Join-Path $prebuiltStage 'BridgeHelper.exe') -Force
    Copy-Item -LiteralPath $prebuiltSidecar -Destination (Join-Path $prebuiltStage 'BridgeHelper.exe.sha256') -Force
    $prebuiltCount=2
  }
  Copy-Item -LiteralPath $manifest -Destination (Join-Path $staging 'MANIFEST.sha256') -Force
  if(Test-Path -LiteralPath $zip){Remove-Item -LiteralPath $zip -Force}
  New-Item -ItemType Directory -Force -Path $dist | Out-Null
  Compress-Archive -Path (Join-Path $staging '*') -DestinationPath $zip -CompressionLevel Optimal
  # Post-check: the zip must hold every staged entry, not just most of them.
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zipFile=[System.IO.Compression.ZipFile]::OpenRead($zip)
  try{$entries=$zipFile.Entries.Count}finally{$zipFile.Dispose()}
  $expectedEntries=$count+1+$prebuiltCount
  if($entries -lt $expectedEntries){throw ('Zip has '+$entries+' entries; expected at least '+$expectedEntries+'.')}
  Write-Output ('OK: '+$zip+' ('+[math]::Round((Get-Item -LiteralPath $zip).Length/1MB,1)+' MB, '+$entries+' entries, v'+$version+')')
} finally {
  if(Test-Path -LiteralPath $staging){Remove-Item -LiteralPath $staging -Recurse -Force}
}
