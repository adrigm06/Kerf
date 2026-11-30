# DiskMap vs DiskManager — comparison and adopted ideas

Both projects are local-first Windows disk-space analyzers written in Rust. DiskMap is an
egui app with a dense, functional UI; DiskManager is a Tauri + HTML/Canvas app designed
around the reference screenshot. This document records what DiskMap does better, what we
adopted, and what remains.

## 1. At a glance

| Area | DiskMap | DiskManager (after this pass) |
| --- | --- | --- |
| Shell | egui, native, dense, Spanish | Tauri 2 + WebView2, premium dark UI, **Spanish + English** |
| Scan | `FindFirstFileExW` + `FIND_FIRST_EX_LARGE_FETCH`, work-stealing workers + collector | `FindFirstFileExW` fast path + Rayon BFS collector |
| Measured scan | 2.3M files / 290 GB in 27.8 s | 110k files / 675 GB in **273 ms**; 19.3k files / 8.8 GB in **70 ms** (warm cache) |
| Sizes | Logical + allocated, cluster rounding, `GetCompressedFileSizeW`, hard-link dedup, cloud placeholders = 0 | Logical only (allocated/hard-link dedup not yet) |
| Arena | 56 B/node + shared UTF-8 name buffer; 297 MB for 2.3M nodes | `Box<str>` + `Vec<children>`; higher per-node memory |
| Categories | 12 incl. Downloads; editable TOML rules | 12 incl. AppData/AI/System; hardcoded + contextual |
| Game grouping | Registry + Steam `libraryfolders.vdf`/`appmanifest_*.acf`, Epic `.item`, GOG/Ubisoft/Xbox/itch manifests | Path rules + **Steam ACF display names**; Epic/GOG registry manifests not yet |
| Project/cache grouping | Project heuristics + `node_modules`/`target`/`.git`/venvs | Project markers + custom groups |
| Map | Fixed-cell grid proportional to the **whole volume** incl. free/not analyzed | Recursive squarified treemap of scanned bytes + group collapsing |
| Selection | Core `Selection` with O(1) totals, overlap-free | UI selection store with path-prefix dedupe and live totals |
| Actions | Trash + permanent delete, protected paths, dry-run, actions log | Trash default + opt-in permanent delete, protected paths, dry-run, actions log |
| Views | Grandes, Carpetas, Proyectos, Limpieza, Apps | Overview, Files, Folders, Map, Cleanup, **Apps** |
| Snapshots | bincode + zstd, manual save/load | **bincode + zstd, auto-save + auto-restore** |
| Tests | 73 | 65 core + 8 backend |
| Binary | 5.78 MB | 7.46 MB |
| UI language | Spanish | **Spanish (default) + English switch** |

## 2. What DiskMap still does better

1. **Memory per node.** A 56-byte node plus a shared name buffer is much leaner than our
   per-node `Box<str>` and child `Vec`. Our scanner is faster per file in the measured
   library, but DiskMap has been exercised on a 2.3M-file tree and we have not.
2. **Launcher manifest coverage.** Steam ACF names are implemented; Epic, GOG and Ubisoft
   registry manifests would improve game-name coverage further.
3. **Multi-million-entry benchmarking.** Our largest published scan is 110k files /
   675 GB; a 2.3M-file comparison would validate the memory budget at that scale.

Everything else in the reference IA is now ported: allocated size, hard-link dedup, cloud
placeholders, snapshots, cleanup rules, installed apps, protected paths, dry-run, actions
log, user TOML rules and Spanish/English UI.

## 3. What DiskManager does better

1. **Visual design.** The reference-inspired dark UI, category strip, typography, cards,
   details rail and map are more polished than DiskMap's egui layout.
2. **Category strip + full treemap.** Two complementary visualizations rather than one
   fixed-cell grid; group collapse and zoom are explicit.
3. **Web delivery.** HTML/CSS gives precise layout and responsive behavior; WebView2 is
   already present on modern Windows.
4. **Custom groups from the UI.** Mark any folder as a group without editing rules.
5. **Scan-root protection and per-item failure reporting** are first-class.
6. **Smaller conceptual surface.** One scanner, one tree, one deletion path.

## 4. Adopted in this pass

### 4.1 Fast Win32 enumeration

New `scan_win.rs` uses `FindFirstFileExW` with `FIND_FIRST_EX_LARGE_FETCH`,
`FindExInfoBasic` and extended-length paths. It returns name, attributes, size and
mtime in the enumeration; the scanner no longer calls `metadata()` per file. Reparse
points are still skipped; cloud placeholders count as 0 local bytes.

Measured on the same machine:

| Scan | Before | After |
| --- | --- | --- |
| `C:\Windows\System32` (19.3k files, 8.8 GB) | 175 ms | **70 ms** |
| `E:\SteamLibrary\steamapps\common` (110k files, 675 GB) | 6,907 ms | **273 ms** |

The Steam result is ~27× faster because the old path paid a metadata syscall per file.

### 4.2 Real Steam game names

A small VDF/ACF parser reads `steamapps\appmanifest_*.acf` and maps `installdir` to the
manifest's `name`. Real output now includes `R.E.P.O.`, `Half-Life 2: Episode Two` and
`HELLDIVERS™ 2` instead of folder names. Missing/malformed manifests fall back to the
folder name.

### 4.3 Snapshots

The full tree is serialized with bincode, compressed with zstd and written atomically to
`%LOCALAPPDATA%\DiskManager\snapshots\`. A scan saves automatically; a deletion or custom
group change refreshes the snapshot. On startup, the first overview request restores the
last root instantly. A 110k-file / 675 GB tree is a **1.98 MB** snapshot and restores in
well under a second; `snapshot-overview.png` shows the restored library without a rescan.

### 4.4 Choose another folder from Overview

Auto-restoring a snapshot skips the welcome screen, so the disk card now has a
**Choose folder** action next to **Scan again**. The drive picker remains on the welcome
screen.

## 5. Deliberately not adopted

- **Permanent deletion.** DiskManager stays Recycle-Bin-only by design. If we add it
  later it must go through a protected-path list, an explicit confirmation and a log.
- **egui.** The Tauri UI is the product's differentiator; no reason to switch.
- **Full arena rewrite.** A 56-byte node is attractive for multi-million scans, but the
  current arena is stable, tested and fast enough for the target use. A rewrite is a
  separate, high-risk project.
- **TOML rules.** Valuable for power users; the current contextual classifier and custom
  groups cover the common cases. Add only if users need custom extension/path rules.
- **Permanent delete / dry-run.** See above; a dry-run and actions log could be added
  without permanent deletion.

## 6. Remaining ideas (not required for v2 parity)

1. **Epic/GOG/Ubisoft manifests.** Extend launcher name resolution beyond Steam ACF.
2. **Duplicate finder.** Group files by size + hash with a review-only UI.
3. **Multi-million-entry benchmark.** Validate memory and throughput on a 2M+ file tree.
4. **CSV/JSON export of the largest files.** Useful for reports outside the app.
5. **Scheduled scans.** Local-only snapshot refresh on a user-defined interval.

## 7. Verification

- 65 core tests (including VDF, snapshots, cleanup, apps and Win32 enumeration) and 8 backend tests pass.
- `snapshot-overview.png` proves auto-restore of a 110k-file library.
- `steam-report.json` was regenerated with the fast scanner and real ACF names.
- The release E2E still passes (UI scan, custom group add/remove, two-file multi-select,
  Recycle Bin delete).

See [VERIFICATION.md](VERIFICATION.md) for raw commands and screenshots.
