# Explicit opt-in installer. Backs up Spicetify config before changing only our extension.
[CmdletBinding()]
param([switch]$Remove,[switch]$DryRun)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$name = 'spotify-wallpaper-bridge.js'
$config = Join-Path $env:APPDATA 'spicetify\config-xpui.ini'
$dest = Join-Path $env:APPDATA ('spicetify\Extensions\' + $name)
$backupDir = Join-Path $env:LOCALAPPDATA 'SpotifyWallpaperBridge\spicetify-backups'
if (-not (Get-Command spicetify -ErrorAction SilentlyContinue) -and -not $DryRun) { throw 'Spicetify is missing or not on PATH.' }
if (-not (Test-Path -LiteralPath $config)) { throw 'Spicetify config-xpui.ini not found; no changes made.' }
function Get-Extensions {
  $contents = [IO.File]::ReadAllText($config)
  $items = [regex]::Matches($contents, '(?mi)^[ \t]*extensions[ \t]*=[ \t]*([^\r\n]*)')
  if ($items.Count -ne 1) { throw 'Expected one Spicetify extensions setting; no changes made.' }
  @($items[0].Groups[1].Value.Split('|') | ForEach-Object { $_.Trim() } | Where-Object { $_ })
}
function Get-OtherSettings {
  $contents = [IO.File]::ReadAllText($config)
  $tracked = @('current_theme', 'color_scheme', 'custom_apps', 'inject_css', 'replace_colors')
  @($tracked | ForEach-Object {
    $key = $_
    $m = [regex]::Matches($contents, '(?mi)^[ \t]*' + [regex]::Escape($key) + '[ \t]*=[ \t]*([^\r\n]*)')
    if($m.Count -gt 1) { throw ('Duplicate Spicetify setting: '+$key) }
    if($m.Count -eq 1) { $key + '=' + $m[0].Groups[1].Value.Trim() } else { $key + '=<absent>' }
  })
}
$baselineOtherSettings = @(Get-OtherSettings)
$before = @(Get-Extensions)
$others = @($before | Where-Object { $_ -cne $name })
$existing = @($before | Where-Object { $_ -ceq $name }).Count -gt 0
$expected = if ($Remove) { @($others) } elseif ($existing) { @($before) } else { @($before) + @($name) }
if ($DryRun) {
  Write-Host ('DRY RUN: '+$(if($Remove){'remove'}else{'install'})+' '+$name)
  Write-Host ('Other enabled extensions will be retained: '+$others.Count)
  Write-Host 'No files, Spotify settings, or system configuration changed.'
  exit 0
}
if (-not $Remove) {
  $secretFile = Join-Path $env:LOCALAPPDATA 'SpotifyWallpaperBridge\session.key'
  if (-not (Test-Path -LiteralPath $secretFile)) { throw 'Start the helper once before installing; it creates a local session key.' }
  $key = ([IO.File]::ReadAllText($secretFile)).Trim()
  if ($key -notmatch '^[A-Fa-f0-9]{64}$') { throw 'Unexpected local session key format.' }
  $template = Join-Path $root 'desktop\spotify-wallpaper-bridge.js.template'
  $js = [IO.File]::ReadAllText($template).Replace('__SWB_TOKEN_JSON__', ('"' + $key + '"'))
}
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
$stamp = [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss-fffffff')
$configBackup = Join-Path $backupDir ('config-xpui-'+$stamp+'.ini')
Copy-Item -LiteralPath $config -Destination $configBackup -ErrorAction Stop
$oldFileExists = Test-Path -LiteralPath $dest
$jsBackup = Join-Path $backupDir ('spotify-wallpaper-bridge-'+$stamp+'.js')
if ($oldFileExists) { Copy-Item -LiteralPath $dest -Destination $jsBackup -ErrorAction Stop }
try {
  if ($Remove) {
    if ($existing) {
      & spicetify config extensions ($name + '-')
      if ($LASTEXITCODE -ne 0) { throw 'Spicetify extension removal failed.' }
    }
  } else {
    $folder = Split-Path -Parent $dest
    New-Item -ItemType Directory -Path $folder -Force | Out-Null
    [IO.File]::WriteAllText($dest, $js, [Text.UTF8Encoding]::new($false))
    if (-not $existing) {
      & spicetify config extensions $name
      if ($LASTEXITCODE -ne 0) { throw 'Spicetify extension registration failed.' }
    }
  }
  $afterConfig = @(Get-Extensions)
  if (($afterConfig -join '|') -cne ($expected -join '|')) {
    throw 'Extension list changed unexpectedly: unrelated entries must be preserved.'
  }
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $applyOutput = (& spicetify apply 2>&1) | Out-String } finally { $ErrorActionPreference = $prevEap }
  if ($LASTEXITCODE -ne 0) {
    if ($applyOutput -match 'mismatch') {
      throw ('Spotify updated itself since the last Spicetify backup, so Spicetify cannot apply until it makes a fresh backup. Run "spicetify update" if a newer Spicetify is offered, then "spicetify backup apply", launch Spotify once, and run this installer again. Rollback restored your previous Spicetify config and extension file.')
    }
    throw 'Spicetify apply failed.'
  }
  $afterApply = @(Get-Extensions)
  if (($afterApply -join '|') -cne ($expected -join '|')) {
    throw 'Spicetify apply unexpectedly altered the extension list.'
  }
  if ((@(Get-OtherSettings) -join '|') -cne ($baselineOtherSettings -join '|')) {
    throw 'Unrelated theme or custom-app settings changed unexpectedly.'
  }
  if ($Remove -and (Test-Path -LiteralPath $dest)) { Remove-Item -LiteralPath $dest -Force }
  Write-Host ('PASS: '+$(if($Remove){'Removed'}else{'Installed'})+' only Spotify Wallpaper Bridge; '+$others.Count+' other extensions retained.')
  Write-Host ('Pre-change config backup: '+$configBackup)
} catch {
  $originalFailure = $_.Exception.Message
  # Restore the configuration and previously installed extension only on failure;
  # leave the backup available for inspection even if the recovery apply fails.
  try {
    Copy-Item -LiteralPath $configBackup -Destination $config -Force
    if ($oldFileExists) { Copy-Item -LiteralPath $jsBackup -Destination $dest -Force }
    elseif (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Force }
    & spicetify apply | Out-Null
    if ($LASTEXITCODE -ne 0) { Write-Warning 'Rollback apply failed. Check the retained config backup before continuing.' }
  } catch { Write-Warning 'Automatic rollback failed. Restore from the retained config backup manually.' }
  throw ('Installation/removal failed and rollback was attempted: '+$originalFailure)
}
