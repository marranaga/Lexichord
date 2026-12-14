# Local build: runs tests, then compiles Lexichord into a single portable .exe in dist/.
# Usage: powershell -File scripts/build-portable.ps1 [-SkipTests]
param([switch]$SkipTests)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

function Invoke-Step($label, $cmd) {
  Write-Host "==> $label" -ForegroundColor Cyan
  & cmd /c $cmd
  if ($LASTEXITCODE -ne 0) { throw "$label failed (exit $LASTEXITCODE)" }
}

if (-not (Test-Path node_modules)) { Invoke-Step 'Installing dependencies' 'npm ci' }
if (-not $SkipTests) { Invoke-Step 'Running tests' 'npm test' }
Invoke-Step 'Building portable exe' 'npm run build:portable'

$exe = Get-ChildItem dist -Filter 'Lexichord-Portable-*.exe' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $exe) { throw 'Build finished but no portable exe was found in dist/' }
Write-Host ("Done: {0} ({1:N1} MB)" -f $exe.FullName, ($exe.Length / 1MB)) -ForegroundColor Green
