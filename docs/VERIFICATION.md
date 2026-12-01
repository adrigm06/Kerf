# Verification log

All commands below were executed in this repository on Windows 11 x64. Raw outputs are
stored in `docs/verification/`.

> Rename note: most of these runs predate the rename from Disk Manager to Kerf. Pasted
> outputs and the raw files in `docs/verification/` still show the old binary and directory
> names; the commands are written with the current names.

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

Result: `tsc --noEmit` clean, Vite built 43 modules. Bundle: 270.34 kB JS (77.03 kB
gzip), 92.46 kB CSS (16.70 kB gzip), local Inter fonts. Raw output:
[verification/frontend-build.txt](verification/frontend-build.txt)

### Release executable

```powershell
npx tauri build --no-bundle
```

Result: `target\release\kerf.exe`, **9.03 MB**, built from the final source.
The documented build script (which runs the same `npx tauri build --no-bundle` plus the
frontend build and copy step) is recorded in
[verification/build-script.txt](verification/build-script.txt).

The documented build script was also run end-to-end:

```powershell
.\scripts\build.ps1 -SkipInstall
```

It produced `release\Kerf.exe` (9.03 MB) or `release\Kerf-new.exe` when the
previous executable is running. Raw: [verification/build-script.txt](verification/build-script.txt)

A portable copy is in `release\Kerf.exe` (requires the WebView2 runtime, which is
preinstalled on current Windows 10/11).

## 3. Tests

### Core library

```powershell
cargo test -p kerf-core
```

**119 passed, 0 failed.** Covers classification, scan aggregation, category totals, path
reconstruction, deletion/root protection, protected paths, dry-run, permanent file/dir
delete, read-only clearing, junction safety, cleanup suggestions (fixed paths, old
installers, stale node_modules, age filters), installed-app install-date formatting and
registry reads, the local file-risk engine (24 tests), Steam detection and ACF display names, custom
groups, user category/group/protected rules, allocated cluster rounding, hard-link
deduplication, nested group collapsing, project markers, empty-group cleanup, squarified
treemap containment/area/overlap/determinism/tile cap/group collapsing, VDF parsing,
snapshot roundtrip/path stability and previous-snapshot rotation, scan changes
(added/removed/growth, root and measure mismatches, drill-down, bounded lists), duplicate
detection (size buckets, identical and different content, hard links, minimum size,
cancellation), Win32 enumeration and formatting/SVG escaping.

Raw: [verification/core-tests.txt](verification/core-tests.txt)

### Tauri backend

```powershell
cargo test -p kerf --lib
```

**54 passed, 0 failed.** Covers the deletion planner (root protection, descendant
deduplication, outside-root rejection, unknown/deleted ids), the permanent-delete
confirmation ticket (single use, selection-bound, expiry, exact phrase), DTO wire format
(`camelCase`, category strings, group roots), drive enumeration, a real
Recycle Bin round-trip, AI config migration and provider sanitization, URL validation,
answer parsing and the local safety clamp, key hints, model-list parsing, endpoint
selection, a real local OpenAI-compatible HTTP round-trip, the Explorer integration
(command-line quoting, `--scan` parsing, registry command parsing) and the update check
(release payload mapping, drafts and prereleases, missing fields, the daily interval).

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
target\release\kerf-cli.exe scan C:\Windows\System32 --threads 6 --json --top 5
```

| Metric | Value |
| --- | --- |
| Files | 19,341 |
| Folders | 1,501 |
| Bytes | 8,781,531,947 (8.18 GiB) |
| Elapsed | **70 ms** |
| Errors | 19 (access denied, counted and skipped) |
| Skipped | 0 |
| Throughput | ~276k files/s (warm cache) |

Raw: [verification/system32-report.json](verification/system32-report.json)

### 5.2 Real Steam library

```powershell
target\release\kerf-cli.exe scan E:\SteamLibrary\steamapps\common --threads 6 --json --top 5
```

| Metric | Value |
| --- | --- |
| Files | 110,052 |
| Folders | 7,364 |
| Bytes | 675,437,866,802 (629.05 GiB) |
| Elapsed | **273 ms** |
| Errors | 0 |
| Skipped | 27 (reparse points) |
| Smart groups | 27 Steam games with manifest names |
| Throughput | ~403k files/s (warm cache) |

Detected `ELDEN RING` (66.4 GiB), `ForzaHorizon6` (158.8 GiB),
`Total War WARHAMMER III` (92.6 GiB), `The Witcher 3` (65.0 GiB), `DayZ` (31.0 GiB),
`Satisfactory` (28.4 GiB), `HELLDIVERS™ 2` (22.8 GiB), `Ghost Recon Breakpoint` (66.3 GiB),
`ProjectZomboid` (9.5 GiB, 47,820 files) and 18 more. Steam ACF parsing also produced
`R.E.P.O.` and `Half-Life 2: Episode Two`.

Raw: [verification/steam-report.json](verification/steam-report.json)

### 5.3 Project detection

```powershell
target\release\kerf-cli.exe scan F:\AAAProgramacion\TESTS --threads 6 --json --top 5
```

| Metric | Value |
| --- | --- |
| Files | 51,754 |
| Folders | 7,583 |
| Bytes | 20,054,340,241 (18.68 GiB) |
| Elapsed | 261 ms |
| Smart groups | 4 projects |

```
project  DiskManager    11781589136  19319 files
project  DiskMap         4752467704  13044 files
project  rubiusCodes     1927762751  11398 files
project  DiskManager-ai  1489262344   5664 files
```

Raw: [verification/projects-report.json](verification/projects-report.json)

### 5.4 Treemap + grouping visual proof

The CLI exported `projects-map.svg` with grouping enabled; headless Edge rendered it to
`projects-map.png`. The four project groups appear as single labeled tiles.

![Treemap with project groups](verification/projects-map.png)

### 5.5 Snapshot persistence

```powershell
target\release\kerf-cli.exe scan E:\SteamLibrary\steamapps\common --threads 6 --snapshot
```

The 110,052-file / 675 GB tree produced a **1.98 MB** snapshot
(`%LOCALAPPDATA%\Kerf\snapshots\...bin`). The app was then launched with
`lastRoot` pointing at the library; the first `get_overview` call restored the snapshot and
returned:

```
{"running":false,"done":true,"cancelled":false,"error":null,
 "root":"E:\\SteamLibrary\\steamapps\\common","files":110052,"dirs":7364,
 "bytes":675437866802,"errors":0,"currentPath":"","elapsedMs":273}
```

No scan was performed. The restored overview is:

![Restored snapshot](screenshots/snapshot-overview.png)

### 5.6 Allocated size and hard links

```powershell
target\release\kerf-cli.exe scan C:\Windows\System32 --threads 6 --allocated --json
```

Allocated mode reported **8,421,327,978 bytes in 217 ms** (logical mode: 8,781,531,947 in
70 ms) and the report carries `"measure":"allocated"`. The hard-link test creates a 9 MiB
file with a second hard link and verifies that the scan counts the bytes once. Cloud
placeholders are counted as 0 local bytes by the Win32 layer.

### 5.7 Disk health / SMART

A standalone Win32 probe (outside the repository) validated the exact IOCTLs used by
`kerf-core::disk_health_win` on this machine:

- **C: NVMe** (WD Blue SN550, disk 3): 47 °C, 100 % spare, 6 % used, 0 media errors,
  10,715 power-on hours.
- **D: SATA** (ST1000LM048, disk 0): SMART read with `SMART_RCV_DRIVE_DATA_EX` without
  elevation; 27-28 °C, 9,891 hours, 3,281 power cycles, 0 reallocated/pending sectors.
- **Storage Space (E:)**: identified correctly, but the device does not expose SMART; the UI
  reports `Unknown` instead of inventing a health value.

The release app renders the real card in the Overview details rail and the full attribute
table in a modal:

![Disk health](screenshots/disk-health.png)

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
4. overview screenshot, then the real **disk health** card and SMART modal;
5. files, folders, map, cleanup and apps screenshots;
6. select `holiday.mp4` (5 MB) and `bundle.zip` (3 MB) → selection bar shows
   **2 items selected · 8 MB to free**;
7. delete confirmation → Recycle Bin;
8. verify the file count dropped 7 → 5 and both files are gone;
9. switch the interface to Spanish, verify the nav reads **Resumen**, capture the
   Spanish delete confirmation, then switch back to English.

Result:

```
[e2e] target http://tauri.localhost/
[e2e] Tauri runtime detected
[e2e] starting scan through the UI
[e2e] custom group added true 2
[e2e] custom group removed true 1
[e2e] screenshot docs\screenshots\overview.png
[e2e] screenshot docs\screenshots\disk-health.png
[e2e] selected {"id":"3","label":"Select holiday.mp4"}
[e2e] selected second {"id":"1","label":"Select bundle.zip"}
[e2e] selection bar "2 items selected\n-\n8 MB to free\nClear\nMove to Recycle Bin"
[e2e] delete flow completed
[e2e] screenshot docs\screenshots\settings-es.png
[e2e] screenshot docs\screenshots\delete-confirm-es.png
Files before=7 after=5 (two moved to Recycle Bin)
PASS
```

Raw: [verification/e2e-release.txt](verification/e2e-release.txt)

### 6.1 Permanent delete with typed confirmation

```powershell
.\scripts\e2e.ps1 -Release -SkipBuild -Permanent -Out docs\screenshots\permanent
```

The modal switched to **Delete permanently**, typed `DELETE`, enabled the red confirm
button and removed both files. The actions log recorded:

```
...	Permanent delete	real	ok	3145728	...\bundle.zip	Permanent delete: done
...	Permanent delete	real	ok	5242880	...\holiday.mp4	Permanent delete: done
```

`Files before=6 after=4`. Screenshot:
[permanent/delete-permanent-confirm.png](screenshots/permanent/delete-permanent-confirm.png).

Raw: [verification/e2e-permanent.txt](verification/e2e-permanent.txt)

### 6.2 Dry-run and protected paths

Core tests cover dry-run (no filesystem change), protected paths (refused even in dry-run),
read-only clearing, exact blocking subpath and junction safety. The Settings screen exposes
the dry-run switch, the user protected-path list and an **Open actions log** action.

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
| ![Map](screenshots/map.png) | ![Cleanup](screenshots/cleanup.png) |
| ![Apps](screenshots/apps.png) | ![Disk health](screenshots/disk-health.png) |
| ![Settings](screenshots/settings.png) | |

### Spanish UI

| | |
| --- | --- |
| ![Resumen](screenshots/es-overview.png) | ![Archivos](screenshots/es-files.png) |
| ![Carpetas](screenshots/es-folders.png) | ![Mapa](screenshots/es-map.png) |
| ![Limpieza](screenshots/es-cleanup.png) | ![Aplicaciones](screenshots/es-apps.png) |
| ![Salud del disco](screenshots/disk-health-es.png) | ![Ajustes](screenshots/es-settings.png) |
| ![Ajustes](screenshots/es-settings.png) | ![Confirmación en español](screenshots/delete-confirm-es.png) |

### Real project scan (release app)

The same release app scanned `F:\AAAProgramacion\TESTS` through the UI. It detected three
real development projects and rendered each as one element:

| | |
| --- | --- |
| ![Projects](screenshots/real-projects/folders.png) | ![Project map](screenshots/real-projects/map.png) |

`DiskManager` 11.8 GB / 19,319 files, `DiskMap` 4.75 GB / 13,044 files,
`rubiusCodes` 1.93 GB / 11,398 files, `DiskManager-ai` 1.49 GB / 5,664 files. The map
collapses each project into a single labeled tile.

## 8. Safety checks

- Permanent delete needs a ticket: the typed `DELETE` is validated in Rust, the ticket is
  bound to the exact id set, expires after 120 s and is consumed on use.
- Protected paths (rules + user list), dry-run and the actions log are enforced in the core
  action layer.
- Scan root protection in the UI and in `plan_deletions`.
- Overlapping selections are deduplicated before any filesystem call.
- Paths are resolved from the tree and checked with `path_is_under(root, path)`.
- A deletion cannot start while a scan is running; a scan cannot start while a deletion
  is in progress.
- Reparse points are skipped by the scanner (27 skipped in the Steam library scan).
- No network access, telemetry or elevation.
- The built HTML carries the Content Security Policy from `tauri.conf.json`; the webview
  has no asset-protocol handler and `connect-src` lists only Tauri IPC.

## 9. Performance notes

- Scan throughput is I/O bound; measurements are warm-cache local SSD numbers. A cold
  spinning disk is slower; worker count and gentle mode are configurable.
- Treemap payloads are capped at 12,000 tiles / 6 px² minimum area; the UI never receives
  the full tree.
- The release executable is **9.03 MB** plus the system WebView2 runtime.
- Idle CPU is zero: the UI only polls during a scan.

## 10. Known limitations

- Allocated/compressed sizes are available as a scan-time setting; logical is the default.
- Reparse points/junctions are skipped rather than followed.
- Snapshots are per-root and not pruned automatically.
- Recycle Bin availability depends on the volume; network shares may reject it.
- The image preview is stylized artwork, not a decoded thumbnail of the real file.
- The installer/bundle is not built; the deliverable is a portable executable.
- The portable executable is unsigned; Windows SmartScreen may show a warning on first run.
- Very large scans (multi-million entries) use proportional RAM.
- Permanent delete is irreversible; use the dry-run switch to preview a batch first.
- AI answers are metadata-only guesses, advisory and can be wrong; no streaming, history,
  tool calling or bundled model. Local models need a separate Ollama/LM Studio server.

## 11. Changes, duplicates and Explorer integration

Automated coverage lives in changes::tests (4), dedup::tests (5) and
shell_integration::tests (4). Manual checks on a disposable folder:

- **Changes** - run two scans with a file added, one removed and one grown between them.
  Overview shows the net delta and the three folders that moved; the modal lists the
  categories and the largest files, and clicking a folder drills into its children. Each file
  row has reveal and Recycle Bin actions, and the dialog scrolls inside the viewport. A
  second scan with the same tree shows 0 B and no folder chips.
- **Duplicates** - copy two files with the same content into the folder, scan, then run
  the finder from Cleanup. The group lists both paths, "Keep the oldest" selects the newer
  copy, and the footer total matches that file size. Deleting goes through the normal
  confirmation and the Recycle Bin; a hard link and the same size with different content
  must not appear.
- **Explorer integration** - Settings -> Explorer integration, enable it, right-click a
  folder and a drive. The command opens the folder in the running instance (startup scan
  when closed). Move the executable and reopen Settings: the status becomes stale and
  toggling the switch repairs the path. Disabling removes both HKCU keys.
- **Drag and drop** - drag a folder onto the window; the overlay appears on enter and the
  scan starts on drop. Dropping while a scan runs shows the "already running" toast.
- **Cleanup selection** - selecting a child of a selected folder keeps its tick, marked as
  included, and explains why; selecting the parent replaces the child. Deleting several items
  shows "Deleting X of N" and the current path inside the confirmation dialog.

CI runs the same formatting, Clippy, test and frontend build checks; see
.github/workflows/ci.yml.

## 12. Update notification

Automated coverage lives in `kerf_core::update::tests` (7) and `update::tests` (5). Manual
checks with the released build:

- **No update** - run Settings -> Updates -> Check now on the latest version. The toast says
  the build is current and no dialog appears.
- **Newer release** - publish a release with a higher tag, or point the endpoint at a
  fixture. The dialog shows both versions, the release notes and the date, "Remind me
  later" closes it, and the next startup stays quiet until the daily interval elapses.
- **Skip** - "Skip this version" closes the dialog and Settings shows the skipped version.
  Check now forces it back, so skipping is reversible.
- **Offline** - disable the network and press Check now: an error toast, no dialog and no
  crash. The startup path shows nothing at all.
- **Off switch** - turn "Check for updates" off, confirm `settings.json` has
  `checkUpdates: false` and start the app with the network monitor open: no request leaves
  the machine.
- **Download** - the primary button opens the release page in the default browser; the
  dialog copy states that `Kerf.exe` must be replaced manually.
- **No interruption** - start a scan while a release is pending: the dialog waits for the
  scan and the delete confirmation instead of covering them.

The tag comparison is numeric, so `2.10.0` is correctly newer than `2.9.9`, and
prerelease or unparsable tags are ignored.
