# Antivirus notes: detections, standing policy, and what is (not) proven

**Status (2026-11-15, honest summary):** the detections recorded below were vendor
behavioral-heuristic verdicts on this project's own installer/test files — suspected
false positives by every source observation made here, but **formally unresolved**: no
vendor has confirmed a verdict either way, and the package and screenshots were
submitted to Bitdefender Labs for a false-positive determination. Later real installs
of the shipped extension ran without a new alert; that is evidence of *no current
detection*, **not** proof that any file is safe or benign. The standing policy in this
document applies regardless.

## Incident: Bitdefender detections during isolated R1 installer regression

Date: 2026-11-01. The owner provided screenshots of five Bitdefender `Atc4.Detection` quarantines. The affected filenames and a temporary fake Spicetify `APPDATA` path are consistent with the previous isolated test harness, which deliberately invoked PowerShell with `-ExecutionPolicy Bypass`, shadowed `spicetify` with a test-only `.cmd` stub, generated a temporary JavaScript extension with a dummy key, and cleaned temporary directories. These source observations suggest a plausible behavioral-heuristic trigger **but do not prove a false positive or rule out other causes**.

Security recommendations: do not restore quarantined files, whitelist the project, disable Bitdefender, or run the installer while a detection is unresolved. A full scan is reasonable if other unrelated detections appear or compromise is suspected. No automatic install/rollback smoke test has been completed.

This archive removes the prior isolated installer test harness and stubs, and substitutes `CHECK-INSTALLER-PARSER.cmd` (read-only Node check). The checker reads only bundled `tools/Setup-Desktop.ps1`, verifies horizontal-whitespace regex patterns, and runs sample LF/CRLF fixture matches in JavaScript. It does not run the installer, PowerShell, Spicetify, or modify real configuration, but cannot validate PowerShell runtime compatibility or the rollback path.

No change is made to `tools/Setup-Desktop.ps1`, the extension template, C# helper, or v2.6.1 architecture. Future attempts at actual Spotify installation should resume only after the alert is understood, without disabling protection.

## Subsequent owner evidence (November 1, 2026)

The owner subsequently installed the existing Desktop extension and supplied genuine
Spotify Desktop screenshots showing Bridge mode controls, a `Video: Playing` status
and a responsive Color button. The historical instruction above to defer **initial**
installation describes the earlier test-harness quarantine, not the current project
state. This does not resolve Bitdefender's original verdict or prove that any file
is safe. If a new alert occurs, stop and leave the detected file quarantined. The
layering update adds no new installer harnesses or helper executable changes.

## ConPTY note (v0.2.4)

`DETECT-WALLPAPER.cmd` runs an unsigned .NET helper that creates a Windows pseudoconsole and starts `cmd.exe` and the Wallpaper Engine client. That API combination (`CreatePseudoConsole`, `CreateProcess`, `TerminateProcess`) is also used by shell-style tools, so a behavioral antivirus heuristic may flag it. By source inspection it launches only `cmd.exe` and the discovered Wallpaper Engine client with fixed arguments, refuses paths containing cmd metacharacters, and makes no network connection. That is a source observation, not proof of safety or of a false positive. If a new alert appears: stop, leave the file quarantined, and do not add exclusions or disable protection.

## ConPTY note (v0.2.5)

Steady-state probing is now every 6 s instead of every 2 s (about ten launches a minute at most, down from about thirty), and a timed-out query ends only the process tree it created (`cmd.exe` and the client it started), never Wallpaper Engine. The helper is still unsigned and the API combination is unchanged, so an antivirus alert is still possible. If one occurs, stop, leave the detected file quarantined and report only the alert text.

## Scene preview note (v0.2.6)

For Scene/Web items the helper now also decodes the item's `preview.gif` with the same FFmpeg invocation (`-protocol_whitelist file`) used for videos. Workshop items are third-party content, so this is the same class of exposure as decoding a workshop video; no new executable or Windows API is involved.

## v0.2.7 note

Scene previews are now decoded with the demuxer pinned to GIF (`-f gif`), so a file named `preview.gif` that is really another container is refused. The helper sets `NoDefaultCurrentDirectoryInExePath` so a bare `ffmpeg` cannot resolve to the package folder. No new executable or Windows API is involved; the unsigned-helper and ConPTY notes above are unchanged.


## Launcher simplification (2026-12-29)

The previous one-click launcher used `wscript.exe` to run a VBS file, which started a
hidden PowerShell watcher with `-ExecutionPolicy Bypass`. The watcher spawned another
hidden PowerShell process, monitored Spotify, restarted the helper, and forcibly stopped
windowless Spotify processes after a grace period. That design has been removed.

The current `SPOTIFY-BRIDGE.cmd` first calls `tools/Prepare-PowerShell.cmd`, then starts
`tools/Start-Bridge.ps1 -WithSpotify` in a visible console, without `-ExecutionPolicy Bypass`.
The preparation step removes Mark-of-the-Web only from this project's `.ps1` files in
`tools` and `tests`; it does not change any execution-policy scope. It explicitly refuses
`AllSigned` and `Restricted`. `tools/Ensure-Spotify.ps1`
starts Spotify if it is not running, or asks an existing windowed instance to activate
through Spotify's normal single-instance launch behavior. If Spotify has processes but no
window, it reports the condition and does not terminate any Spotify process. The Bridge
runs in the foreground until Ctrl+C or an explicit manual stop. It no longer restarts
itself in the background or automatically stops when Spotify closes.

All top-level CMD wrappers now run the common policy preparation step before invoking a
PowerShell script. If the downloaded scripts carry Mark-of-the-Web under `RemoteSigned`,
that step removes the marker from project-owned scripts only. It never uses an execution-policy
bypass or changes policy settings. A stricter `AllSigned` or `Restricted` policy remains in
force and must be addressed through the administrator-approved signing or policy process.
Do not use an execution-policy bypass or disable antivirus.

These changes remove several behaviors that can resemble stealthy persistence or process
interference. The owner has chosen not to contact Bitdefender about the 2026-12-29
incident; this change is a local code mitigation, not a vendor-confirmed resolution. It does
**not** certify the project as safe, guarantee that Bitdefender will not detect it, or replace
a full security review. The C# helper still runs a localhost
HTTP server and launches its required media tools; its unsigned prebuilt executable and
ConPTY-based Wallpaper Engine detection may still attract heuristic attention. If a new
alert appears, leave the detected item quarantined and do not restore it or create an
exclusion based only on this source review.
