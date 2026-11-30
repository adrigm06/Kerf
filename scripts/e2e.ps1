# End-to-end test of the real Tauri app (backend + UI + Recycle Bin).
# Usage: .\scripts\e2e.ps1            # debug build, requires Vite on :1420
#        .\scripts\e2e.ps1 -Release   # release build with embedded assets
#        .\scripts\e2e.ps1 -Release -SkipBuild  # reuse the current release exe
param(
    [switch]$Release,
    [switch]$SkipBuild,
    [switch]$Permanent,
    [string]$Out = "docs\screenshots"
)
$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $root

$fixture = Join-Path "D:\Temp\TEMP\opencode" "diskmanager-e2e"
if (Test-Path $fixture) { Remove-Item -Recurse -Force $fixture }
New-Item -ItemType Directory -Force $fixture | Out-Null
New-Item -ItemType Directory -Force (Join-Path $fixture "SteamLibrary\steamapps\common\Cyber Test 2077") | Out-Null
New-Item -ItemType Directory -Force (Join-Path $fixture "sub") | Out-Null
New-Item -ItemType Directory -Force (Join-Path $fixture "Project\node_modules") | Out-Null

# Remove stale snapshot/settings from earlier runs so the app starts on Welcome.
$snapDir = Join-Path $env:LOCALAPPDATA "DiskManager\snapshots"
if (Test-Path $snapDir) {
    Get-ChildItem $snapDir -Filter "*diskmanager_e2e*" -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
}
$settingsFile = Join-Path $env:APPDATA "DiskManager\settings.json"
if (Test-Path $settingsFile) {
    try {
        $settings = Get-Content $settingsFile -Raw | ConvertFrom-Json
        $changed = $false
        if ($settings.lastRoot) {
            $settings.lastRoot = $null
            $changed = $true
        }
        if ($settings.language -ne 'en') {
            $settings | Add-Member -NotePropertyName language -NotePropertyValue 'en' -Force
            $changed = $true
        }
        if ($changed) {
            $json = $settings | ConvertTo-Json -Depth 4
            [IO.File]::WriteAllText($settingsFile, $json, [Text.UTF8Encoding]::new($false))
        }
    } catch {}
} else {
    New-Item -ItemType Directory -Force (Split-Path $settingsFile) | Out-Null
    [IO.File]::WriteAllText($settingsFile, '{"language":"en"}', [Text.UTF8Encoding]::new($false))
}

function New-SizedFile([string]$path, [long]$size) {
    $stream = [System.IO.File]::Create($path)
    $stream.SetLength($size)
    $stream.Close()
}

New-SizedFile (Join-Path $fixture "holiday.mp4") 5242880
New-SizedFile (Join-Path $fixture "cover.png") 2097152
New-SizedFile (Join-Path $fixture "notes.pdf") 1048576
New-SizedFile (Join-Path $fixture "bundle.zip") 3145728
New-SizedFile (Join-Path $fixture "sub\readme.txt") 1024
New-SizedFile (Join-Path $fixture "Project\node_modules\dep.js") 2097152
New-SizedFile (Join-Path $fixture "SteamLibrary\steamapps\common\Cyber Test 2077\data.pak") 120000000
$old = (Get-Date).AddDays(-120)
(Get-Item (Join-Path $fixture "Project\node_modules")).LastWriteTime = $old
(Get-Item (Join-Path $fixture "Project")).LastWriteTime = $old

Write-Host "Building frontend..." -ForegroundColor Yellow
if (-not $SkipBuild) {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "frontend build failed" }
}

if ($Release) {
    if (-not $SkipBuild) {
        Write-Host "Building Tauri release executable..." -ForegroundColor Yellow
        npx tauri build --no-bundle
        if ($LASTEXITCODE -ne 0) { throw "Tauri release build failed" }
    }
    $exe = Join-Path $root "target\release\disk-manager.exe"
} else {
    if (-not $SkipBuild) {
        Write-Host "Building Tauri debug executable..." -ForegroundColor Yellow
        cargo build -p disk-manager
        if ($LASTEXITCODE -ne 0) { throw "Tauri build failed" }
    }
    $exe = Join-Path $root "target\debug\disk-manager.exe"
}
if (-not (Test-Path $exe)) { throw "Missing $exe" }

$before = (Get-ChildItem $fixture -Recurse -File).Count
$port = 9333
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=$port"
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $env:TEMP "diskmanager-e2e-webview"
$app = $null
try {
    Write-Host "Launching app (remote debugging :$port)..." -ForegroundColor Yellow
    $app = Start-Process -FilePath $exe -PassThru
    Start-Sleep -Seconds 4

    Write-Host "Running CDP end-to-end flow..." -ForegroundColor Yellow
    node scripts\e2e-cdp.mjs --port $port --scan $fixture --ui-scan --delete-first --multi --select "holiday.mp4" --out $Out $(if ($Permanent) { '--permanent' })
    if ($LASTEXITCODE -ne 0) { throw "e2e script failed" }

    Start-Sleep -Seconds 1
    $after = (Get-ChildItem $fixture -Recurse -File).Count
    if ($after -ne ($before - 2)) {
        throw "Expected two files to be moved to the Recycle Bin: before=$before after=$after"
    }
    foreach ($name in @("holiday.mp4", "bundle.zip")) {
        if (Test-Path (Join-Path $fixture $name)) {
            throw "The selected file was not deleted: $name"
        }
    }
    Write-Host "Files before=$before after=$after (two moved to Recycle Bin)" -ForegroundColor DarkGray
} finally {
    if ($app -and -not $app.HasExited) { Stop-Process -Id $app.Id -Force -ErrorAction SilentlyContinue }
    Remove-Item Env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS -ErrorAction SilentlyContinue
    Remove-Item Env:WEBVIEW2_USER_DATA_FOLDER -ErrorAction SilentlyContinue
    # Do not leave a stale lastRoot pointing at the disposable fixture.
    $settingsFile = Join-Path $env:APPDATA "DiskManager\settings.json"
    if (Test-Path $settingsFile) {
        try {
            $settings = Get-Content $settingsFile -Raw | ConvertFrom-Json
            $changed = $false
            if ($settings.lastRoot -and $settings.lastRoot.StartsWith($fixture, [System.StringComparison]::OrdinalIgnoreCase)) {
                $settings.lastRoot = $null
                $changed = $true
            }
            if ($settings.language -ne 'es') {
                $settings | Add-Member -NotePropertyName language -NotePropertyValue 'es' -Force
                $changed = $true
            }
            if ($changed) {
                $json = $settings | ConvertTo-Json -Depth 4
                [IO.File]::WriteAllText($settingsFile, $json, [Text.UTF8Encoding]::new($false))
            }
        } catch {
            # Settings cleanup is best-effort.
        }
    }
    $snapDir = Join-Path $env:LOCALAPPDATA "DiskManager\snapshots"
    if (Test-Path $snapDir) {
        Get-ChildItem $snapDir -Filter "*diskmanager_e2e*" -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
    }
}

Write-Host "PASS" -ForegroundColor Green
