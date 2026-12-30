[CmdletBinding()]
param([switch]$DryRun)

$ErrorActionPreference = 'Stop'
$spotifyExe = Join-Path $env:APPDATA 'Spotify\Spotify.exe'

if ($DryRun) {
    Write-Host '[dry-run] would start Spotify or request the existing instance to show its window.'
    return
}

if (-not (Test-Path -LiteralPath $spotifyExe -PathType Leaf)) {
    Write-Warning 'Spotify.exe was not found in the default per-user installation location.'
    Write-Warning 'Install Spotify Desktop from spotify.com, or start Spotify manually. The Bridge will still start.'
    return
}

function Start-SpotifySafely {
    try {
        Start-Process -FilePath $spotifyExe
        Write-Host 'Spotify launch requested.'
    }
    catch {
        Write-Warning ('Spotify could not be launched ({0}). The Bridge will still start; launch Spotify manually if needed.' -f $_.Exception.GetType().Name)
    }
}

$processes = @(Get-Process -Name Spotify -ErrorAction SilentlyContinue)
$windowed = @($processes | Where-Object { $_.MainWindowHandle -ne 0 })

if ($processes.Count -eq 0) {
    Start-SpotifySafely
    return
}

if ($windowed.Count -gt 0) {
    # Spotify normally forwards a second launch request to the existing single instance
    # (its own single-instance launch handshake). This avoids injecting window-management
    # code or attempting to force foreground focus.
    Start-SpotifySafely
    Write-Host 'Spotify was already running. Requested activation through its normal launch behavior.'
    return
}

# Give an existing windowless process a short startup grace. It may still be initializing;
# if it remains windowless, leave it untouched and let the user decide what to do.
$deadline = (Get-Date).AddSeconds(8)
while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 500
    $windowed = @(Get-Process -Name Spotify -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 })
    if ($windowed.Count -gt 0) {
        Write-Host 'Spotify finished starting and now has a visible window.'
        return
    }
}

Write-Warning 'Spotify has running processes but no visible window after the startup grace period.'
Write-Warning 'No Spotify processes were stopped. If Spotify remains stuck, close it manually and try again.'
return
