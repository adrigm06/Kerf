<p align="center">
  <img src="public/favicon.svg" width="96" alt="Kerf logo">
</p>

<h1 align="center">Kerf</h1>

<p align="center"><strong>See where your space went â€” and get it back.</strong></p>

<p align="center">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6?logo=windows&logoColor=white">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-2021-DEA584?logo=rust&logoColor=white">
  <img alt="Tauri" src="https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white">
  <img alt="Tests" src="https://img.shields.io/badge/tests-173%20passing-3FB950">
  <img alt="Binary size" src="https://img.shields.io/badge/binary-9.08%20MB-58A6FF">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-3FB950">
</p>

<p align="center">
  <img src="docs/screenshots/demo-overview.png" alt="Kerf overview: category treemap, largest files and smart groups">
</p>

Kerf is a fast, local-first disk space explorer for Windows. It scans a drive or a folder,
colors every byte by category, folds game and project folders into single elements, and lets
you multi-select files with a live **space to free** total before moving them to the Recycle
Bin.

Built with **Rust + Tauri 2** and a hand-written **TypeScript/Canvas** frontend. No Electron,
no telemetry, no background service. The only request Kerf makes on its own is an optional,
once-a-day check for a newer release on GitHub.

---

## Table of contents

- [Why Kerf](#why-kerf)
- [Features](#features)
- [Screenshots](#screenshots)
- [Install](#install)
- [Usage](#usage)
- [Headless CLI](#headless-cli)
- [Safety model](#safety-model)
- [Architecture](#architecture)
- [Performance](#performance)
- [Development](#development)
- [Documentation](#documentation)
- [Known limitations](#known-limitations)
- [License](#license)

---

## Why Kerf

Most disk analyzers tell you *what* is big. Kerf tries to answer the question you actually
have: **what is this, can I delete it, and how much would I get back?**

- **Category-aware.** Video, Images, Development, App Data, AI Models, Games, Applications â€”
  the map is colored by meaning, not just by folder.
- **Group-aware.** A Steam library is not 90,000 loose files; it is 27 named games. A
  `node_modules` graveyard is not a mystery; it is a project you can recognize.
- **Action-oriented.** Selection shows the exact bytes that would be freed. Cleanup
  suggestions come with risk levels. Deletion goes to the Recycle Bin by default.
- **Honest numbers.** Allocated/compressed sizes, hard-link deduplication and cloud
  placeholders counted as zero local bytes.

## Features

### Explore

| | |
| --- | --- |
| **Category treemap** | Proportional blocks for Video, Images, Development, App Data, AI Models, Applications, Games and more, with the largest items inside each block. |
| **Full recursive map** | Squarified treemap of any folder with zoom, breadcrumbs, hover details, category dimming and group collapsing. |
| **Largest files** | Searchable, filterable and sortable; reveal in Explorer or open. |
| **Folders view** | Detected games and projects, plus custom groups. |
| **Scan changes** | The previous snapshot is kept next to the current one: Overview shows what grew, what shrank and what disappeared since last time. |
| **Instant reopen** | Every scan is saved as a compressed snapshot; the last one is restored on startup without touching the disk. |

### Understand

| | |
| --- | --- |
| **Smart groups** | Steam, Epic, GOG, EA, Ubisoft, Xbox and Battle.net libraries; Rust, Node, Unity, Unreal, Gradle, Maven, Python and Go projects. Mark any folder as a group. |
| **Real Steam names** | `appmanifest_*.acf` supplies names like `R.E.P.O.` or `HELLDIVERSâ„¢ 2` instead of folder names. |
| **User rules** | Optional TOML overrides for categories, groups, protected paths and cleanup, editable in `%APPDATA%\Kerf\rules`. |
| **Disk health** | Real NVMe/SATA SMART status, temperature, life remaining, power-on hours, media errors and a full attribute table, with clear "unknown" states. |
| **Installed apps** | Uninstall-registry entries matched to the scan, with real sizes and a confirmed vendor uninstall command. |

### Clean up

| | |
| --- | --- |
| **Multi-select cleanup** | Checkbox or Ctrl selection, live freed-space total, per-item delete progress, overlapping selections deduplicated. |
| **Duplicate finder** | Size buckets, a head/tail hash and BLAKE3. Hard links are collapsed, the oldest copy is kept by choice, and deletion uses the normal Recycle Bin flow. |
| **Cleanup suggestions** | Temp folders, shader caches, browser caches, old installers and stale development caches, each with a risk level and manual selection. |
| **Safe actions** | Protected paths, dry-run mode and an append-only actions log. |
| **Optional AI assistant** | Off by default. Pick OpenCode, an OpenAI-compatible provider, the OpenAI Responses API or a local Ollama/LM Studio server to explain an item or assess removal, using file metadata only. |

### Everywhere

**Spanish and English** â€” Spanish by default, with an immediate language switch in Settings
that persists across launches. **Fast and quiet** â€” `FindFirstFileExW` enumeration, parallel
workers at below-normal priority, cancellable, no idle CPU, compact IPC payloads and a
12k-tile cap. **Change drive at any time** from the Overview card, drop a folder on the
window, or enable the optional "Analyze with Kerf" entry in the Explorer context menu.

## Screenshots

| Map | Smart groups |
| --- | --- |
| ![Full treemap](docs/screenshots/demo-map.png) | ![Smart groups](docs/screenshots/demo-folders.png) |

| Cleanup | Apps |
| --- | --- |
| ![Cleanup suggestions](docs/screenshots/demo-cleanup.png) | ![Installed apps](docs/screenshots/demo-apps.png) |

| Scan changes | Duplicate finder |
| --- | --- |
| ![Scan changes](docs/screenshots/demo-changes.png) | ![Duplicate finder](docs/screenshots/demo-duplicates.png) |

| Settings | Disk health |
| --- | --- |
| ![Settings](docs/screenshots/demo-settings.png) | ![Disk health](docs/screenshots/demo-health.png) |

The same UI running against the real Rust backend (release build, disposable fixture) is
shown in [docs/VERIFICATION.md](docs/VERIFICATION.md#7-screenshots). All screenshots live in
`docs/screenshots/`.

A real 110k-file Steam library restored from a 1.98 MB snapshot, no rescan:
[snapshot-overview.png](docs/screenshots/snapshot-overview.png).

## Install

Kerf is a portable Windows executable â€” no installer, no admin rights, no services.

1. Download `Kerf.exe` from the [latest release](https://github.com/adrigm06/Kerf/releases/latest).
2. Run it â€” no install step â€” and pick a drive or **Choose a folder**.

Prefer to build it yourself? See [Development](#development), then:

```powershell
.\scripts\build.ps1
.\release\Kerf.exe
```

**Requirements:** Windows 10/11 x64 and the WebView2 runtime (preinstalled on current
Windows).

Each release ships with a `Kerf.exe.sha256` file. To verify the download:

```powershell
Get-FileHash .\Kerf.exe -Algorithm SHA256
Get-Content .\Kerf.exe.sha256
```

> The executable is unsigned, so Windows SmartScreen may show *"Windows protected your PC"*
> on first run. Choose **More info â†’ Run anyway**, or unblock the file with
> `Unblock-File .\Kerf.exe`. The checksum above confirms the binary was not altered.

## Usage

1. Launch the app and pick a drive or **Choose a folder**.
2. Watch live progress; cancel at any time.
3. Explore:
   - **Overview** â€” category strip, legend, largest files, details.
   - **Files** â€” search and filter the largest files.
   - **Folders** â€” detected games/projects; mark a custom group.
   - **Map** â€” full treemap; double-click to zoom, click to select.
   - **Cleanup** â€” suggestions with risk levels.
   - **Apps** â€” installed applications and their real footprint.
4. Select items (checkbox, click, Ctrl+click). The selection bar shows the exact bytes that
   would be freed.
5. **Move to Recycle Bin** after confirmation. Successful items disappear and totals update
   immediately; failures are reported per item.
6. To analyze something else, use **Change drive** in the Overview card, drag a folder onto
   the window, or right-click a folder in Explorer when the integration is enabled.

### Keyboard

| Key | Action |
| --- | --- |
| `Ctrl+F` | Focus search |
| `Esc` | Clear selection / close dialog |
| `F5` | Rescan |
| `Delete` | Delete confirmation |
| `Backspace` / `Alt+Up` | Map: go up |
| `Ctrl+A` | Select visible map tiles |
| `Ctrl+C` | Copy the active path |

## Headless CLI

The same core, without the GUI â€” useful for verification, scripting and generating maps.

```powershell
cargo run -p kerf-cli -- scan "C:\Users\me" --top 30
cargo run -p kerf-cli -- scan "D:\" --json --svg map.svg
cargo run -p kerf-cli -- scan "F:\Projects" --threads 8 --gentle
```

## Safety model

Deleting the wrong folder is the failure mode that matters, so Kerf is deliberately
conservative:

- Deletions default to the **Recycle Bin** and can be restored.
- **Permanent delete** is opt-in, requires typing `DELETE`, and is blocked for protected
  paths and the scan root.
- **Dry run** simulates a batch without touching disk; every attempt is appended to
  `%LOCALAPPDATA%\Kerf\actions.log`.
- Overlapping selections are deduplicated; a folder covers its descendants.
- Paths are resolved from the scanned tree and re-checked against the root and protection
  rules in Rust.
- Reparse points and junctions are skipped, so a scan cannot escape the selected folder.

## Architecture

```
WebView2 window
  index.html -> src/main.ts -> views/*.ts, map.ts
  CSS design tokens Â· Canvas treemap Â· DOM lists
        | invoke (JSON)                  ^ poll every 250 ms
        v                                |
src-tauri â€” Rust, single process
  commands.rs   DTO boundary, validation, Explorer / Recycle Bin
  state.rs      RwLock<Tree>, scan job, settings
  lib.rs        command registration
        | library calls
        v
crates/kerf-core â€” no UI dependencies
  scan Â· model Â· categories Â· rules Â· groups Â· treemap
  snapshots Â· actions Â· disk health
        |
        v
crates/kerf-cli â€” headless JSON report + SVG export
```

| Crate / path | Responsibility |
| --- | --- |
| `crates/kerf-core` | Parallel scanner, arena, categories, rules, smart groups, treemap layout, snapshots, actions, SMART parsing. No UI dependencies. |
| `crates/kerf-cli` | Headless scan, JSON report and self-contained SVG export. |
| `src-tauri` | Tauri commands, state, settings, Explorer/Recycle Bin integration, optional AI client. |
| `src` | TypeScript UI: Overview, Files, Folders, Map, Cleanup, Apps, Settings. |
| `docs` | Plan, architecture, grouping, API, AI, verification. |
| `scripts` | Build, smoke, end-to-end and window-capture helpers. |

The core holds every entry in one `Vec<Node>` arena with stable `u32` ids, so selection
survives refreshes and deletions never reindex the tree. The Tauri layer is a thin adapter
that validates ids and paths and exposes compact JSON DTOs.

## Performance

Measured on real folders, release build, warm cache:

| Scenario | Result |
| --- | --- |
| Windows `System32` | 19,341 files / 8.78 GB in **70 ms** |
| Real Steam library | 110,052 files / 675 GB in **273 ms**, 27 games detected |
| Projects folder | 20 GB collapsed into 4 project tiles |
| Snapshot | 110k files / 675 GB â†’ **1.98 MB**, restored without rescan |
| Release binary | **9.02 MB** (plus the system WebView2 runtime) |

Scanning uses `FindFirstFileExW` (no per-file metadata syscall), parallel workers at
below-normal priority, and a bounded UI payload capped at 12k treemap tiles.

## Development

**Requirements:** Rust 1.92+, Node.js 20+, Visual Studio Build Tools (C++), WebView2.

```powershell
npm install
npm run build
npx tauri build --no-bundle
```

or simply:

```powershell
.\scripts\build.ps1
```

The executable is written to `target\release\kerf.exe` and copied to `release\Kerf.exe`.
If an older instance is running and the file is locked, the build writes
`release\Kerf-new.exe` instead.

### Run

```powershell
npm run dev            # frontend only, demo data, http://localhost:1420
npm run tauri dev      # full app with the Rust backend
```

The frontend runs in **demo mode** when opened in a normal browser: realistic mock data,
working selection, zoom and deletion simulation.

### Verify

```powershell
cargo fmt --all -- --check
cargo clippy --workspace --all-targets
cargo test --workspace
npm run build

.\scripts\smoke.ps1
.\scripts\e2e.ps1 -Release
```

**173 tests pass** (119 core + 54 backend), covering classification, aggregation, rules,
grouping, snapshots, scan changes, duplicate detection, the deletion planner, protection
rules, release version comparison and the local risk engine. The release executable is also
driven end-to-end through WebView2 DevTools. Evidence:
[docs/VERIFICATION.md](docs/VERIFICATION.md).

### Continuous integration

Every push to `main` and every pull request runs the same checks on
`.github/workflows/ci.yml`: formatting, Clippy with warnings denied, the full test suite and
the frontend build.

Pushing a `v*` tag runs `.github/workflows/release.yml`: it builds the portable executable,
computes the SHA-256, publishes both under Releases and downloads the uploaded asset back to
verify the checksum. Release notes are read from `docs/releases/<tag>.md`, so they are
reviewed in the repository before tagging.

## Documentation

| Document | Contents |
| --- | --- |
| [PLAN-V2.md](docs/PLAN-V2.md) | v2 scope and commit order, the source of truth for planned work. |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | Modules, data model, algorithms, safety. |
| [GROUPING.md](docs/GROUPING.md) | Every smart-group rule and how to add one. |
| [API.md](docs/API.md) | UI â‡„ backend contract. |
| [AI.md](docs/AI.md) | Providers, privacy and limits of the AI assistant. |
| [COMPARISON.md](docs/COMPARISON.md) | DiskMap vs Kerf and adopted ideas. |
| [VERIFICATION.md](docs/VERIFICATION.md) | Commands, raw test output and screenshots. |

## Known limitations

- Logical file sizes by default; allocated/compressed sizes are a scan-time setting.
- Reparse points are skipped rather than followed.
- Recycle Bin availability depends on the volume (network shares may reject it).
- Very large scans (multi-million entries) use proportional RAM.
- Snapshots are per-root and are not pruned automatically.
- The portable executable is unsigned; Windows SmartScreen may warn on first run.
- Permanent delete is irreversible â€” use the dry-run switch to preview a batch first.
- AI answers are metadata-only guesses and can be wrong. They are advisory, not a safety
  guarantee. Chat history, streaming, tool calling and bundled models are not included;
  local models need a separate Ollama/LM Studio server.

## Contributing

Issues and pull requests are welcome. Keep the core UI-free, add tests with every parser or
rule change, and run the checks above before opening a PR.

## License

MIT. See [LICENSE](LICENSE).
