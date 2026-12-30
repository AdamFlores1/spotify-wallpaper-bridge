[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
# Regenerates MANIFEST.sha256 at the repo root: the single source of truth for what the
# package contains (tools/Make-Package.ps1 cuts the zip from it, verifying every hash).
# Exclusions: build output and caches (bin/obj/dist/prebuilt/node_modules/.git/.vs), the
# locally generated diagnostics export, Visual Studio user state, and this manifest
# itself. package.json AND package-lock.json ship (packet review 2026-11-15: the lock is
# what lets a receiver reproduce the exact pinned Playwright version the tests run on).
# Format: "<64 hex chars>  <relative path with forward slashes>" (sha256sum-compatible,
# lowercase, two spaces), sorted case-insensitively by path.
$root=Split-Path -Parent $PSScriptRoot
$excludeDirs=@('dist','node_modules','.git','.vs','bin','obj','prebuilt')
$excludeFiles=@('MANIFEST.sha256','bridge-diagnostics.txt','smoke-results.txt')
$relPaths=[Collections.Generic.List[string]]::new()
foreach($f in (Get-ChildItem -LiteralPath $root -Recurse -File)){
  # PS 5.1 has no [IO.Path]::GetRelativePath; $root has no trailing separator.
  $rel=$f.FullName.Substring($root.Length).TrimStart('\').Replace('\','/')
  $parts=$rel.Split('/')
  if($parts | Where-Object { $excludeDirs -contains $_ }){continue}
  if($excludeFiles -contains $f.Name){continue}
  if($f.Name -like '*.user'){continue}
  if($f.Name -like 'VALIDATION-RESULTS-*'){continue}
  $relPaths.Add($rel)
}
$relPaths.Sort([StringComparer]::OrdinalIgnoreCase)
$lines=[Collections.Generic.List[string]]::new()
foreach($rel in $relPaths){
  $hash=(Get-FileHash -LiteralPath (Join-Path $root ($rel -replace '/','\')) -Algorithm SHA256).Hash.ToLowerInvariant()
  $lines.Add("$hash  $rel")
}
[IO.File]::WriteAllLines((Join-Path $root 'MANIFEST.sha256'),$lines)
Write-Output ('OK: MANIFEST.sha256 regenerated with '+$lines.Count+' entries')
