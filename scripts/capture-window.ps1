# Capture the Disk Manager window (or any process window) to a PNG.
# Usage: .\scripts\capture-window.ps1 -ProcessName disk-manager -Out docs\screenshots\overview.png
param(
    [string]$ProcessName = "disk-manager",
    [string]$Out = "docs\screenshots\app.png",
    [int]$WaitSeconds = 2
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public struct DM_RECT { public int Left; public int Top; public int Right; public int Bottom; }
public static class DM_Win32 {
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out DM_RECT rect);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
}
"@

$proc = Get-Process -Name $ProcessName -ErrorAction SilentlyContinue |
    Where-Object { $_.MainWindowHandle -ne 0 } |
    Select-Object -First 1
if (-not $proc) { throw "No window found for process '$ProcessName'. Start the app first." }

$hwnd = $proc.MainWindowHandle
if ([DM_Win32]::IsIconic($hwnd)) {
    [DM_Win32]::ShowWindow($hwnd, 9) | Out-Null
} else {
    [DM_Win32]::ShowWindow($hwnd, 5) | Out-Null
}
[DM_Win32]::SetForegroundWindow($hwnd) | Out-Null
Start-Sleep -Seconds $WaitSeconds

$rect = New-Object DM_RECT
if (-not [DM_Win32]::GetWindowRect($hwnd, [ref]$rect)) { throw "GetWindowRect failed" }
$width = $rect.Right - $rect.Left
$height = $rect.Bottom - $rect.Top
if ($width -lt 10 -or $height -lt 10) { throw "Window has no visible size" }

$bmp = New-Object System.Drawing.Bitmap $width, $height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($rect.Left, $rect.Top, 0, 0, (New-Object System.Drawing.Size $width, $height))
$outPath = [System.IO.Path]::GetFullPath($Out)
$dir = [System.IO.Path]::GetDirectoryName($outPath)
New-Item -ItemType Directory -Force $dir | Out-Null
$bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
Write-Host "Saved $outPath ($width x $height)" -ForegroundColor Green
