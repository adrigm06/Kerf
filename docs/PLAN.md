# Kerf — Product & Development Plan

> A fast, local-first Windows disk space explorer with a category treemap, smart folder
> grouping, and safe multi-select cleanup.

Status: **implemented (v1)** · Verified on Windows 11 · see [VERIFICATION.md](VERIFICATION.md)

Delivered: a portable Windows executable (Rust + Tauri 2), a tested scanning/
categorization/grouping core with fast Win32 enumeration, Steam manifest names and
instant snapshots, a full treemap UI, Recycle Bin cleanup, and end-to-end evidence.
An optional, off-by-default AI assistant with OpenCode, OpenAI-compatible and local
provider profiles is documented in [AI.md](AI.md).
The phases below are retained as the original plan and acceptance criteria.

---

## 1. Vision

Kerf answers three questions in one screen:

1. **Where did my space go?** — a color-coded, proportional map of the disk.
2. **What is big and disposable?** — the largest files and folders, with context.
3. **How much do I get back if I delete this?** — a live selection total and a safe
   Recycle Bin workflow.

It must feel instant, stay out of the way, and never put user data at risk.

### Design reference

`PruebaVisual.png` (repository root) defines the visual bar:

- near-black background, generous whitespace, one accent color;
- a large total-size headline with scan context;
- a **category treemap band** where block width is proportional to category size and
  internal blocks are the largest items in that category;
- a compact legend with color dots, names and sizes;
- a largest-files list with file-type icons, category badges, folder path, relative
  modified time and right-aligned tabular sizes;
- a preview/details panel on the right;
- top navigation with task-oriented views (Largest, Folders, Projects, Cleanup, Apps);
- a keyboard-hint footer.

We keep that language and adapt it to Windows (native title bar, Explorer integration,
Recycle Bin).

---

## 2. Product decisions

| Decision | Choice | Why |
| --- | --- | --- |
| Language | Rust 2021 | Fast, safe, small binaries, excellent Windows interop |
| UI shell | **Tauri 2** + WebView2 | Native-quality HTML/CSS design without Electron weight; WebView2 ships with Windows 10/11 |
| Frontend | Vanilla TypeScript + Vite + Canvas | No framework runtime, full control of the treemap canvas, tiny bundle |
| Scan engine | Custom parallel BFS over directories (Rayon) | Control over thread priority, cancellation, progress and memory |
| Persistence | JSON in `%APPDATA%\Kerf\settings.json` | Transparent, portable, easy to debug |
| Deletion | **Recycle Bin default** + opt-in permanent delete (`trash` + safe action layer) | Recoverable by default; permanent requires a typed confirmation |
| Treemap | Squarified layout computed in Rust | Deterministic, testable, keeps the million-node tree out of JS |
| Icons | Custom vector category glyphs | No icon-font dependency; consistent with the color system |

**Why not egui?** A native immediate-mode UI would be lighter at runtime, but matching the
reference's typography, spacing, cards and preview panel is substantially harder. Tauri
keeps the heavy work in Rust while the presentation layer uses the web platform the
reference was designed for. The app remains a single small executable plus the WebView2
runtime already present on modern Windows.

**Why not Electron?** 100+ MB runtime, high idle memory, slower startup. Unnecessary for a
personal tool.

---

## 3. Functional requirements

### FR-1 Scan
- Enumerate fixed and removable drives with label, total, free and used space.
- Scan a whole drive or an arbitrary folder chosen by the user.
- Parallel scanning with configurable worker count (default: half the logical CPUs).
- Worker threads run at **below-normal priority**; optional gentle mode.
- Skip reparse points/junctions to avoid cycles and duplicate accounting.
- Continue on access-denied errors; report the error count.
- Live progress: files, folders, bytes, current path, elapsed time.
- Cancellable at any time; a cancelled scan never replaces the previous snapshot.
- Scan results are kept in Rust; the UI receives compact summaries on demand.

### FR-2 Categorization
- Classify every file by extension plus path context (Windows, AppData, Program Files,
  game libraries, development caches).
- Categories: Video, Audio, Images, Documents, Archives, Development, Applications,
  Games, App Data, AI Models, System, Other.
- Every category has a stable color and glyph used consistently across all views.
- Directory color = dominant category by bytes.
- Category totals, file counts and share of scanned bytes are available to the UI.

### FR-3 Visual map
- **Overview strip**: categories as proportional blocks; each block subdivided by its
  largest files/folders. Hover reveals details; click filters.
- **Full map**: recursive squarified treemap of the focused folder, down to a pixel
  threshold; group roots collapse into one tile when grouping is enabled.
- Breadcrumb navigation, zoom on double-click, up/root controls, group toggle.
- Category filter dims non-matching tiles without changing the layout.
- Hover tooltip with name, path, size, category and share.
- Tiles are rendered on a HiDPI-aware canvas; only visible tiles are sent by Rust
  (hard cap, default 12,000).

### FR-4 Largest files
- Global top-N list (default 500) sorted by logical size.
- Search by file name (Rust-side, case-insensitive), filter by category.
- Columns: icon, name, category, parent folder, modified, size.
- Row actions: select, reveal in Explorer, open containing folder, delete.
- Multi-select with checkboxes and Ctrl/Shift click.
- Live selection summary: item count, bytes that would be freed, share of scan.

### FR-5 Smart folder grouping
- Detect game installations inside known libraries:
  Steam (`steamapps\common`), Epic Games, GOG, EA/Origin, Ubisoft, Xbox, Battle.net,
  Riot Games, Amazon Games, itch.io.
- Detect development projects by markers: `.git`, `Cargo.toml` + `target`,
  `package.json` + `node_modules`, Unity/Unreal layouts, Gradle/Maven/Python projects.
- Never group nested roots twice: keep the outermost match.
- A group is a first-class element in the map (one tile) and in the Groups view.
- User can mark any folder as a custom group; persisted in settings and applied without
  rescanning.
- Group metadata: name, kind, path, size, file count, dominant category.

### FR-6 Deletion & safety
- Selected items are moved to the Recycle Bin by default; permanent deletion is opt-in
  and requires typing `DELETE` in the confirmation dialog.
- Confirmation dialog lists the items (or a summary), total bytes and item count.
- Never allow the scan root itself to be deleted.
- Deduplicate overlapping selections (a folder covers its descendants).
- Per-item failure reporting; successful items are removed from the tree and the freed
  space is reflected immediately.
- "Reveal in Explorer" and "Copy path" for every item.

### FR-7 Settings
- Worker threads, gentle scan mode, grouping default.
- Custom groups (add/remove).
- Last scanned root.
- Settings persist across launches.

### FR-8 Export
- Export the current treemap to a self-contained SVG (documentation, sharing, tests).

---

## 4. Non-functional requirements

| Area | Target |
| --- | --- |
| Scan throughput | 100k+ files/s on SSD with 6 workers; measured 110k files / 675 GB in 273 ms and 19.3k files / 8.8 GB in 70 ms (warm cache) |
| UI | 60 fps while hovering/zooming a 12k-tile map; no layout work on every frame |
| Memory | < 400 MB for a 1M-entry tree including UI payloads |
| Idle CPU | 0% when no scan is running (event-driven UI, polling only while scanning) |
| Startup | < 1.5 s to interactive window |
| Binary | < 15 MB (excluding WebView2) |
| Safety | Recycle Bin default; permanent delete requires typed confirmation; protected paths; root protected |
| Accessibility | Keyboard reachable actions, visible focus, sufficient contrast |
| Privacy | 100% local; no network calls, no telemetry |

---

## 5. Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│ Tauri window (WebView2)                                          │
│  Vanilla TS · CSS design system · Canvas treemap                 │
│  Views: Overview · Files · Folders · Map · Settings              │
└───────────────▲──────────────────────────────┬───────────────────┘
                │ invoke (JSON DTOs)           │ poll status 200 ms
┌───────────────┴──────────────────────────────▼───────────────────┐
│ src-tauri (Rust)                                                 │
│  commands: drives, scan, status, overview, treemap, files,       │
│            groups, node, delete, reveal, export, settings        │
│  AppState: RwLock<Tree> · ScanJob · Settings                     │
└───────────────▲──────────────────────────────────────────────────┘
                │
┌───────────────┴──────────────────────────────────────────────────┐
│ kerf-core (Rust library, no UI)                                  │
│  scanner · model/arena · categories · groups · treemap · export  │
└──────────────────────────────────────────────────────────────────┘
```

### Workspace layout

```
Cargo.toml                 workspace
crates/kerf-core/          library: scanner, model, categories, groups, treemap, svg
crates/kerf-cli/           headless scanner / report / SVG export (verification)
src-tauri/                 Tauri application + commands
src/                       frontend (TypeScript, Vite)
docs/                      plan, architecture, grouping rules, verification
scripts/                   build + smoke test helpers
```

### Data model (Rust)

Flat arena, `u32` ids, parents and children by index:

```rust
Node {
  name: Box<str>,
  parent: Option<NodeId>,
  kind: File | Dir,
  size: u64,            // file: logical size; dir: aggregated subtree bytes
  file_count: u64,      // subtree
  dir_count: u64,       // subtree, excluding self
  children: Vec<NodeId>,// sorted by size desc after finalize
  category: Category,
  modified: Option<SystemTime>,
  dir_path: Option<Box<str>>, // full path only for directories
  group: Option<u32>,   // smart group index for roots
  deleted: bool,
}
```

Why an arena:
- one allocation for the node table, stable ids for the UI and selections;
- reverse-index pass computes aggregate sizes/counts in O(n);
- deleting marks nodes and subtracts ancestor totals without reindexing;
- no recursive ownership tree to drop or serialize.

### Scan algorithm

1. Create root node and a frontier containing it.
2. For each BFS level, scan directories in parallel with Rayon (`par_iter`).
3. Each worker reads entries, skips reparse points, records metadata and returns a small
   `DirScan` result. No shared mutation during I/O.
4. The coordinator appends children to the arena (single-threaded, cheap), assigns ids,
   updates atomic progress counters and queues subdirectories.
5. On completion: aggregate sizes/counts in reverse index order, compute dominant
   categories, sort children by size, detect smart groups, build the top-files index.

Thread priority: the Rayon pool is created with `on_thread_start` calling
`SetThreadPriority(THREAD_PRIORITY_BELOW_NORMAL)` on Windows. I/O is not throttled by
default; gentle mode adds a short sleep between directory batches.

### Treemap algorithm

- Squarified treemap (Bruls, Huizing, van Wijk) over children sorted descending.
- Recursive: each directory's rect is subdivided; group roots stop recursion when
  grouping is enabled.
- Area threshold (default 6 px²) and tile cap (12k) keep payloads and paint work bounded.
- `f64` area math, `f32` output; padding between directory children for readability.
- Deterministic: same inputs produce identical tiles (testable).
- The UI only paints the returned tiles; Rust owns the geometry.

### Selection invariants

- A selection is a set of **roots**: no selected node may be an ancestor of another.
- Selecting a folder removes selected descendants; selecting a descendant of a selected
  folder is ignored (or replaces the folder with an explicit modifier).
- Freed bytes = sum of selected root sizes (never double counted).
- The scan root is never selectable for deletion.

### Deletion flow

```
UI select ids → confirm dialog → invoke delete_items
  → Rust resolves ids to paths, dedupes, protects root
  → trash::delete per path (Recycle Bin)
  → tree.remove_subtree for successes (updates ancestors)
  → returns { freed, deleted, failures }
  → UI clears selection, refreshes map/lists, shows toast
```

---

## 6. UX specification

### Shell
- Native Windows title bar, dark window background.
- Top bar: logo mark, view tabs (Overview, Files, Folders, Map), free-space pill,
  settings button.
- Footer: scan status, keyboard hints, app version.

### Views

**Overview** (reference layout)
- Hero: scanned total, file/folder counts, scan root, elapsed time; drive usage card.
- Category strip with internal top-item blocks; legend below.
- "Largest files" table (top 12) with preview/details panel on the right.
- Smart groups preview card.

**Files**
- Sticky toolbar: search, category filter, sort, result count.
- Virtualized-feeling table (top 500 rows) with selection checkboxes.
- Right details panel for the active row.

**Folders**
- Summary cards (games, projects, custom).
- Group cards with kind badge, size, file count, path, share bar and actions.
- "Mark folder as group" action.

**Map**
- Toolbar: up, root, breadcrumb, group toggle, category filter, export SVG.
- Full-height treemap canvas; hover tooltip; double-click zoom; click select.
- Right panel: hovered/selected details and selection summary.

**Settings**
- Scan threads (auto/1–32), gentle mode, group by default.
- Custom groups list with remove.
- About, data location, safety note.

### Global states
- Empty/welcome: drive cards with usage bars, "Scan a folder".
- Scanning overlay: progress, current path, counts, cancel.
- No results: clear message.
- Error toast: scan/deletion failures with actionable text.

### Keyboard
- `Ctrl+F` focus search · `Esc` clear selection/close dialog
- `Backspace`/`Alt+Up` map up · `F5` rescan · `Delete` open delete confirmation
- `Ctrl+A` select all visible map tiles (capped) · `Ctrl+C` copy path

---

## 7. Phases, deliverables and acceptance criteria

### Phase 0 — Discovery (complete)
- Analyze the reference screenshot, toolchain and environment.
- **Done when:** decisions documented; Rust/Tauri feasibility confirmed.

### Phase 1 — Core foundation & scanner (complete)
- Workspace, core types, arena, parallel scanner, progress, cancellation.
- CLI: scan a path, print summary, top files, categories, errors.
- Unit/integration tests on generated fixtures.
- **Done when:** `cargo test` green; CLI scans a real folder and reports correct totals;
  a 1M-file scan meets the throughput target or has a documented baseline.

### Phase 2 — Intelligence (complete)
- Category classifier + colors + dominant category.
- Smart group detection (libraries, projects, custom paths).
- Top-files index, search, node details.
- **Done when:** fixture tests cover each library and project rule; nested groups are
  deduplicated; category totals equal scanned bytes.

### Phase 3 — Treemap & export (complete)
- Squarified layout, recursion, group collapsing, tile cap, labels.
- SVG export.
- Tests: containment, proportional area, no overlap, determinism, tile cap.
- **Done when:** SVG of a real folder is visually correct; tests green.

### Phase 4 — Tauri shell & IPC (complete)
- Commands, state, scan thread, progress polling, settings persistence.
- Frontend scaffold, design tokens, fonts, icon.
- **Done when:** app builds, scans a folder and shows JSON summaries in the UI.

### Phase 5 — Reference UI (complete)
- Overview, category strip, largest-files table, details/preview, selection bar.
- Empty, scanning, error states.
- **Done when:** screenshot matches the reference's information hierarchy and visual
  quality; selection total updates live.

### Phase 6 — Map, Folders, Settings, deletion (complete)
- Canvas map with zoom/hover/filter, Groups view, custom groups, settings.
- Recycle Bin flow with confirmation and per-item results.
- **Done when:** end-to-end delete of a fixture item works, tree totals update, failures
  are reported; map stays at 60 fps with 12k tiles.

### Phase 7 — Hardening & release (complete)
- Clippy clean, formatting, release build, icon, docs, verification report.
- Smoke test on a real drive with screenshots.
- **Done when:** `scripts/build.ps1` produces a runnable exe; `docs/VERIFICATION.md`
  contains commands, outputs and screenshots; known limitations documented.

---

## 8. Risks & mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Access denied / locked files | Incomplete totals | Continue, count errors, surface them; run as normal user (no admin prompt) |
| Reparse loops | Infinite scan | Skip reparse points; test junction fixture |
| Huge trees / memory | UI stalls | Arena + u32 ids, compact DTOs, tile cap, Rust-side search |
| Slow HDD random I/O | Long scans | BFS per level, configurable threads, cancellation, progress |
| WebView2 missing | App won't start | Document requirement; Tauri installer can bootstrap it in future |
| Accidental deletion | Data loss | Recycle Bin default, typed `DELETE` for permanent, protected paths, dry-run, actions log, root protection |
| Path case/Unicode | Wrong grouping/deletion | Windows case-insensitive comparisons, canonical paths, OsString where needed |
| Antivirus interference | Slow/failed scan | No elevated privileges, standard APIs, retry-free error reporting |

---

## 9. Future roadmap

- **Cleanup tab** (temp/shader caches, old installers, stale dev caches) with risk levels.
- **Apps tab** backed by the Windows uninstall registry, matched to scanned folders.
- Allocated size (`GetCompressedFileSizeW`), hard-link dedup and cloud placeholders.
- Protected-path list, dry-run and an actions log (still Recycle-Bin-only by default).
- MFT/USN fast scan mode (admin) for near-instant NTFS enumeration.
- Duplicate finder (size + partial hash + full hash).
- File previews for video/PDF and shell icon extraction.
- Scheduled scans with history and growth deltas.
- Multi-drive comparison and "move to another drive" suggestions.
- Localization (Spanish/English).

---

## 10. Definition of done

- Documented plan and architecture in the repository.
- Working Windows executable with the reference-inspired UI.
- Real scan of at least one drive/folder; category totals verified against CLI.
- Smart groups detected on real Steam/Epic/project folders.
- Multi-select shows live freed bytes; Recycle Bin deletion verified on a fixture.
- Tests, clippy and release build pass; verification evidence is present in the repository.
