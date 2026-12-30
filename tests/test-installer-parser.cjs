// Read-only R1 parser and direct-launcher regression check. Does not invoke PowerShell or Spicetify.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'tools', 'Setup-Desktop.ps1'), 'utf8');
const installCmd = fs.readFileSync(path.join(root, 'INSTALL-SPOTIFY.cmd'), 'utf8');
const uninstallCmd = fs.readFileSync(path.join(root, 'UNINSTALL-SPOTIFY.cmd'), 'utf8');

assert.ok(!fs.existsSync(path.join(root, 'tools', 'Prepare-PowerShell.cmd')), 'temporary policy bootstrap must not ship');
for (const [label, wrapper] of [['install', installCmd], ['uninstall', uninstallCmd]]) {
  assert.doesNotMatch(wrapper, /Prepare-PowerShell|Unblock-File|Set-ExecutionPolicy/i, `${label} wrapper must not use a policy bootstrap`);
  assert.match(wrapper, /Setup-Desktop\.ps1/, `${label} wrapper must target Setup-Desktop.ps1`);
  assert.match(wrapper, /powershell\.exe\s+-NoProfile\s+-File/, `${label} wrapper must invoke its script directly`);
  assert.doesNotMatch(wrapper, /-ExecutionPolicy\s+Bypass/i, `${label} wrapper must not bypass policy`);
}
assert.match(uninstallCmd, /Setup-Desktop\.ps1" -Remove/, 'uninstall wrapper must pass the removal switch');

for (const name of fs.readdirSync(root).filter(name => name.toLowerCase().endsWith('.cmd'))) {
  const wrapper = fs.readFileSync(path.join(root, name), 'utf8');
  if (/powershell\.exe[^\r\n]*-File/i.test(wrapper)) {
    assert.doesNotMatch(wrapper, /Prepare-PowerShell|Unblock-File|Set-ExecutionPolicy/i, `${name} must invoke PowerShell directly`);
  }
  assert.doesNotMatch(wrapper, /-ExecutionPolicy\s+Bypass/i, `${name} must not bypass execution policy`);
}

const expectedExtensions = String.raw`'(?mi)^[ \t]*extensions[ \t]*=[ \t]*([^\r\n]*)'`;
const expectedTracked = String.raw`'[ \t]*=[ \t]*([^\r\n]*)'`;
assert.ok(source.includes(expectedExtensions), 'extension parser must use horizontal whitespace');
assert.ok(source.includes(expectedTracked), 'other settings parser must use horizontal whitespace');
assert.ok(!source.includes(String.raw`\s*=\s*`), 'legacy parser may absorb a newline');

// JavaScript equivalent of the literal regex used in Setup-Desktop.ps1.
// These fixtures DO NOT exercise PowerShell, installation, or rollback.
function values(ini, field) {
  const escaped = field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(String.raw`^[ \t]*${escaped}[ \t]*=[ \t]*([^\r\n]*)`, 'gmi');
  return [...ini.matchAll(re)].map(m => m[1]);
}
let checked = 0;
for (const nl of ['\n', '\r\n']) {
  for (const ext of ['', 'a.js|b.js']) {
    const lines = [
      '[Setting]', `extensions = ${ext}`, 'custom_apps = ',
      'current_theme = ExampleTheme', 'color_scheme = ', 'inject_css = 1', '[Preprocesses]'
    ];
    const ini = lines.join(nl) + nl;
    assert.deepEqual(values(ini, 'extensions'), [ext]);
    assert.deepEqual(values(ini, 'custom_apps'), ['']);
    assert.deepEqual(values(ini, 'color_scheme'), ['']);
    assert.deepEqual(values(ini, 'current_theme'), ['ExampleTheme']);
    checked++;
  }
}
assert.deepEqual(values('[Setting]\ncustom_apps = \n', 'extensions'), []);
assert.deepEqual(values('extensions = a.js\nextensions = b.js\n', 'extensions'), ['a.js','b.js']);
console.log(`PASS R1 source/regex and direct-launcher checks (${checked} fixture combinations).`);
console.log('Scope: no PowerShell, Spicetify, installer, temp fake profiles, or user files executed or changed.');
console.log('NOT tested: real installation, rollback, antivirus acceptance, or Windows PowerShell parser behavior.');
