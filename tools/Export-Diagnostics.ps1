# Safe diagnostic export; excludes tokens, wallpaper paths, screenshots and account data.
[CmdletBinding()]
param(
  # Overrides for the regression test and support cases; defaults keep the live paths.
  [string]$LogPath,
  [string]$OutPath
)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$dir=Join-Path $env:LOCALAPPDATA 'SpotifyWallpaperBridge'
if(-not $LogPath){$LogPath=Join-Path $dir 'bridge.log'}
if(-not $OutPath){$OutPath=Join-Path $root 'bridge-diagnostics.txt'}
function ToolVer([string]$name,[string[]]$params) {
  if(-not (Get-Command $name -ErrorAction SilentlyContinue)){return 'not installed'}
  try {return ((& $name @params 2>&1 | Select-Object -First 1) -join '')}catch{return 'error'}
}
$lines=[Collections.Generic.List[string]]::new()
$lines.Add('Spotify Wallpaper Bridge diagnostics - NO TOKENS OR WALLPAPER PATHS')
$lines.Add(('DateUtc: '+[DateTime]::UtcNow.ToString('o')))
$lines.Add(('Windows: '+[Environment]::OSVersion.VersionString))
$lines.Add(('Dotnet: '+(ToolVer 'dotnet' @('--version'))))
$lines.Add(('Spicetify: '+(ToolVer 'spicetify' @('--version'))))
$lines.Add(('FFmpeg: '+(ToolVer 'ffmpeg' @('-version'))))
$lines.Add(('WallpaperEngineProcess: '+([bool](Get-Process wallpaper64,wallpaper32 -ErrorAction SilentlyContinue | Select-Object -First 1))))
$lines.Add(('HelperLogExists: '+(Test-Path $LogPath)))
if(Test-Path $LogPath){
  $lines.Add('Recent helper events (whitelisted types only):')
  # The canvas_* family is path-free (byte counts and reason tokens only); it is whitelisted
  # so Art-mode canvas relay failures are visible in the exported report.
  #
  # Per-kind detail validation (2026-11-15 review round): the export structurally blocks
  # URL/path-shaped details for every whitelisted kind instead of only trusting the
  # helper's wording. Every whitelisted kind carries exactly one detail shape:
  #   strict    ^[\w= .\-]*$   — words, digits, '=', spaces, dots, dashes; NO colon or
  #                              slash, so no URL or filesystem path can pass for any
  #                              kind. Empty details are kept (the canvas failure family
  #                              logs detail-less lines with a trailing space).
  #   authority ^[\w= .:/\-]*$ — host_rejected/origin_rejected additionally allow ':' and
  #                              '/' because their authority evidence (e.g.
  #                              authority=https://evil.example:443) is deliberately
  #                              logged reject metadata, not user data.
  # An unlisted kind, or a detail that does not match its kind's shape, drops the whole
  # line — a URL/path leak attempt can never be partially exported. Honest limit (packet
  # review, 2026-11-15): this is a structural backstop for URL/path shapes, not a proof of
  # the never-log rule — a bare filename or free text with spaces and dots can still pass
  # for a kind whose real details are word-shaped. The rule ultimately rests on the
  # helper logging discipline; this filter catches the URL/path class mechanically.
  foreach($line in (Get-Content $LogPath -Tail 60)){
    if($line -match '^(\S+) (helper_started|detection_unavailable|wallpaper_changed|media_ready|preparation_error|preparation_cancelled|poll_error|host_rejected|origin_rejected|detection_loop_stopped|cache_pruned|canvas_ready|canvas_fetch_failed|canvas_source_unusable|canvas_source_rejected|canvas_transcode_failed|canvas_verify_failed|canvas_error|config_watch|config_wake) (.*)$'){
      $stamp=$Matches[1]; $kind=$Matches[2]
      $tail=$Matches[3] -replace 'sourceId=[A-Fa-f0-9]+','sourceId=REDACTED'
      if($kind -in @('host_rejected','origin_rejected')){$detailOk=($tail -match '^[\w= .:/\-]*$')}
      else{$detailOk=($tail -match '^[\w= .\-]*$')}
      if($detailOk){$lines.Add("$stamp $kind $tail")}
    }
  }
}
[IO.File]::WriteAllLines($OutPath,$lines)
Write-Host "Created $OutPath";Write-Host 'Please review this text before sharing it.'
