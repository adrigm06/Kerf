# Kerf

**See where your space went — and get it back.**

Kerf is a fast, local-first Windows disk space explorer. It scans a drive or
folder, colors every byte by category, turns game and project folders into single
elements, and lets you multi-select files with a live "space to free" total before moving
them to the Recycle Bin.

Built with Rust + Tauri 2 + a hand-written TypeScript/Canvas frontend. No Electron, no
telemetry, no background service.

---

## Highlights

- **Category treemap** — proportional blocks for Video, Images, Development, App Data,
  AI Models, Applications, Games and more, with the largest items inside each block.
- **Full recursive map** — squarified treemap of any folder, with zoom, breadcrumbs,
  hover details, category dimming and group collapsing.
- **Smart groups** — Steam/Epic/GOG/EA/Ubisoft/Xbox/Battle.net libraries, plus Rust,
  Node, Unity, Unreal, Gradle, Maven, Python and Go projects. Mark any folder as a group.
- **User rules** — optional TOML overrides for categories, groups, protected paths and
  cleanup, editable in `%APPDATA%\Kerf\rules`.
- **Largest files** — searchable, filterable, sortable; reveal in Explorer or open.
- **Multi-select cleanup** — checkbox/Ctrl selection, live freed-space total, Recycle Bin
  by default, and opt-in permanent deletion with a typed `DELETE` confirmation.
- **Cleanup suggestions** - temp folders, shader caches, browser caches, old installers
  and stale development caches, with risk levels and manual selection.
- **Installed apps** - uninstall-registry entries matched to the scan, with real sizes and a
  confirmed vendor uninstall command.
- **Spanish and English** - Spanish by default, with an immediate language switch in Settings
  that persists across launches.
- **Optional AI assistant** - off by default; pick OpenCode, an OpenAI-compatible provider,
  the OpenAI Responses API or a local Ollama/LM Studio server to explain an item or assess
  removal, using file metadata only.
- **Disk health** - real NVMe/SATA SMART status, temperature, life remaining, power-on hours,
  media errors and a full attribute table, with clear "unknown" states.
- **Safe actions** - protected paths, dry-run mode and an append-only actions log.
- **Real sizes** — logical or allocated/compressed bytes, hard-link deduplication and
  cloud placeholders counted as zero local bytes.
- **Fast and quiet** — `FindFirstFileExW` enumeration (no metadata syscall per file),
  parallel workers at below-normal priority, cancellable, no idle CPU, compact IPC
  payloads and a 12k-tile cap.
- **Instant reopen** — every scan is saved as a compressed snapshot; the last snapshot is
  restored on startup without touching the disk.
- **Real Steam names** — `appmanifest_*.acf` supplies names like `R.E.P.O.` or
  `HELLDIVERS™ 2` instead of folder names.
- **Local by default** - settings in `%APPDATA%\Kerf`, snapshots in
  `%LOCALAPPDATA%\Kerf`, no background network calls. The optional AI assistant contacts
  only the selected provider, on explicit actions.

## Screenshots

![Kerf overview](docs/screenshots/demo-overview.png)

*Overview: category treemap, legend, largest files and smart groups (demo data).*

| | |
| --- | --- |
| ![Full treemap](docs/screenshots/demo-map.png) | ![Smart groups](docs/screenshots/demo-folders.png) |

The same UI running against the real Rust backend (release build, disposable fixture) is
shown in [docs/VERIFICATION.md](docs/VERIFICATION.md#7-screenshots). Screenshots live in
`docs/screenshots/`.

A real 110k-file Steam library restored from a 1.98 MB snapshot (no rescan):
[snapshot-overview.png](docs/screenshots/snapshot-overview.png).

## Verified

- **100** core tests and **38** backend tests pass (`cargo test --workspace`).
- The release executable was driven end-to-end through WebView2 DevTools: UI scan, custom
  group add/remove, two-file multi-select (8 MB to free), delete confirmation, Recycle Bin
  move, file count 7 → 5, plus cleanup/apps views, the real disk-health card and SMART modal,
  and a live Spanish/English switch. See [docs/VERIFICATION.md](docs/VERIFICATION.md).
- Real scans: 19,341 files / 8.78 GB in **70 ms** (System32, warm cache); 110,052 files /
  675 GB in **273 ms** with 27 Steam games detected; a real 20 GB projects folder
  collapsed into 4 project tiles.
- A 110k-file / 675 GB tree is a **1.98 MB** snapshot and restores on startup without a
  rescan (`docs/screenshots/snapshot-overview.png`).
- Release size: **8.94 MB** (plus the system WebView2 runtime).
- `cargo fmt --check` and `cargo clippy --workspace --all-targets` are clean.

## Requirements

- Windows 10/11 x64
- WebView2 runtime (preinstalled on current Windows; the installer can bootstrap it)
- For development: Rust 1.82+, Node.js 20+, Visual Studio Build Tools (C++)

## Build

```powershell
# from the repository root
npm install
npm run build
npx tauri build --no-bundle
```

or:

```powershell
.\scripts\build.ps1
```

The executable is written to `target\release\kerf.exe` and copied to
`release\Kerf.exe` (portable, ~7.46 MB). If an older instance is running and the
file is locked, the build writes `release\Kerf-new.exe` instead. It needs the
WebView2 runtime, which is preinstalled on current Windows 10/11.

### Development

```powershell
npm run dev            # frontend only, demo data, http://localhost:1420
npm run tauri dev      # full app with the Rust backend
```

The frontend runs in **demo mode** when it is opened in a normal browser (no Tauri
runtime): realistic mock data, working selection, zoom and deletion simulation.

### Headless CLI

Useful for verification, scripting and generating maps without the GUI:

```powershell
cargo run -p kerf-cli -- scan "C:\Users\me" --top 30
cargo run -p kerf-cli -- scan "D:\" --json --svg map.svg
cargo run -p kerf-cli -- scan "F:\Projects" --threads 8 --gentle
```

## Usage

1. Launch the app. Pick a drive or **Choose a folder**.
2. Watch live progress; cancel at any time.
3. Explore:
   - **Overview**: category strip, legend, largest files, details.
   - **Files**: search and filter the largest files.
   - **Folders**: detected games/projects; mark a custom group.
   - **Map**: full treemap; double-click to zoom, click to select.
4. Select items (checkbox, click, Ctrl+click). The selection bar shows the exact bytes
   that would be freed.
5. **Move to Recycle Bin** after confirmation. Successful items disappear and totals
   update immediately; failures are reported per item.

### Keyboard

| Key | Action |
| --- | --- |
| `Ctrl+F` | focus search |
| `Esc` | clear selection / close dialog |
| `F5` | rescan |
| `Delete` | delete confirmation |
| `Backspace` / `Alt+Up` | map: go up |
| `Ctrl+A` | select visible map tiles |
| `Ctrl+C` | copy the active path |

## Safety

- Deletions default to the **Recycle Bin** and can be restored.
- **Permanent delete** is opt-in, requires typing `DELETE`, and is blocked for protected
  paths and the scan root.
- **Dry run** simulates a batch without touching disk; every attempt is appended to
  `%LOCALAPPDATA%\Kerf\actions.log`.
- Overlapping selections are deduplicated; a folder covers its descendants.
- Paths are resolved from the scanned tree and re-checked against the root and protection
  rules in Rust.
- Reparse points/junctions are skipped, so a scan cannot escape the selected folder.

## Architecture

- [docs/PLAN.md](docs/PLAN.md) — product and phased development plan.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — modules, data model, algorithms, safety.
- [docs/COMPARISON.md](docs/COMPARISON.md) — DiskMap vs Kerf and adopted ideas.
- [docs/GROUPING.md](docs/GROUPING.md) — every smart-group rule and how to add one.
- [docs/API.md](docs/API.md) — UI ⇄ backend contract.
- [docs/VERIFICATION.md](docs/VERIFICATION.md) — commands, test output and screenshots.

## Project layout

```
crates/kerf-core/     scanner, arena, categories, groups, treemap, SVG
crates/kerf-cli/      headless report + SVG export
src-tauri/            Tauri commands, state, settings, Recycle Bin, optional AI client
src/                  TypeScript UI (Overview, Files, Folders, Map, Cleanup, Apps, Settings)
docs/                 plan, architecture, grouping, AI, API, verification
scripts/              build and smoke test
```

## Known limitations

- Logical file sizes by default; allocated/compressed sizes are a scan-time setting.
- Reparse points are skipped rather than followed.
- Recycle Bin availability depends on the volume (network shares may reject it).
- Very large scans (multi-million entries) use proportional RAM.
- Snapshots are per-root and are not pruned automatically.
- The portable executable is unsigned; Windows SmartScreen may show a warning on first run.
- Permanent delete is irreversible; use the dry-run switch to preview a batch first.
- AI answers are metadata-only guesses and can be wrong; they are advisory, not a safety
  guarantee. Chat history, streaming, tool calling and bundled models are not included.
  Local models need a separate Ollama/LM Studio server, and usage is billed by the selected
  provider.

## License

MIT. See [LICENSE](LICENSE).
