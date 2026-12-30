[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
# Regression checks for the export filter (2026-11-15 review round): the export must
# structurally refuse URL/path-shaped details for every event kind (the never-log rule
# must not depend on the helper's wording for the URL/path class), keep the real
# multi-token lines (which a short token-only regex would silently drop), keep the
# authority evidence on the two *_rejected kinds, and keep empty-detail canvas events
# (the old '+' quantifier dropped them). Honest limit: bare filenames or word-shaped
# free text can still pass for word-shaped kinds — this filter is a backstop for the
# URL/path class, not a proof of the whole rule.
# Runs entirely on fixture files in %TEMP%; the live log is never read.
$failures=@()
function Check([string]$Name,[bool]$Ok){ if(-not $Ok){$script:failures+=$Name} }
$fakeLog=Join-Path $env:TEMP ('swb-export-test-'+[guid]::NewGuid().ToString('N')+'.log')
$fakeOut=Join-Path $env:TEMP ('swb-export-test-'+[guid]::NewGuid().ToString('N')+'.txt')
try{
  # Fixture lines shaped exactly like the observed live helper log (ids already fake).
  $fixture=@(
    '2026-11-15T00:00:00.0000000+00:00 helper_started monitor=0 override=no',
    '2026-11-15T00:00:01.0000000+00:00 media_ready sourceId=DEADBEEF rendition=proxy',
    '2026-11-15T00:00:02.0000000+00:00 detection_unavailable count=1',
    '2026-11-15T00:00:03.0000000+00:00 host_rejected authority=http://localhost:47691',
    '2026-11-15T00:00:04.0000000+00:00 origin_rejected authority=https://evil.example:443',
    '2026-11-15T00:00:05.0000000+00:00 canvas_error ',
    '2026-11-15T00:00:06.0000000+00:00 canvas_ready bytes=1234',
    '2026-11-15T00:00:12.0000000+00:00 config_watch armed',
    '2026-11-15T00:00:13.0000000+00:00 config_watch unavailable reason=IOException',
    '2026-11-15T00:00:14.0000000+00:00 config_wake ',
    # Leak attempts: the filter must drop the whole line, stamp included.
    '2026-11-15T00:00:07.0000000+00:00 media_ready sourceId=DEADBEEF url=https://canvaz.scdn.co/abc',
    '2026-11-15T00:00:08.0000000+00:00 helper_started path=C:\Users\x\AppData\Roaming\wallpapers\1.jpg',
    '2026-11-15T00:00:09.0000000+00:00 wallpaper_changed sourceId=DEADBEEF wallpaper=C:\walls\1.jpg',
    '2026-11-15T00:00:10.0000000+00:00 unlisted_kind detail=whatever',
    '2026-11-15T00:00:11.0000000+00:00 canvas_transcode_failed reason=codec detail with:colon/slash'
  )
  [IO.File]::WriteAllLines($fakeLog,$fixture)
  & (Join-Path $PSScriptRoot '..\tools\Export-Diagnostics.ps1') -LogPath $fakeLog -OutPath $fakeOut | Out-Null
  Check 'output exists' (Test-Path $fakeOut)
  $out=[IO.File]::ReadAllText($fakeOut)
  Check 'header present' ($out -match 'NO TOKENS OR WALLPAPER PATHS')
  # Real shapes kept (these are the lines a token-only regex would drop).
  Check 'multi-token helper_started kept' ($out.Contains('helper_started monitor=0 override=no'))
  Check 'multi-token media_ready kept' ($out.Contains('rendition=proxy'))
  Check 'detection_unavailable kept' ($out.Contains('detection_unavailable count=1'))
  Check 'canvas_ready kept' ($out.Contains('canvas_ready bytes=1234'))
  Check 'config_watch armed kept' ($out.Contains('config_watch armed'))
  Check 'config_watch unavailable kept' ($out.Contains('config_watch unavailable reason=IOException'))
  Check 'empty-detail config_wake kept' ((Get-Content $fakeOut) -contains '2026-11-15T00:00:14.0000000+00:00 config_wake ')
  # Empty-detail canvas event kept: the old '+' quantifier dropped exactly this shape.
  Check 'empty-detail canvas event kept' ((Get-Content $fakeOut) -contains '2026-11-15T00:00:05.0000000+00:00 canvas_error ')
  # Authority evidence kept on the two kinds that deliberately log it.
  Check 'authority evidence kept on host_rejected' ($out.Contains('host_rejected authority=http://localhost:47691'))
  Check 'authority evidence kept on origin_rejected' ($out.Contains('origin_rejected authority=https://evil.example:443'))
  # Leaks dropped: URL on a strict kind, path on a strict kind, path on wallpaper_changed,
  # colon/slash on a canvas kind, and an unlisted kind entirely.
  Check 'URL detail dropped' (-not $out.Contains('https://canvaz.scdn.co/abc'))
  Check 'URL-detail line dropped entirely' (-not $out.Contains('T00:00:07'))
  Check 'path detail dropped' (-not $out.Contains('wallpapers\1.jpg'))
  Check 'path-detail line dropped entirely' (-not $out.Contains('T00:00:08'))
  Check 'wallpaper path dropped and line dropped' (-not $out.Contains('T00:00:09'))
  Check 'colon/slash detail dropped outside authority kinds' (-not $out.Contains('with:colon'))
  Check 'colon/slash line dropped entirely' (-not $out.Contains('T00:00:11'))
  Check 'unlisted kind dropped' (-not $out.Contains('unlisted_kind'))
  # sourceId redaction still applies to every kept line.
  Check 'sourceId redacted' (-not $out.Contains('DEADBEEF'))
}finally{
  Remove-Item $fakeLog,$fakeOut -ErrorAction SilentlyContinue
}
if($failures.Count){ Write-Host ('FAIL: '+($failures -join '; ')); exit 1 }
Write-Host 'PASS: export diagnostics per-kind filter (leaks dropped structurally, real shapes kept)'
