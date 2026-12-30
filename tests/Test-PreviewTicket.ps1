# Verifies the preview launch ticket is short-lived, single-use and never places the session key in a URL.
# Requires a running helper. Never prints the ticket, the session key or the preview URL.
[CmdletBinding()]
param([int]$TicketSeconds=60)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Net.Http
$root=Split-Path -Parent $PSScriptRoot
$dir=Join-Path $env:LOCALAPPDATA 'SpotifyWallpaperBridge'
$keyFile=Join-Path $dir 'session.key'
$ticketFile=Join-Path $dir 'preview-ticket.txt'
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
function New-Ticket([int]$ttlSeconds) {
  $bytes=New-Object byte[] 32
  $rng=[Security.Cryptography.RandomNumberGenerator]::Create()
  try{$rng.GetBytes($bytes)}finally{$rng.Dispose()}
  $ticket=([BitConverter]::ToString($bytes) -replace '-','')
  $expiry=[DateTimeOffset]::UtcNow.AddSeconds($ttlSeconds).ToUnixTimeSeconds()
  [IO.File]::WriteAllText($ticketFile,("$expiry|$ticket"))
  return $ticket
}
function Get-Preview([string]$nonce) {
  $client=[Net.Http.HttpClient]::new()
  $client.Timeout=[TimeSpan]::FromSeconds(10)
  $uri=if($nonce){$base+'/preview?nonce='+$nonce}else{$base+'/preview'}
  $message=[Net.Http.HttpRequestMessage]::new([Net.Http.HttpMethod]::Get,$uri)
  try {
    $result=$client.SendAsync($message).GetAwaiter().GetResult()
    $body=$result.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    $mediaType=$null
    if($result.Content.Headers.ContentType){$mediaType=$result.Content.Headers.ContentType.MediaType}
    $cacheControl=''
    if($result.Headers.CacheControl){$cacheControl=$result.Headers.CacheControl.ToString()}
    return @{status=[int]$result.StatusCode; contentType=$mediaType; cache=$cacheControl; body=$body}
  } finally {$message.Dispose();$client.Dispose()}
}
try {
  $ticket=New-Ticket $TicketSeconds
  Record 'ticket format' ($ticket -match '^[A-Fa-f0-9]{64}$')
  $first=Get-Preview $ticket
  Record 'valid ticket opens preview' ($first.status -eq 200 -and $first.contentType -eq 'text/html') ('HTTP=' + $first.status)
  Record 'preview is not cached' ($first.cache -match 'no-store') ('cache=' + $first.cache)
  Record 'preview body omits the nonce' (-not $first.body.Contains($ticket))
  $keyInUrl=[regex]::IsMatch($first.body,'(src|href)\s*=\s*["''][^"'']*'+[regex]::Escape($key))
  Record 'session key absent from src/href URLs' (-not $keyInUrl)
  Record 'session key only used as an in-page variable' ($first.body -match 'const key=')
  $second=Get-Preview $ticket
  Record 'ticket is single-use' ($second.status -eq 403) ('HTTP=' + $second.status)
  $missing=Get-Preview ''
  Record 'missing nonce rejected' ($missing.status -eq 403) ('HTTP=' + $missing.status)
  $malformed=Get-Preview 'not-a-valid-nonce'
  Record 'malformed nonce rejected' ($malformed.status -eq 403) ('HTTP=' + $malformed.status)
  $expiredTicket=New-Ticket -5
  $expired=Get-Preview $expiredTicket
  Record 'expired ticket rejected' ($expired.status -eq 403) ('HTTP=' + $expired.status)
  Record 'expired ticket removed' (-not (Test-Path -LiteralPath $ticketFile))
  $fresh=New-Ticket $TicketSeconds
  $third=Get-Preview $fresh
  Record 'fresh ticket can be issued' ($third.status -eq 200) ('HTTP=' + $third.status)
}catch{
  $line=$_.InvocationInfo.ScriptLineNumber
  Record 'preview ticket test execution' $false ($_.Exception.GetType().Name + ' line=' + $line)
}
$out=@('Spotify Wallpaper Bridge preview ticket test (sanitized)',('UTC: '+[DateTime]::UtcNow.ToString('o')))+@($checks.ToArray())
$file=Join-Path $root 'preview-test-results.txt'
[IO.File]::WriteAllLines($file,[string[]]$out)
$out|ForEach-Object{Write-Host $_}
Write-Host ('Sanitized results: '+(Split-Path $file -Leaf))
if($failed){exit 1}
exit 0
