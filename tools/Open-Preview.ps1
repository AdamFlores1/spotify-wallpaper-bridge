# One-time, short-lived launch ticket. Persistent bearer key is never placed in a browser URL.
$ErrorActionPreference='Stop'
$dir=Join-Path $env:LOCALAPPDATA 'SpotifyWallpaperBridge'
if(-not(Test-Path (Join-Path $dir 'session.key'))){throw 'Helper has not been launched. Run START-HERE.cmd first.'}
$bytes=New-Object byte[] 32
$rng=[Security.Cryptography.RandomNumberGenerator]::Create()
try{$rng.GetBytes($bytes)}finally{$rng.Dispose()}
$ticket=([BitConverter]::ToString($bytes) -replace '-','')
$expiry=[DateTimeOffset]::UtcNow.AddSeconds(60).ToUnixTimeSeconds()
[IO.File]::WriteAllText((Join-Path $dir 'preview-ticket.txt'),("$expiry|$ticket"))
Start-Process ('http://127.0.0.1:47691/preview?nonce='+$ticket)
