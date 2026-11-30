# Verification log

All commands below were executed in this repository on Windows 11 x64. Raw outputs are
stored in `docs/verification/`.

## 1. Environment

```
rustc 1.94.0 (4a4ef493e 2026-03-02)
cargo 1.94.0 (ffa7fc80a 2026-01-15)
node  v24.19.0
npm   11.x
OS    Windows 11 x64
CPU   12 logical cores
RAM   32 GB
```

## 2. Build

### Frontend

```powershell
npm run build
```

Result: `tsc --noEmit` clean, Vite built 33 modules. Bundle: 141.72 kB JS (40.91 kB
gzip), 67.39 kB CSS (12.77 kB gzip), local Inter fonts. Raw output:
[verification/frontend-build.txt](verification/frontend-build.txt)

### Release executable

```powershell
npx tauri build --no-bundle
```

Result: `target\release\disk-manager.exe`, **7.33 MB** with the multi-provider AI assistant
(5.32 MB before it), built from the final source. Raw output:
[verification/release-build.txt](verification/release-build.txt) (pre-AI run).

The documented build script was also run end-to-end:

```powershell
.\scripts\build.ps1 -SkipInstall
```

It produced `release\DiskManager.exe` (5.32 MB before the AI assistant) and printed `Done`. Raw:
[verification/build-script.txt](verification/build-script.txt)

A portable copy is in `release\DiskManager.exe` (requires the WebView2 runtime, which is
preinstalled on current Windows 10/11).

## 3. Tests

### Core library

```powershell
cargo test -p disk-core
```

**63 passed, 0 failed.** Covers classification, scan aggregation, category totals, path
reconstruction, deletion/root protection, Steam detection, custom groups, nested group
collapsing, project markers, empty-group cleanup, squarified treemap containment/area/
overlap/determinism/tile cap/group collapsing, formatting and SVG escaping, plus the local
file-risk engine (24 tests: protected paths, regenerable caches, drivers, installers,
recency and path normalization).

Raw: [verification/core-tests.txt](verification/core-tests.txt)

### Tauri backend

```powershell
cargo test -p disk-manager --lib
```

**38 passed, 0 failed.** Covers the deletion planner (root protection, descendant
deduplication, outside-root rejection, unknown/deleted ids), DTO wire format
(`camelCase`, category strings, group roots), drive enumeration, a real Recycle Bin
round-trip, AI config migration and provider sanitization, URL validation, answer parsing
and the local safety clamp, key hints, OpenCode and generic model-list parsing, OpenCode
and OpenAI Responses endpoint selection, and a real local OpenAI-compatible HTTP
round-trip.

Raw: [verification/backend-tests.txt](verification/backend-tests.txt)

### Static checks

```powershell
cargo fmt --all -- --check
cargo clippy --workspace --all-targets
```

Both clean. Raw: [verification/fmt.txt](verification/fmt.txt),
[verification/clippy.txt](verification/clippy.txt)

## 4. End-to-end CLI smoke test

```powershell
.\scripts\smoke.ps1
```

Creates a controlled fixture (video, audio, PDF, Rust source, archive), scans it with the
release CLI, parses the JSON report, verifies every category byte count, exports an SVG,
validates the SVG envelope, and exits non-zero on mismatch.

```
Fixture: D:\Temp\TEMP\diskmanager-smoke-...
  bytes      6819840
  files      5
  categories 12
  svg        2.4 KB
PASS
```

Raw: [verification/smoke-test.txt](verification/smoke-test.txt)

## 5. Real scans (CLI, same core as the app)

### 5.1 Windows system folder

```powershell
target\release\disk-cli.exe scan C:\Windows\System32 --threads 6 --json --top 5
```

| Metric | Value |
| --- | --- |
| Files | 19,339 |
| Folders | 1,501 |
| Bytes | 8,781,426,983 (8.18 GiB) |
| Elapsed | 175 ms |
| Errors | 19 (access denied, counted and skipped) |
| Skipped | 0 |
| Throughput | ~110k files/s (warm cache) |

Raw: [verification/system32-report.json](verification/system32-report.json)

### 5.2 Real Steam library

```powershell
target\release\disk-cli.exe scan E:\SteamLibrary\steamapps\common --threads 6 --json --top 5
```

| Metric | Value |
| --- | --- |
| Files | 110,052 |
| Folders | 7,364 |
| Bytes | 675,437,866,802 (629.05 GiB) |
| Elapsed | 6,907 ms |
| Errors | 0 |
| Skipped | 27 (reparse points) |
| Smart groups | 27 Steam games |
| Throughput | ~16k files/s |

Detected `ELDEN RING` (66.4 GiB), `ForzaHorizon6` (158.8 GiB),
`Total War WARHAMMER III` (92.6 GiB), `The Witcher 3` (65.0 GiB), `DayZ` (31.0 GiB),
`Satisfactory` (28.4 GiB), `Helldivers 2` (22.8 GiB), `Ghost Recon Breakpoint` (66.3 GiB),
`ProjectZomboid` (9.5 GiB, 47,820 files) and 18 more.

Raw: [verification/steam-report.json](verification/steam-report.json)

### 5.3 Project detection

```powershell
target\release\disk-cli.exe scan F:\AAAProgramacion\TESTS --threads 6 --json --top 5
```

| Metric | Value |
| --- | --- |
| Files | 25,200 |
| Folders | 4,588 |
| Bytes | 6,252,547,679 (5.82 GiB) |
| Elapsed | 150 ms |
| Smart groups | 3 projects |

```
project  DiskManager  3060.1 MB  8332 files
project  rubiusCodes  1838.5 MB 11398 files
project  DiskMap       965.9 MB  3141 files
```

Raw: [verification/projects-report.json](verification/projects-report.json)

### 5.4 Treemap + grouping visual proof

The CLI exported `projects-map.svg` with grouping enabled; headless Edge rendered it to
`projects-map.png`. The three project groups appear as single labeled tiles.

![Treemap with project groups](verification/projects-map.png)

## 6. Release end-to-end test (real app)

```powershell
.\scripts\e2e.ps1 -Release
```

The script builds the release app, creates a disposable fixture with a Steam game folder,
launches the real Tauri executable with WebView2 remote debugging, and drives it through
the Chrome DevTools protocol:

1. welcome screen with real drives;
2. scan started through the actual UI (`scan-drive` action, overlay, polling);
3. **custom group** added and removed through the backend;
4. overview, files, folders and map screenshots;
5. select `holiday.mp4` (5 MB) and `bundle.zip` (3 MB) → selection bar shows
   **2 items selected · 8 MB to free**;
6. delete confirmation → Recycle Bin;
7. verify the file count dropped 6 → 4 and both files are gone.

Result:

```
[e2e] target http://tauri.localhost/
[e2e] Tauri runtime detected
[e2e] starting scan through the UI
[e2e] custom group added true 2
[e2e] custom group removed true 1
[e2e] selected {"id":"3","label":"Select holiday.mp4"}
[e2e] selected second {"id":"1","label":"Select bundle.zip"}
[e2e] selection bar "2 items selected\n-\n8 MB to free\nClear\nMove to Recycle Bin"
[e2e] delete flow completed
Files before=6 after=4 (two moved to Recycle Bin)
PASS
```

Raw: [verification/e2e-release.txt](verification/e2e-release.txt)

## 7. Screenshots

### Demo data (rich 233 GB reference scenario)

These are the frontend's deterministic demo snapshot, used for design review and
documentation. They run in a browser with no Tauri runtime.

![Overview](screenshots/demo-overview.png)

![Map](screenshots/demo-map.png)

| Files | Folders |
| --- | --- |
| ![Files](screenshots/demo-files.png) | ![Folders](screenshots/demo-folders.png) |

### Real release app

The same UI running inside the release Tauri executable, scanning a disposable fixture
with a Steam game folder. These screenshots prove the backend integration, not mock data.

| | |
| --- | --- |
| ![Welcome](screenshots/welcome.png) | ![Overview](screenshots/overview.png) |
| ![Selection](screenshots/files-selection.png) | ![Delete confirmation](screenshots/delete-confirm.png) |
| ![After delete](screenshots/after-delete.png) | ![Folders](screenshots/folders.png) |
| ![Map](screenshots/map.png) | ![Settings](screenshots/settings.png) |

### Real project scan (release app)

The same release app scanned `F:\AAAProgramacion\TESTS` through the UI. It detected three
real development projects and rendered each as one element:

| | |
| --- | --- |
| ![Projects](screenshots/real-projects/folders.png) | ![Project map](screenshots/real-projects/map.png) |

`DiskManager` 9.9 GB / 14,915 files, `DiskMap` 4.2 GB / 11,310 files, `rubiusCodes`
1.9 GB / 11,398 files. The map collapses each project into a single labeled tile.

## 8. Safety checks

- Recycle Bin only: `trash::delete` per item; no permanent-delete code path.
- Scan root protection in the UI and in `plan_deletions`.
- Overlapping selections are deduplicated before any filesystem call.
- Paths are resolved from the tree and checked with `path_is_under(root, path)`.
- A deletion cannot start while a scan is running; a scan cannot start while a deletion
  is in progress.
- Reparse points are skipped by the scanner (27 skipped in the Steam library scan).
- No network access unless the optional AI assistant is enabled; no telemetry or elevation.

## 9. Performance notes

- Scan throughput is I/O bound; measurements are warm-cache local SSD numbers. A cold
  spinning disk is slower; worker count and gentle mode are configurable.
- Treemap payloads are capped at 12,000 tiles / 6 px² minimum area; the UI never receives
  the full tree.
- The release executable is 7.33 MB with the multi-provider AI assistant plus the system
  WebView2 runtime.
- Idle CPU is zero: the UI only polls during a scan.

## 10. Known limitations

- Logical sizes, not allocated/compressed sizes.
- Reparse points/junctions are skipped rather than followed.
- Recycle Bin availability depends on the volume; network shares may reject it.
- The image preview is stylized artwork, not a decoded thumbnail of the real file.
- The installer/bundle is not built; the deliverable is a portable executable.
- The portable executable is unsigned; Windows SmartScreen may show a warning on first run.
- Very large scans (multi-million entries) use proportional RAM.
- No permanent-delete mode, by design.
