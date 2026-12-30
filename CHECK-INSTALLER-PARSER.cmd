@echo off
cd /d "%~dp0"
node "tests\test-installer-parser.cjs"
if errorlevel 1 (
  echo FAIL: Read-only R1 source/parser check.
) else (
  echo PASS: Read-only R1 source/parser check.
)
echo This does not install anything or run PowerShell.
pause
