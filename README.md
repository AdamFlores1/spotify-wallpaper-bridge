# Spotify Wallpaper Bridge

Makes Spotify Desktop on Windows follow your [Wallpaper Engine](https://store.steampowered.com/app/431960/Wallpaper_Engine/) wallpaper.

A small local helper finds the active wallpaper, prepares a copy that Spotify can play, and a [Spicetify](https://spicetify.app/) extension shows it behind the Spotify interface. The launcher runs visibly in the foreground and leaves Spotify process management to Spotify and the user.

> **Early prototype (v0.2.8).** It works, but expect rough edges, especially after Spotify updates.
> Unofficial project, not affiliated with or endorsed by Spotify or Wallpaper Engine.

## Modes

| Mode | What you see |
| --- | --- |
| Live | The wallpaper video behind Spotify |
| Color | A tint taken from the wallpaper |
| Still | A still frame of the wallpaper |
| Art | The current album cover, or the track's Canvas animation when it has one |
| Off | Normal Spotify |

There is also a **Next wallpaper** button.

Video wallpapers work best. Scene and Web wallpapers only get an approximation made from their `preview.gif`.

## Downloads

The versioned GitHub Release ZIP is the ready-to-run package: it includes `prebuilt/BridgeHelper.exe` and its SHA-256 sidecar, so the target PC does not need the .NET SDK. The **Code > Download ZIP** archive is source-only; use it for development and install the .NET 10 SDK when the helper must be built locally. Pushing a `v*` tag makes CI publish the package as a GitHub Release.

## Requirements

- Windows 10 or 11 (64-bit), developed on Windows 11
- Wallpaper Engine, running
- Spotify from [spotify.com](https://www.spotify.com/download/windows/). The Microsoft Store version does not work with Spicetify.
- Spicetify and FFmpeg (with ffprobe).
- .NET 10 SDK only for source builds when no prebuilt helper is available.

```powershell
winget install Spicetify.Spicetify
winget install Gyan.FFmpeg
```

Only for a source-only checkout or development, also install the .NET 10 SDK:

```powershell
winget install Microsoft.DotNet.SDK.10
```

Open a new terminal afterwards, start Spotify and sign in once, then run:

```powershell
spicetify backup apply
```

## Install

1. Download the latest GitHub Release ZIP (recommended) or the source ZIP, then extract it into its own folder. Do not run anything as Administrator.
2. Start Wallpaper Engine.
3. Double-click **`START-HERE.cmd`**. A release package starts the bundled self-contained helper. A source-only ZIP builds the helper on first run and requires the .NET 10 SDK. Leave the window open.
4. Optional: double-click **`OPEN-PREVIEW.cmd`** to check in your browser that your wallpaper is detected and plays.
5. Double-click **`INSTALL-SPOTIFY.cmd`** and confirm. It adds this one extension, keeps your other extensions, and runs `spicetify apply`.
6. Open Spotify. The controls are near the bottom right. After the setup checks, stop the `START-HERE` test session with Ctrl+C before using `SPOTIFY-BRIDGE.cmd` for normal daily startup.

## Daily use

Use **`SPOTIFY-BRIDGE.cmd`** for one-click startup. It starts Spotify (or asks an already-running Spotify client to show its window), then starts the Bridge in the same visible console. Keep that console open while using the Bridge.

The Bridge no longer runs a hidden background watcher and does not automatically close when Spotify exits. Press **Ctrl+C** in the Bridge console to stop it, or run `STOP-BRIDGE.cmd` from another window. The manual stop verifies the listener process belongs to this project before terminating it; if it cannot verify ownership, it refuses and asks you to use Ctrl+C. If Spotify is running without a visible window, the launcher leaves it untouched and explains the manual recovery step; it never terminates Spotify processes.

`START-HERE.cmd` starts only the Bridge. Keep the folder where it is: the launchers run from it.

## Troubleshooting

| Problem | Try |
| --- | --- |
| "Helper unavailable" in Spotify | Start the helper with `SPOTIFY-BRIDGE.cmd` or `START-HERE.cmd`. |
| Wallpaper not detected | Make sure Wallpaper Engine is running, then run `DIAGNOSE.cmd`. |
| Wrong monitor | Run `powershell -NoProfile -File tools/Start-Bridge.ps1 -Monitor 1` from the project folder. Monitors count from 0. |
| Spotify updated and the controls vanished | `spicetify update`, then `spicetify backup apply`, then run `INSTALL-SPOTIFY.cmd` again. |
| Antivirus alert | The helper is unsigned. Read [docs/ANTIVIRUS-NOTES.md](docs/ANTIVIRUS-NOTES.md) before deciding anything. |

For a bug report, run `EXPORT-REPORT.cmd` and attach `bridge-diagnostics.txt` after reading it. **Never share `session.key` or any preview/media URL.**

## Privacy and security

- The helper listens only on `127.0.0.1:47691`, checks the `Host` and `Origin` headers, and requires a random key created on your PC.
- The key is stored in `%LOCALAPPDATA%\SpotifyWallpaperBridge` and copied into the installed extension.
- No Spotify login, password or account token is requested. Your wallpapers are not uploaded anywhere.
- **Art mode uses the internet:** album covers come from Spotify's image servers. For Canvas, the extension looks up the track's Canvas through the Spotify client, and the helper downloads that clip from `canvaz.scdn.co` and converts it. The converted clip is kept in memory and temporary files are deleted. Turn it off with the Canvas button.

## Terms of service

Spicetify modifies the Spotify desktop client, and Canvas support relies on undocumented Spotify internals. This may go against Spotify's terms. Use it at your own risk; it can also break at any time.

## Uninstall

1. Run `UNINSTALL-SPOTIFY.cmd` (removes only this extension).
2. Run `STOP-BRIDGE.cmd`.
3. Delete `%LOCALAPPDATA%\SpotifyWallpaperBridge` (key, log and cached videos), then this folder.

## Development

The helper lives in `src/BridgeHelper`:

| File | Responsibility |
| --- | --- |
| `Program.cs` | Startup, version, port and process lifetime |
| `BridgeServer.cs` | Loopback HTTP endpoints, access checks and preview page |
| `Engine.cs` | Shared state, construction, logging and retry |
| `Engine.Detection.cs` | Wallpaper detection, classification and Next wallpaper |
| `Engine.Media.cs` | FFmpeg renditions, verification and media cache |
| `Engine.Canvas.cs` | Canvas validation, download and conversion for Art mode |
| `Engine.Tools.cs` | Finding and running FFmpeg and Wallpaper Engine tools |
| `Engine.SelfTest.cs` | `--diagnose` and `--self-test` |
| `DetectionGrace.cs` | Probe-failure grace period and lockout state |
| `WindowsPseudoConsole.cs` | Windows ConPTY support for Wallpaper Engine's CLI |

Keep helper `.cs` files directly in this folder. The launcher checks its top-level source files when deciding whether the cached build or prebuilt executable is stale.


```cmd
npm ci --ignore-scripts
npx playwright install chromium
node tests/test-desktop-extension.cjs
node tests/test-installer-parser.cjs
node tests/test-paint-order.cjs
powershell -NoProfile -File tests\Test-LauncherSafety.ps1
dotnet run -c Release --project src/BridgeHelper -- --self-test
```

`tools/Build-Prebuilt.ps1` builds a standalone `prebuilt/BridgeHelper.exe` and its SHA-256 sidecar. When present, `tools/Make-Package.ps1` verifies and includes both in the release ZIP.

After changing tracked files, run `tools/New-Manifest.ps1`, then `tools/Make-Package.ps1`. Build the prebuilt first for a ready-to-run ZIP.

## Commit email privacy

Before creating local commits, set Git to use your GitHub-provided noreply address:

```powershell
Before creating local commits, configure Git to use the GitHub-provided `noreply` address shown in your GitHub **Settings → Emails**. Copy the exact address shown for your account; do not use a personal email address.

```powershell
git config user.email "<your-GitHub-noreply-address>"
```
```

This protects future commits in this clone. Existing public commit metadata requires a separate history rewrite to change.

## License

[MIT](LICENSE)
