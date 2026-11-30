# Disk Manager

**See where your space went — and get it back.**

Disk Manager is a fast, local-first Windows disk space explorer. It scans a drive or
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
- **Largest files** — searchable, filterable, sortable; reveal in Explorer or open.
- **Multi-select cleanup** — checkbox/Ctrl selection, live freed-space total, Recycle Bin
  deletion with per-item results and root protection.
- **Fast and quiet** — parallel scanner, below-normal priority workers, cancellable,
  no idle CPU, compact IPC payloads and a 12k-tile cap.
- **Optional AI assistant** — off by default; pick OpenCode, an OpenAI-compatible provider,
  the OpenAI Responses API or a local Ollama/LM Studio server to explain an item or assess
  removal, using file metadata only.
- **Local by default** — settings in `%APPDATA%\DiskManager`; no background network calls.
  The optional AI assistant contacts only the selected provider, on explicit actions.

## Screenshots

![Disk Manager overview](docs/screenshots/demo-overview.png)

*Overview: category treemap, legend, largest files and smart groups (demo data).*

| | |
| --- | --- |
| ![Full treemap](docs/screenshots/demo-map.png) | ![Smart groups](docs/screenshots/demo-folders.png) |

The same UI running against the real Rust backend (release build, disposable fixture) is
shown in [docs/VERIFICATION.md](docs/VERIFICATION.md#7-screenshots). Screenshots live in
`docs/screenshots/`.

## Verified

- **63** core tests and **38** backend tests pass (`cargo test --workspace`).
- The release executable was driven end-to-end through WebView2 DevTools: UI scan, custom
  group add/remove, two-file multi-select (8 MB to free), delete confirmation, Recycle Bin
  move, file count 6 → 4. See [docs/VERIFICATION.md](docs/VERIFICATION.md).
- Real scans: 19,339 files / 8.8 GB in 175 ms (System32, warm cache); 110,052 files /
  675 GB in 6.9 s with 27 Steam games detected; a real 16.2 GB projects folder collapsed
  into 3 project tiles.
- Release size: **7.33 MB** with the AI assistant (5.32 MB before it), plus the system
  WebView2 runtime.
- `cargo fmt --check` and `cargo clippy --workspace --all-targets` are clean.

## Requirements

- Windows 10/11 x64
- WebView2 runtime (preinstalled on current Windows; the installer can bootstrap it)
- For development: Rust 1.92+, Node.js 20+, Visual Studio Build Tools (C++)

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

The executable is written to `target\release\disk-manager.exe` and copied to
`release\DiskManager.exe` (portable, ~7.3 MB). It needs the WebView2 runtime, which is
preinstalled on current Windows 10/11.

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
cargo run -p disk-cli -- scan "C:\Users\me" --top 30
cargo run -p disk-cli -- scan "D:\" --json --svg map.svg
cargo run -p disk-cli -- scan "F:\Projects" --threads 8 --gentle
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

- Deletions go to the **Recycle Bin**; Disk Manager does not permanently delete files.
- The scan root can never be selected or deleted.
- Overlapping selections are deduplicated; a folder covers its descendants.
- Paths are resolved from the scanned tree and re-checked against the root in Rust.
- Reparse points/junctions are skipped, so a scan cannot escape the selected folder.

## AI assistant

The optional AI assistant explains a file or folder and gives removal advice. It is off by
default and works with provider profiles: OpenCode (pay-as-you-go or Go), an
OpenAI-compatible API such as OpenAI, OpenRouter, DeepSeek, Groq, Mistral or xAI, the OpenAI
Responses API, or a local Ollama/LM Studio server. Hosted keys are stored per provider in
Windows Credential Manager; local providers need no key. Only file metadata is sent — never
file contents — and only to the selected provider when you ask. Local risk rules are
authoritative: the AI can raise a risk level but never lower it, and the app still only moves
items to the Recycle Bin. See [docs/AI.md](docs/AI.md).

## Architecture

- [docs/PLAN.md](docs/PLAN.md) — product and phased development plan.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — modules, data model, algorithms, safety.
- [docs/GROUPING.md](docs/GROUPING.md) — every smart-group rule and how to add one.
- [docs/AI.md](docs/AI.md) — optional AI assistant: setup, privacy and safety model.
- [docs/API.md](docs/API.md) — UI ⇄ backend contract.
- [docs/VERIFICATION.md](docs/VERIFICATION.md) — commands, test output and screenshots.

## Project layout

```
crates/disk-core/     scanner, arena, categories, groups, treemap, SVG
crates/disk-cli/      headless report + SVG export
src-tauri/            Tauri commands, state, settings, Recycle Bin, AI client
src/                  TypeScript UI (Overview, Files, Folders, Map, Settings)
docs/                 plan, architecture, grouping, AI, API, verification
scripts/              build and smoke test
```

## Known limitations

- Logical file sizes (not allocated/compressed size).
- Reparse points are skipped rather than followed.
- Recycle Bin availability depends on the volume (network shares may reject it).
- Very large scans (multi-million entries) use proportional RAM.
- AI answers are metadata-only guesses and can be wrong; they are advisory, not a safety
  guarantee.
- The AI assistant has no streaming, chat history, tool calling or bundled model; local
  models need a separate Ollama/LM Studio server. The Codex/Responses provider requires an
  OpenAI API key (ChatGPT subscription sign-in is not supported), free-tier OpenCode models
  only work inside OpenCode, and usage is billed by the selected provider.
- The Recycle Bin is finite; moving items does not guarantee immediate space reclamation.
- The portable executable is unsigned; Windows SmartScreen may show a warning on first run.
- No permanent-delete mode by design.

## License

MIT. See [LICENSE](LICENSE).
