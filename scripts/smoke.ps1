# Smoke test: builds the CLI, scans a controlled fixture and validates the report.
# Usage: .\scripts\smoke.ps1
$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $root

Write-Host "== Disk Manager smoke test ==" -ForegroundColor Cyan

Write-Host "Building CLI..." -ForegroundColor Yellow
cargo build -q -p disk-cli
if ($LASTEXITCODE -ne 0) { throw "cargo build failed" }

$fixture = Join-Path $env:TEMP ("diskmanager-smoke-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force $fixture | Out-Null
New-Item -ItemType Directory -Force (Join-Path $fixture "media") | Out-Null
New-Item -ItemType Directory -Force (Join-Path $fixture "docs") | Out-Null
New-Item -ItemType Directory -Force (Join-Path $fixture "code") | Out-Null

function New-SizedFile([string]$path, [int]$size) {
    $bytes = New-Object byte[] $size
    [System.IO.File]::WriteAllBytes($path, $bytes)
}

New-SizedFile (Join-Path $fixture "media\clip.mp4") 1048576
New-SizedFile (Join-Path $fixture "media\album.flac") 524288
New-SizedFile (Join-Path $fixture "docs\report.pdf") 2097152
New-SizedFile (Join-Path $fixture "code\main.rs") 4096
New-SizedFile (Join-Path $fixture "archive.zip") 3145728

$exe = Join-Path $root "target\debug\disk-cli.exe"
$jsonPath = Join-Path $env:TEMP ("diskmanager-report-" + [guid]::NewGuid().ToString("N") + ".json")
$svgPath = Join-Path $env:TEMP ("diskmanager-map-" + [guid]::NewGuid().ToString("N") + ".svg")

& $exe scan $fixture --json --top 10 | Out-File -FilePath $jsonPath -Encoding utf8
if ($LASTEXITCODE -ne 0) { throw "scan failed" }
$previous = $ErrorActionPreference
$ErrorActionPreference = "Continue"
& $exe scan $fixture --svg $svgPath --top 3 2>&1 | Out-Null
$svgCode = $LASTEXITCODE
$ErrorActionPreference = $previous
if ($svgCode -ne 0) { throw "svg export failed" }

$report = Get-Content $jsonPath -Raw | ConvertFrom-Json
$expectedBytes = 1048576 + 524288 + 2097152 + 4096 + 3145728
if ($report.summary.totalBytes -ne $expectedBytes) {
    throw "totalBytes: expected $expectedBytes, got $($report.summary.totalBytes)"
}
if ($report.summary.files -ne 5) {
    throw "files: expected 5, got $($report.summary.files)"
}
if ($report.summary.errors -ne 0) {
    throw "unexpected scan errors: $($report.summary.errors)"
}

$cat = @{}
foreach ($c in $report.categories) { $cat[$c.category] = $c.bytes }
if ($cat["video"] -ne 1048576) { throw "video category mismatch: $($cat["video"])" }
if ($cat["audio"] -ne 524288) { throw "audio category mismatch: $($cat["audio"])" }
if ($cat["documents"] -ne 2097152) { throw "documents category mismatch: $($cat["documents"])" }
if ($cat["archives"] -ne 3145728) { throw "archives category mismatch: $($cat["archives"])" }
if ($cat["development"] -ne 4096) { throw "development category mismatch: $($cat["development"])" }

if (-not (Test-Path $svgPath)) { throw "SVG was not written" }
$svg = Get-Content $svgPath -Raw
if (-not $svg.StartsWith("<svg")) { throw "SVG does not start with <svg" }
if (-not $svg.Contains("</svg>")) { throw "SVG is not closed" }

Write-Host "Fixture: $fixture" -ForegroundColor DarkGray
Write-Host "  bytes      $($report.summary.totalBytes)" -ForegroundColor DarkGray
Write-Host "  files      $($report.summary.files)" -ForegroundColor DarkGray
Write-Host "  categories $($report.categories.Count)" -ForegroundColor DarkGray
Write-Host "  svg        $([math]::Round((Get-Item $svgPath).Length / 1KB, 1)) KB" -ForegroundColor DarkGray

Remove-Item -Recurse -Force $fixture
Remove-Item -Force $jsonPath, $svgPath -ErrorAction SilentlyContinue
Write-Host "PASS" -ForegroundColor Green
