# Build the frontend and the Tauri executable.
# Usage: .\scripts\build.ps1 [-SkipInstall]
param(
    [switch]$SkipInstall
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $root

Write-Host "== Disk Manager build ==" -ForegroundColor Cyan
Write-Host "Root: $root"

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw "npm was not found on PATH. Install Node.js 20+."
}
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    throw "cargo was not found on PATH. Install Rust 1.82+."
}

if (-not $SkipInstall -and -not (Test-Path "node_modules")) {
    Write-Host "Installing frontend dependencies..." -ForegroundColor Yellow
    npm install
    if ($LASTEXITCODE -ne 0) { throw "npm install failed" }
}

Write-Host "Building frontend..." -ForegroundColor Yellow
npm run build
if ($LASTEXITCODE -ne 0) { throw "frontend build failed" }

Write-Host "Building Tauri executable (release)..." -ForegroundColor Yellow
npx tauri build --no-bundle
if ($LASTEXITCODE -ne 0) { throw "tauri build failed" }

$exe = Join-Path $root "target\release\disk-manager.exe"
if (-not (Test-Path $exe)) { throw "Expected executable not found: $exe" }

$release = Join-Path $root "release"
New-Item -ItemType Directory -Force $release | Out-Null
$destination = Join-Path $release "DiskManager.exe"
try {
    Copy-Item $exe $destination -Force -ErrorAction Stop
} catch {
    $destination = Join-Path $release "DiskManager-new.exe"
    Copy-Item $exe $destination -Force
    Write-Warning "release\DiskManager.exe is in use; the new build was written to $destination"
}

$size = [math]::Round((Get-Item $exe).Length / 1MB, 2)
Write-Host ""
Write-Host "Done: $destination ($size MB)" -ForegroundColor Green
