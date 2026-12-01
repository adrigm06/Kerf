# Architecture

## 1. Shape of the system

```
┌─────────────────────────────────────────────────────────────────────┐
│ WebView2 (Tauri window)                                             │
│  index.html · src/main.ts · src/views/*.ts · src/map.ts             │
│  CSS design tokens · Canvas treemap · DOM lists                     │
└───────────────▲─────────────────────────────────┬───────────────────┘
                │ invoke (JSON)                   │ poll every 250 ms
┌───────────────┴─────────────────────────────────▼───────────────────┐
│ src-tauri (Rust, single process)                                    │
│  commands.rs  DTO boundary, validation, Explorer/Recycle Bin        │
│  state.rs     RwLock<Tree>, ScanJob, Settings                       │
│  lib.rs       command registration                                  │
└───────────────▲─────────────────────────────────────────────────────┘
                │ library calls
┌───────────────┴─────────────────────────────────────────────────────┐
│ crates/kerf-core                                                    │
│  scan.rs       parallel BFS scanner, progress, cancellation          │
│  scan_win.rs   FindFirstFileExW fast directory enumeration          │
│  model.rs      arena, aggregation, paths, removal                    │
│  category.rs   extension + path-context classifier                   │
│  rules.rs      user TOML overrides (categories/groups/protected)     │
│  cleanup.rs    conservative cleanup suggestions from rules            │
│  apps.rs       installed apps from the uninstall registry             │
│  disk_health.rs NVMe/ATA SMART parsing and health evaluation         │
│  disk_health_win.rs volume mapping and SMART IOCTLs                  │
│  groups.rs     game libraries, project markers, custom groups        │
│  actions.rs    protected paths, trash/permanent delete, dry-run, log │
│  vdf.rs        Steam library/appmanifest parser                      │
│  snapshot.rs   bincode + zstd snapshot persistence                   │
│  treemap.rs    squarified recursive layout                           │
│  export.rs     self-contained SVG                                    │
│  format.rs     bytes / counts / durations / dates                    │
│  update.rs     release tag parsing and version comparison            │
└─────────────────────────────────────────────────────────────────────┘
```

The core crate has no UI, Tauri or platform-specific UI dependency. It is exercised by
`kerf-cli` and by unit/integration tests. The Tauri layer is a thin adapter: it owns the
tree, validates ids and paths, and exposes JSON DTOs.

## 2. Tree arena

All entries live in one `Vec<Node>`. A node is 80–100 bytes plus its name; a million
entries fit comfortably in a few hundred MB.

```rust
Node {
  name: Box<str>,
  parent: Option<u32>,
  kind: File | Dir,
  size: u64,            // file: logical bytes; dir: aggregate
  file_count: u64,      // subtree
  dir_count: u64,       // subtree, excluding self
  children: Vec<u32>,   // sorted by size desc after finalize
  category: Category,
  modified: Option<SystemTime>,
  dir_path: Option<Box<str>>, // only for directories
  group: Option<u32>,
  deleted: bool,
}
```

Why this shape:

- **Stable ids**: the UI can keep selection and focus across refreshes and deletions.
- **No reindexing on delete**: nodes are marked `deleted`; ancestors are decremented and
  the parent's child list is filtered. The map/lists ignore deleted nodes.
- **Cheap aggregation**: the scanner always appends a directory before its contents, so
  reverse index order is a valid post-order. One pass sums sizes/counts.
- **Full paths only for directories**: file paths are reconstructed from the parent,
  saving ~60 bytes per file.
- **Sorting once**: children are sorted after aggregation, so the treemap and lists get
  descending weights for free.

### Aggregation invariants

For every live node:

- `file.size == metadata.len()`
- `dir.size == sum(child.size)`
- `dir.file_count == sum(child.file_count)`
- `dir.dir_count == number of direct child dirs + sum(child.dir_count)`
- `root.size == sum of all live file sizes`
- `category_stats().sum(bytes) == root.size` (game groups recolor files, not resize them)

`Tree::finalize()` establishes them; `Tree::remove_subtree()` preserves them.

## 3. Scanner

`scan(root, options, progress)`:

1. Resolve the root, verify it is a directory, create the root node.
2. Build a Rayon pool with `threads` workers. `start_handler` lowers each worker to
   `THREAD_PRIORITY_BELOW_NORMAL` on Windows.
3. BFS levels. For each level, scan directories in parallel; each worker returns a
   `DirScan { id, context, entries }`. No shared mutable tree during I/O.
4. On Windows, `scan_win::list_directory` enumerates with `FindFirstFileExW`
   (`FIND_FIRST_EX_LARGE_FETCH`, `FindExInfoBasic`) and reads name, attributes, size and
   mtime from the find data. There is no `metadata()` syscall per file. Non-Windows uses
   the `read_dir` fallback.
5. The coordinator appends files/dirs, updates progress atomics, queues subdirectories.
6. Skip reparse points (`FILE_ATTRIBUTE_REPARSE_POINT`), count them in `skipped`; cloud
   placeholders (`OFFLINE`/`RECALL_ON_DATA_ACCESS`) count as 0 local bytes.
7. Count unreadable directories/files in `errors` and continue.
8. After the frontier is empty: aggregate, recompute directory categories, sort children,
   build the top-1000 file cache.

### Size measurement

`ScanOptions.measure` selects `Logical` (default) or `Allocated` bytes. Allocated mode
rounds small files to the volume cluster and asks `GetCompressedFileSizeW` for files above
1 MiB. Hard links are deduplicated through the Win32 file identity for files ≥ 8 MiB;
cloud placeholders count as 0 local bytes. The chosen mode is stored in the tree/snapshot
and shown in the UI. A rescan is required to switch modes.

Progress is lock-free except for the current path (`Mutex<String>`, `try_lock` so a busy
UI never stalls the scanner). Cancellation is an `AtomicBool` checked per level and every
64 entries.

Gentle mode adds a 1 ms sleep every 128 scanned directories and keeps below-normal
priority. It is intended for spinning disks or when the user is working.

Measured on the development machine (warm cache): 19,339 files / 8.8 GB in 70 ms
(System32) and 110,052 files / 675 GB in 273 ms (Steam library).

### Complexity

- Time: O(entries + directories log children) for aggregation/sorting; I/O dominates.
- Memory: O(entries) for the arena plus one `DirScan` per directory in the current level.
- Treemap: O(visible children) per level, bounded by `max_tiles`.

## 4. Categorization

`context_for_dir(lowercase_path)` returns one of: System, AppData, Development,
Applications, Games, None. The scanner computes it once per directory and passes it to
`classify_file(name, context)` for every file in that directory. This avoids lowercasing
a full path per file.

Priority:

1. Windows (`C:\Windows`) → System.
2. Known game libraries → Games.
3. AI model extensions (`.gguf`, `.safetensors`, …) → AI Models, even inside AppData.
4. AppData / caches → App Data.
5. Development caches (`node_modules`, `target`, `.git`, `site-packages`, …) →
   Development (media inside a project keeps its media type).
6. Program Files → Applications for executables/archives; other files keep their type.
7. Extension map → Video / Audio / Images / Documents / Archives / Development /
   Applications / AI Models.
8. Fallback → Other.

Directory color = dominant direct-child category by bytes, computed children-first.

### User rules

Optional TOML overrides live in `%APPDATA%\Kerf\rules\` and are copied from
embedded defaults on first run:

- `categories.toml`: extension overrides and directory path globs. Path rules win over
  extension rules; both win over the built-in classifier.
- `groups.toml`: glob-matched directories become groups. User rules are evaluated after
  custom groups and before launcher/project heuristics.
- `protected.toml`: paths that can never be deleted (volume roots are always protected).
- `cleanup.toml`: conservative cleanup suggestions used by the Cleanup view.

Invalid files fall back to the embedded default and surface an error in Settings. Changes
apply on the next scan. The scanner receives a compiled `CompiledRules`; path matching is
done once per directory, not per file.

## 5. Smart groups

`Tree::detect_groups(custom)` runs after `finalize()` and can be re-run without rescanning
when custom groups change.

- **Libraries**: a directory is a game if its parent path ends with a known library
  suffix (`\steamapps\common`, `\Epic Games`, `\GOG Games`, …) and it is at least 100 MB.
- **Steam**: direct children of `steamapps\common`; `appmanifest_*.acf` files supply the
  real display name (`R.E.P.O.`, `HELLDIVERS™ 2`, …), falling back to the folder name.
- **Projects**: a directory ≥ 200 MB with recognizable markers (`.git`, Cargo + target,
  package.json + node_modules, Unity/Unreal layouts, Gradle/Maven/Python).
- **Custom**: exact, case-insensitive path match, highest priority.
- Candidates are sorted by priority, depth and path length. Any candidate that overlaps
  an accepted group (ancestor or descendant) is discarded, keeping the outermost element
  except that custom groups win.
- Game subtrees are recolored Games; project roots are Development; custom roots keep
  their dominant category.
- `node.group` stores the group index for O(1) lookup; `group_root_of` walks ancestors.

See [GROUPING.md](GROUPING.md) for the full rule table.

## 6. Treemap

`layout(tree, root, options)` uses the squarified algorithm:

- children sorted descending by bytes;
- rows are built greedily while the worst aspect ratio improves;
- each row occupies a strip along the shorter side of the remaining rectangle;
- recursion into directories; group roots become leaves when `grouping` is true;
- padding shrinks directory rects for visual separation;
- `min_area` (6 px²) and `max_tiles` (12,000) bound the payload and paint cost;
- labels for directories larger than 48×18 px; containers for dirs larger than 700 px².

The output is deterministic and covered by tests for containment, area conservation, no
overlap, tile cap and group collapsing.

Rust computes geometry; the canvas only paints. The UI requests a new layout only when
focus, canvas size or grouping changes.

## 7. Actions

All filesystem mutations go through `kerf_core::actions`:

- `ProtectedPaths` combines volume roots, system-critical names, `protected.toml` and the
  user's protected paths. The scan root is rejected by the deletion planner; it is not
  added as a recursive protected prefix (otherwise every child would be blocked).
- Recycle Bin is the default. Permanent delete is opt-in, requires a typed `DELETE` in the
  UI, and never follows reparse points.
- Dry-run returns the bytes that would be freed without touching disk.
- Every attempt is appended to `%LOCALAPPDATA%\Kerf\actions.log` with timestamp,
  mode, dry-run flag, status, bytes, path and message.
- Permanent delete clears read-only attributes, reports the exact blocking subpath and
  treats already-missing paths as success.

## 8. Cleanup

`kerf-core::cleanup` turns `cleanup.toml` rules into suggestions from the current tree:

- fixed paths (temp, Windows Update cache, shader/browser caches) are matched against
  scanned directories;
- `downloads_installers` matches old `.exe/.msi/.iso/.msix/.appx` files in Downloads;
- `node_modules` and Rust `target` directories are matched by name, size and age (target
  must sit next to a `Cargo.toml`).

Each suggestion carries risk, admin requirement, bytes, category and modified time. The UI
never selects suggestions automatically; the user reviews and selects them through the
normal selection bar and deletion modal. The rules are user-editable and invalid rules are
reported in Settings.

## 9. Installed apps

`kerf-core::apps` reads the three Windows uninstall registry keys (HKLM 64-bit, HKLM
32-bit via `WOW6432Node`, and HKCU), skipping entries without a display name or marked as
system components. It records name, version, publisher, install location, uninstall
command, install date, `EstimatedSize`, and matches `InstallLocation` against scanned
directories by normalized path. Matched sizes come from the tree; otherwise the registry
estimate is shown and marked "est.".

The Apps tab is read-only until the user confirms an uninstall. The confirmation shows the
exact registry command and `uninstall_app` runs it with `cmd /C`; the app never invents an
uninstall command. Registry failures are skipped rather than aborting the list.

## 10. Disk health

`kerf-core::disk_health` parses SMART data and evaluates health; `disk_health_win`
resolves the volume and performs the IOCTLs. Everything is read-only.

- **Volume → disk**: `IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS` on `\\.\C:` with a zero-access
  handle, with `IOCTL_STORAGE_GET_DEVICE_NUMBER` as a fallback. Multi-disk volumes are
  reported as a list.
- **Identity**: `StorageDeviceProperty` supplies model, firmware, serial and bus type.
- **NVMe**: `IOCTL_STORAGE_QUERY_PROPERTY` with `StorageAdapterProtocolSpecificProperty`,
  protocol NVMe and log page `0x02`. The 512-byte health log yields critical warning,
  temperature, spare, percentage used, data units, power cycles/hours, unsafe shutdowns,
  media errors and error-log entries.
- **SATA**: `SMART_RCV_DRIVE_DATA_EX` (`FILE_ANY_ACCESS`, Windows 10 2004+) reads SMART data
  and thresholds without elevation. The legacy `SMART_RCV_DRIVE_DATA` is a fallback for
  older systems and may require administrator rights.
- **Status**: critical warning/spare/life/media errors/temperature for NVMe; threshold,
  reallocated/pending/uncorrectable sectors, CRC, life and temperature for ATA.

The command runs in `spawn_blocking` and is cached by the frontend per scan root. A denied
or unsupported device becomes `unknown` with an explanatory note, never a fake `good`.

## 11. Snapshots

A completed scan is serialized with bincode, compressed with zstd and written atomically to
`%LOCALAPPDATA%\Kerf\snapshots\<root>-<hash>.bin`. Deletions and custom-group changes
refresh the snapshot; a failed write invalidates the old file.

On startup, the first read command (`get_overview`, `get_groups`, …) checks whether the
tree is empty and, if `lastRoot` has a snapshot, restores it before answering. The welcome
screen is skipped and the last scan is available immediately. A 110k-file / 675 GB tree is
a 1.98 MB snapshot and restores in well under a second.

The Overview disk card includes **Choose folder** next to **Scan again**, so a restored
snapshot does not trap the user on the previous root.

## 12. Tauri state and commands

```rust
Inner {
  tree: RwLock<Option<Tree>>,
  scan: Mutex<Option<Arc<ScanJob>>>,
  settings: Mutex<Settings>,
  settings_path: PathBuf,
  delete_lock: Mutex<()>,
}
```

- A scan thread owns the scanner and writes the finished tree under the write lock.
- `ScanJob` is shared with the status command through atomics/mutexes.
- The scan job is only allowed to publish if it is still the current job
  (`Arc::ptr_eq`), so a cancelled/restarted scan cannot overwrite newer data.
- Heavy commands (`overview`, `treemap`, `search`, `delete`, dialogs) run in
  `spawn_blocking`, keeping the webview responsive.
- `delete_items` resolves and deduplicates paths, protects the scan root, moves each item
  to the Recycle Bin, then removes successful subtrees from the arena. Partial failures
  are returned per item.

### Settings

`%APPDATA%\Kerf\settings.json`:

```json
{
  "threads": 0,
  "gentle": false,
  "grouping": true,
  "customGroups": ["D:\\Games\\MyModpack"],
  "lastRoot": "D:\\"
}
```

`threads: 0` means auto (half the logical CPUs). Settings are sanitized on load/save.

## 13. Frontend

- Vanilla TypeScript + Vite, no framework runtime.
- `api.ts` is the only module that talks to Tauri. When `window.__TAURI_INTERNALS__` is
  missing it uses `mock.ts`, so the UI can be developed and screenshotted in a browser.
- Views are plain DOM modules; the map is a HiDPI canvas with hit testing.
- Selection is a `Map<id, FileItem>` with ancestor/descendant deduplication by path.
- Treemap payloads are cached until focus/size/grouping changes; hover is pure local hit
  testing, no IPC per frame.
- `i18n.ts` uses English source text as the translation key. Spanish is the default;
  `language` is persisted in `settings.json` and switching re-renders the shell and the
  active view without a reload. `format.ts` uses the active locale for numbers, percentages
  and relative dates.

## 14. AI assistant

Optional and off by default. With it disabled the scanning, grouping and deletion paths are
unchanged and no automatic network calls are made. All HTTP is performed by Rust
(`reqwest`); the webview never calls a provider and never receives an API key.

A **provider profile** selects the kind (`open_code`, `open_ai_compatible` or
`open_ai_responses`), base URL, auth mode (`bearer`, `api_key` or `none`), model and, for
OpenCode, the plan (`opencode` or `opencode-go`). Only the active profile receives the
request.

`src-tauri/src/ai/`:

| Module | Responsibility |
| --- | --- |
| `config.rs` | Provider/config types; reads and writes `%APPDATA%\Kerf\ai.json`; validates URLs; requires consent, a model and (for keyed providers) a key before enabling. |
| `key_store.rs` | Stores each key in Windows Credential Manager under `ai-key:<provider-id>`; migrates the legacy DiskManager service; produces the masked hint. |
| `client.rs` | `reqwest` chat client: OpenCode plan endpoints, generic `/chat/completions`, `/responses`, bearer/`api-key`/no auth, non-streaming requests and actionable HTTP errors. |
| `models.rs` | Per-kind model discovery, chat/free filtering, context extraction and the connection test. |
| `context.rs` | Builds the metadata-only JSON payload and optional user-name path redaction. |
| `prompt.rs` | Versioned system and user prompts with the strict JSON answer schema. |
| `parse.rs` | Tolerant JSON/fenced/plain-text parsing and the local safety clamp. |
| `cache.rs` | In-memory 128-entry answer cache keyed by prompt/provider/model/mode/question/path/size/risk. |

`crates/kerf-core/src/risk.rs` is the local risk engine: pure, deterministic for a given
input, with no filesystem I/O. It returns `safe`, `caution`, `risky` or `unknown` from
Windows/Program Files/AppData/Temp paths, system files, extensions, smart groups, recency,
installers and caches.

The final verdict is never more optimistic than the local assessment: local `risky` forces
`risky`, and a local `unknown` item cannot receive a bare `safe` verdict. The assistant is
advisory; it never deletes anything and cannot bypass the Recycle Bin flow. See
[AI.md](AI.md) for setup, payload details and the answer schema.

## 15. Security and safety

- No network calls, telemetry, elevation or background services by default. The optional AI
  assistant contacts only the selected provider, only on explicit user actions.
- AI requests never include file contents. API keys live in Windows Credential Manager and
  are never sent to the webview, written to settings or logged.
- AI answers are advisory; local risk rules are authoritative and the app never auto-deletes.
- Deletions go to the Recycle Bin by default.
- Permanent deletion requires the typed `DELETE` phrase, which the backend checks when it
  issues a single-use ticket bound to the exact selection; `delete_items` refuses a
  permanent delete without it. It is blocked for protected paths and the scan root, and is
  logged.
- Paths are resolved from the tree, not from user input, and checked against the scan
  root before deletion.
- Reparse points are never followed, preventing scans or permanent deletes from escaping
  the selected root.
- The webview runs with an explicit Content Security Policy: scripts and styles are loaded
  from the bundle only, and `connect-src` is limited to Tauri IPC. There is no remote origin
  in the allowlist.
- The asset protocol is disabled and the `protocol-asset` feature is not compiled in. The
  webview therefore cannot read arbitrary files from disk even if a script is injected.
- `@tauri-apps/api` is the only frontend runtime dependency; there is no third-party script
  in the bundle.

## 16. Performance budget

| Operation | Budget | Notes |
| --- | --- | --- |
| Scan 1M files | < 30 s SSD | 6 workers, below-normal priority; measured 110k files / 675 GB in 273 ms warm cache |
| Overview payload | < 5 ms | one pass over category stats + cached top files |
| Treemap layout | < 30 ms | 12k tiles, recursive squarify |
| Map paint | 16 ms | canvas, no DOM per tile |
| Search 1M names | < 200 ms | Rust substring scan, debounced in UI |
| Idle CPU | 0% | no polling when not scanning |

## 17. Known limitations

- Logical sizes, not allocated/compressed sizes (allocated size is on the roadmap).
- Reparse points are skipped (no double counting, but junction targets are not scanned).
- Snapshots are per-root and never pruned automatically; they live in `%LOCALAPPDATA%`.
- Long paths are used for enumeration but Explorer/Recycle Bin operations still depend on
  Windows path support.
- Paths longer than the Windows long-path limit may fail unless enabled system-wide.
- Recycle Bin availability depends on the volume; network/removable volumes may reject it.
- The tree is held in memory; multi-million-entry scans use more RAM.
- The SVG export uses a single label line per container (no text wrapping).

## 18. Scan changes

Every successful scan rotates the previous snapshot to <name>.prev.bin before writing the
new one, so a canceled scan never loses the comparison point. changes::diff walks both
trees matching children by lowercased name, reports added and removed subtrees, sums file
growth, and exposes the largest folders and file changes. The net figure comes from the tree
totals (hard links already deduplicated); per-entry deltas are path-based. Comparing a
logical scan with an allocated one, or two different roots, is refused with a reason.

## 19. Duplicate detection

Candidates come from the finished scan, are grouped by size, and only buckets with more than
one file are read. Windows file identity (GetFileInformationByHandle) removes hard-link
aliases first; then a head/tail BLAKE3 hash filters the rest and a full BLAKE3 hash confirms
the groups. Hashing runs on a small Rayon pool, checks cancellation between chunks, and never
deletes anything: the UI only fills the normal selection and the deletion planner still
applies protection, the Recycle Bin default and the permanent-delete ticket. Any new scan or
deletion cancels and drops the current duplicate job.

## 20. Explorer integration

The optional context menu lives in HKCU\Software\Classes\{Directory,Drive}\shell\Kerf and
points at the current executable with --scan "%1". The registry is the only source of
truth; the status is enabled, disabled or stale when the path no longer matches. A
second launch forwards the path to the running instance with the single-instance plugin and
the scan-request event, so snapshots and settings are never written by two processes.

## 21. Update notification

Kerf is distributed as a portable executable from GitHub Releases, so there is no installer
to run and no file to replace behind the user's back. The app only *announces* a newer
release.

- `kerf_core::update` parses `MAJOR.MINOR.PATCH` tags (`v` prefix allowed) and compares them
  numerically. Pre-release, build and unparsable tags never count as an update, so a
  `nightly` or `2.3.0-rc1` tag can never be announced over a stable build.
- `src-tauri/src/update.rs` performs one HTTPS request to
  `api.github.com/repos/adrigm06/Kerf/releases/latest` with a `User-Agent` (GitHub rejects
  requests without one), a 10 second timeout and the proxy settings reqwest inherits from
  the system.
- The check runs at most once per day (`Settings::last_update_check`) and can be disabled
  with `Settings::check_updates`. A dismissed release (`dismissed_version`) stays silent
  until the user asks again from the Updates card, which forces the check.
- Drafts, prereleases, the running version and older tags produce no dialog. Network
  failures are silent on the startup path; only the manual check reports an error.
- The dialog opens `https://github.com/adrigm06/Kerf/releases/latest`, a constant compiled
  into the binary. The URL in the HTTP response is never used, so a tampered payload cannot
  make the app open an arbitrary address.
- The notice waits while a scan or another modal is open instead of interrupting it.

This is the only request the app makes on its own; it carries no identifiers and nothing
about the scanned files.
