# Automated local helper checks. Does not modify Spotify or print bearer credentials.
[CmdletBinding()]
param([int]$ReadyTimeoutSeconds=90)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Net.Http
$root=Split-Path -Parent $PSScriptRoot
$dir=Join-Path $env:LOCALAPPDATA 'SpotifyWallpaperBridge'
$keyFile=Join-Path $dir 'session.key'
if(-not(Test-Path -LiteralPath $keyFile)){throw 'Helper key missing; start the helper first.'}
$key=([IO.File]::ReadAllText($keyFile)).Trim()
if($key -notmatch '^[A-Fa-f0-9]{64}$'){throw 'Invalid local key format.'}
$base='http://127.0.0.1:47691'
$checks=New-Object 'System.Collections.Generic.List[string]'
$failed=$false
function Record([string]$label,[bool]$ok,[string]$reason='') {
  $status=if($ok){'PASS'}else{'FAIL'}
  $script:checks.Add("$status $label $reason".Trim())
  if(-not $ok){$script:failed=$true}
}
function Request([string]$path,[string]$hostHeader='',[string]$origin='',[string]$range='',[string]$method='GET') {
  $client=[Net.Http.HttpClient]::new()
  $client.Timeout=[TimeSpan]::FromSeconds(10)
  $message=[Net.Http.HttpRequestMessage]::new([Net.Http.HttpMethod]::new($method),($base+$path))
  if($hostHeader){$message.Headers.Host=$hostHeader}
  if($origin){$message.Headers.TryAddWithoutValidation('Origin',$origin) | Out-Null}
  if($range){$message.Headers.TryAddWithoutValidation('Range',$range) | Out-Null}
  try {
    $result=$client.SendAsync($message).GetAwaiter().GetResult()
    $body=$result.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
    $mediaType=$null
    if($result.Content.Headers.ContentType){$mediaType=$result.Content.Headers.ContentType.MediaType}
    $acao=''
    $values=$null
    if($result.Headers.TryGetValues('Access-Control-Allow-Origin',[ref]$values)){$acao=($values -join ',')}
    return @{status=[int]$result.StatusCode; contentType=$mediaType; bytes=$body.Length; acao=$acao}
  } finally {$message.Dispose();$client.Dispose()}
}
try {
  $h=Request '/health'
  Record 'localhost health' ($h.status -eq 200)
  $noKey=Request '/v1/state'
  Record 'missing bearer rejected' ($noKey.status -eq 403)
  $state=$null
  $deadline=[DateTimeOffset]::UtcNow.AddSeconds($ReadyTimeoutSeconds)
  do {
    $state=Invoke-RestMethod -Uri ($base+'/v1/state?key='+$key) -TimeoutSec 10
    if($state.status -eq 'Live ready'){break}
    if($state.status -eq 'Unsupported wallpaper'){break}
    Start-Sleep -Seconds 2
  } while([DateTimeOffset]::UtcNow -lt $deadline)
  Record 'authenticated state' ($null -ne $state -and -not [string]::IsNullOrEmpty($state.status))
  $wrong=Request '/v1/state?key=incorrect'
  Record 'invalid bearer rejected' ($wrong.status -eq 403)
  $hostTest=Request '/health' 'localhost:47691'
  Record 'rebinding host rejected' ($hostTest.status -eq 403)
  $stateHost=Request ('/v1/state?key='+$key) 'localhost:47691'
  Record 'authenticated route rebinding rejected' ($stateHost.status -eq 403)
  $originTest=Request '/health' '' 'https://evil.example'
  Record 'unapproved Origin rejected' ($originTest.status -eq 403)
  $stateOrigin=Request ('/v1/state?key='+$key) '' 'https://evil.example'
  Record 'authenticated route bad Origin rejected' ($stateOrigin.status -eq 403)
  $preflight=Request '/v1/state' '' 'https://open.spotify.com' '' 'OPTIONS'
  Record 'approved Origin preflight' ($preflight.status -eq 204 -and $preflight.acao -eq 'https://open.spotify.com')
  $stateReflect=Request ('/v1/state?key='+$key) '' 'https://open.spotify.com'
  Record 'approved Origin allowed' ($stateReflect.status -eq 200 -and $stateReflect.acao -eq 'https://open.spotify.com')
  $desktopPreflight=Request '/v1/state' '' 'https://xpui.app.spotify.com' '' 'OPTIONS'
  Record 'Spotify Desktop Origin preflight' ($desktopPreflight.status -eq 204 -and $desktopPreflight.acao -eq 'https://xpui.app.spotify.com')
  $desktopOrigin=Request ('/v1/state?key='+$key) '' 'https://xpui.app.spotify.com'
  Record 'Spotify Desktop Origin accepted' ($desktopOrigin.status -eq 200 -and $desktopOrigin.acao -eq 'https://xpui.app.spotify.com')
  $detail='status='+$state.status
  if($state.detection){$detail=$detail+' detection='+$state.detection}
  $ready=$state.status -eq 'Live ready' -and -not [string]::IsNullOrEmpty($state.mediaUrl)
  Record 'video preparation ready' $ready $detail
  if($ready){
    # URI carries a private token; the URI is used locally only and never logged.
    $target=([Uri]$state.mediaUrl).PathAndQuery
    $noMediaKey=Request '/v1/media'
    Record 'media missing bearer rejected' ($noMediaKey.status -eq 403)
    $video=Request $target '' '' 'bytes=0-31'
    Record 'media Range 206' ($video.status -eq 206) ('HTTP=' + $video.status)
    Record 'media type WebM' ($video.contentType -eq 'video/webm')
    Record 'non-empty media body' ($video.bytes -eq 32) ('bytes=' + $video.bytes)
    $mediaUri=[Uri]$state.mediaUrl
    $opaque=$mediaUri.AbsolutePath -eq '/v1/media' -and $mediaUri.Query -match '^\?key=[A-Fa-f0-9]{64}$' -and
      $mediaUri.Query -notmatch '(?i)(path|file)='
    Record 'media URL exposes no filesystem path' $opaque
    if($state.stillUrl){
      $still=Request ([Uri]$state.stillUrl).PathAndQuery
      Record 'still image ready' ($still.status -eq 200 -and $still.contentType -eq 'image/jpeg' -and $still.bytes -gt 0) ('HTTP=' + $still.status)
    } else {
      Record 'still image ready' $false 'still URL missing'
    }
  } else {
    Record 'media Range 206' $false 'media not ready'
    Record 'media type WebM' $false 'media not ready'
    Record 'non-empty media body' $false 'media not ready'
    Record 'media URL exposes no filesystem path' $false 'media not ready'
    Record 'still image ready' $false 'media not ready'
  }
}catch{
  Record 'smoke test execution' $false ($_.Exception.GetType().Name)
}
$out=@('Spotify Wallpaper Bridge automated smoke test (sanitized)',('UTC: '+[DateTime]::UtcNow.ToString('o')))+@($checks.ToArray())
$file=Join-Path $root 'smoke-results.txt'
[IO.File]::WriteAllLines($file,[string[]]$out)
$out|ForEach-Object{Write-Host $_}
Write-Host ('Sanitized results: '+(Split-Path $file -Leaf))
if($failed){Write-Host 'Smoke test has failures. Use EXPORT-REPORT.cmd for a sanitized report.';exit 1}
exit 0
