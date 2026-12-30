[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$toolDir = Join-Path $root 'tools'
$failures = @()
function Check([string]$Name, [bool]$Ok) {
    if (-not $Ok) { $script:failures += $Name }
}

$parseFiles = @('Ensure-Spotify.ps1', 'Start-Bridge.ps1', 'Build-Prebuilt.ps1', 'Stop-Bridge.ps1')
foreach ($file in $parseFiles) {
    $path = Join-Path $toolDir $file
    $tokens = $null; $errors = $null
    [System.Management.Automation.Language.Parser]::ParseFile($path, [ref]$tokens, [ref]$errors) | Out-Null
    Check "$file parses" ($errors.Count -eq 0)
}

$launcher = Get-Content -Raw (Join-Path $root 'SPOTIFY-BRIDGE.cmd')
$spotify = Get-Content -Raw (Join-Path $toolDir 'Ensure-Spotify.ps1')
$starter = Get-Content -Raw (Join-Path $toolDir 'Start-Bridge.ps1')
$helper = Get-Content -Raw (Join-Path $root 'src\BridgeHelper\Program.cs')
$stopper = Get-Content -Raw (Join-Path $toolDir 'Stop-Bridge.ps1')
$builder = Get-Content -Raw (Join-Path $toolDir 'Build-Prebuilt.ps1')
$installWrapper = Get-Content -Raw (Join-Path $root 'INSTALL-SPOTIFY.cmd')
$uninstallWrapper = Get-Content -Raw (Join-Path $root 'UNINSTALL-SPOTIFY.cmd')
$policyBootstrap = Get-Content -Raw (Join-Path $toolDir 'Prepare-PowerShell.cmd')

Check 'one-click entry point invokes the visible foreground starter' (($launcher -match 'Start-Bridge\.ps1') -and ($launcher -match '-WithSpotify'))
Check 'one-click entry point does not hide a console or use a script host' ((-not ($launcher -match 'wscript|cscript|start\s+/min|WindowStyle')))
Check 'legacy VBS watcher is removed' (-not (Test-Path (Join-Path $toolDir 'bridge-watch.vbs')))
Check 'legacy PowerShell watcher is removed' (-not (Test-Path (Join-Path $toolDir 'Spotify-With-Bridge.ps1')))
Check 'Spotify launcher is delegated from the main starter' (($starter -match 'Ensure-Spotify\.ps1') -and ($starter -match '\$WithSpotify'))
Check 'Spotify launcher returns to the helper starter instead of exiting its host' ((-not ($spotify -match '(?m)^\s*exit\b')) -and ($spotify -match '(?m)^\s*return\b'))
Check 'Spotify is launched when it is not running' (($spotify -match 'Get-Process -Name Spotify') -and ($spotify -match 'Start-Process -FilePath \$spotifyExe'))
Check 'existing Spotify instance is asked to activate through its own launch handshake' ($spotify -match 'single-instance launch handshake')
Check 'Spotify launcher never terminates Spotify processes' ((-not ($spotify -match 'Stop-Process|\.Kill\s*\(')) -and ($spotify -match 'No Spotify processes were stopped'))
Check 'Spotify launch failure is reported without blocking Bridge startup' (($spotify -match 'catch') -and ($spotify -match 'The Bridge will still start'))
Check 'Spotify launcher does not use WScript COM or popup automation' ((-not ($spotify -match 'WScript\.Shell|New-Object\s+-ComObject|Popup\(')))
Check 'Spotify launcher does not use hidden process/window settings' ((-not ($spotify -match 'WindowStyle\s+Hidden|CreateNoWindow|wscript|ExecutionPolicy')))
Check 'helper remains a foreground process' (($starter -match '& \$prebuilt @runArgs') -and ($starter -match '& dotnet @allArgs'))
Check 'helper startup remains protected against a second instance' ($helper -match 'helper_instance_active')
Check 'helper logs unhandled exceptions and process exit' (($helper -match 'helper_crashing') -and ($helper -match 'helper_process_exit'))
Check 'manual stop verifies the exact project helper before terminating it' (($stopper -match 'Get-CimInstance') -and ($stopper -match 'BridgeHelper\.dll') -and ($stopper -match 'BridgeHelper\.exe') -and ($stopper -match 'CommandLine') -and ($stopper -match 'ExecutablePath') -and ($stopper -match 'manual_stopped_helper'))
Check 'prebuilt is used only while newer than all helper sources' (($starter -match '\$usePrebuilt') -and ($starter -match '\$prebuiltStale') -and ($starter -match 'LastWriteTimeUtc -gt \$exeTime'))
Check 'prebuilt build is self-contained and single-file' (($builder -match '--self-contained true') -and ($builder -match 'PublishSingleFile=true') -and ($builder -match 'IncludeNativeLibrariesForSelfExtract=true'))
Check 'prebuilt is verified with the helper self-test' ($builder -match '--self-test')
Check 'common PowerShell bootstrap unblocks only project-owned tools/tests scripts' (($policyBootstrap -match 'Unblock-File') -and ($policyBootstrap -match "'tools','tests'") -and ($policyBootstrap -match '-Filter.*\.ps1'))
Check 'common PowerShell bootstrap refuses AllSigned and Restricted' (($policyBootstrap -match 'AllSigned') -and ($policyBootstrap -match 'Restricted'))
Check 'common PowerShell bootstrap does not change policy or use bypass' ((-not ($policyBootstrap -match 'Set-ExecutionPolicy')) -and (-not ($policyBootstrap -match '(?i)-ExecutionPolicy\s+Bypass')))
Check 'install and uninstall wrappers call the common policy bootstrap before Setup-Desktop' (($installWrapper.IndexOf('Prepare-PowerShell.cmd') -ge 0) -and ($installWrapper.IndexOf('Prepare-PowerShell.cmd') -lt $installWrapper.IndexOf('Setup-Desktop.ps1')) -and ($uninstallWrapper.IndexOf('Prepare-PowerShell.cmd') -ge 0) -and ($uninstallWrapper.IndexOf('Prepare-PowerShell.cmd') -lt $uninstallWrapper.IndexOf('Setup-Desktop.ps1')))
Check 'uninstall wrapper passes Remove to Setup-Desktop' ($uninstallWrapper -match 'Setup-Desktop\.ps1" -Remove')


# No launcher wrapper or project workflow should request an execution-policy bypass.
$cmdFiles = @(Get-ChildItem -LiteralPath $root -Filter '*.cmd' -File)
$allCmdClean = $true
foreach ($file in $cmdFiles) {
    if ((Get-Content -Raw $file.FullName) -match '(?i)-ExecutionPolicy\s+Bypass') { $allCmdClean = $false }
}
Check 'all CMD wrappers respect the configured PowerShell execution policy' $allCmdClean
$wrappersReady = $true
foreach ($file in $cmdFiles) {
    $body = Get-Content -Raw $file.FullName
    if ($body -match '(?i)powershell\.exe[^\r\n]*-File' -and ($body.IndexOf('Prepare-PowerShell.cmd') -lt 0 -or $body.IndexOf('Prepare-PowerShell.cmd') -gt $body.IndexOf('powershell.exe'))) { $wrappersReady = $false }
}
Check 'every CMD entry point prepares project scripts before invoking PowerShell -File' $wrappersReady
$ci = Get-Content -Raw (Join-Path $root '.github\workflows\ci.yml')
$verify = Get-Content -Raw (Join-Path $toolDir 'Verify-Corrections.ps1')
Check 'CI does not request an execution-policy bypass' (-not ($ci -match '(?i)-ExecutionPolicy\s+Bypass'))
Check 'validation script does not request an execution-policy bypass' (-not ($verify -match '(?i)-ExecutionPolicy\s+Bypass'))

if ($failures.Count) {
    Write-Host ('FAIL: ' + ($failures -join '; '))
    exit 1
}
Write-Host 'PASS: visible launcher, Spotify non-termination, execution-policy and helper lifecycle checks'
