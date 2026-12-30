# One-click, non-Spotify source verification. No extension installation or wallpaper change.
[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
# The report is named for the helper's own Version constant, so evidence can never carry a stale
# release name (v0.2.1 shipped a hard-coded file name that survived later source revisions).
$version='unknown'
$versionMatch=Select-String -LiteralPath (Join-Path $root 'src\BridgeHelper\Program.cs') -Pattern 'const string Version = "([^"]+)"' | Select-Object -First 1
if($versionMatch){$version=$versionMatch.Matches[0].Groups[1].Value}
$out=Join-Path $root ('VALIDATION-RESULTS-v'+$version+'.txt')
$results=[Collections.Generic.List[string]]::new()
$results.Add('Spotify Wallpaper Bridge v'+$version+' - Windows source validation (sanitized)')
$results.Add(('DateUTC: '+[DateTimeOffset]::UtcNow.ToString('o')))
$results.Add(('Bridge version constant: '+$version))
$results.Add('Scope: build, helper self-test, JS regression and read-only Spicetify config check')
$results.Add('Not tested: actual Spotify playback, helper media delivery, C1 detection, installation or rollback')
$failed=$false
function RunCheck([string]$title,[string]$command,[string[]]$arguments) {
  if(-not(Get-Command $command -ErrorAction SilentlyContinue)) {
    $script:results.Add('FAIL '+$title+': tool unavailable')
    $script:failed=$true
    return
  }
  $prior=$ErrorActionPreference
  try {
    $ErrorActionPreference='Continue'
    $data=& $command @arguments 2>&1 | Out-String
    $code=$LASTEXITCODE
    if($code -ne 0) {
      $script:results.Add('FAIL '+$title+': exit code '+$code)
      $script:failed=$true
      Write-Host ('FAIL '+$title+'. Details visible locally, not saved in shareable summary.')
      Write-Host $data
    } else { $script:results.Add('PASS '+$title) }
  } catch {
    $script:results.Add('FAIL '+$title+': '+$_.Exception.GetType().Name)
    $script:failed=$true
  } finally {
    $ErrorActionPreference=$prior
  }
}
Push-Location $root
try {
  RunCheck 'Release build' 'dotnet' @('build','.\src\BridgeHelper\BridgeHelper.csproj','-c','Release','--nologo')
  if(-not $failed) {
    RunCheck 'Helper self-test' 'dotnet' @('run','--no-build','-c','Release','--project','.\src\BridgeHelper\BridgeHelper.csproj','--','--self-test')
  } else { $results.Add('SKIP helper self-test: build did not pass') }
  RunCheck 'Extension regression' 'node' @('.\tests\test-desktop-extension.cjs')
  # -DryRun performs read-only analysis of the existing Spicetify config; no CLI apply.
  RunCheck 'Installer config dry-run' 'powershell.exe' @('-NoProfile','-File','.\tools\Setup-Desktop.ps1','-DryRun')
} finally { Pop-Location }
$results.Add(('Overall: '+$(if($failed){'FAIL'}else{'PASS'})))
[IO.File]::WriteAllLines($out,$results,[Text.UTF8Encoding]::new($false))
$results|ForEach-Object{Write-Host $_}
Write-Host ('Sanitized report: '+(Split-Path $out -Leaf))
if($failed){exit 1}
exit 0
