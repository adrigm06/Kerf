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
│  ai/          provider profiles, key store, prompt, risk gate       │
│  state.rs     RwLock<Tree>, ScanJob, Settings, AiState              │
│  lib.rs       command registration                                  │
└───────────────▲─────────────────────────────────────────────────────┘
                │ library calls
┌───────────────┴─────────────────────────────────────────────────────┐
│ crates/disk-core                                                    │
│  scan.rs       parallel BFS scanner, progress, cancellation          │
│  model.rs      arena, aggregation, paths, removal                    │
│  category.rs   extension + path-context classifier                   │
│  groups.rs     game libraries, project markers, custom groups        │
│  treemap.rs    squarified recursive layout                           │
│  export.rs     self-contained SVG                                    │
│  format.rs     bytes / counts / durations / dates                    │
└─────────────────────────────────────────────────────────────────────┘
```

The core crate has no UI, Tauri or platform-specific UI dependency. It is exercised by
`disk-cli` and by unit/integration tests. The Tauri layer is a thin adapter: it owns the
tree, validates ids and paths, exposes JSON DTOs, and contains the opt-in AI client.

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
4. The coordinator appends files/dirs, updates progress atomics, queues subdirectories.
5. Skip reparse points (`FILE_ATTRIBUTE_REPARSE_POINT`), count them in `skipped`.
6. Count unreadable directories/files in `errors` and continue.
7. After the frontier is empty: aggregate, recompute directory categories, sort children,
   build the top-1000 file cache.

Progress is lock-free except for the current path (`Mutex<String>`, `try_lock` so a busy
UI never stalls the scanner). Cancellation is an `AtomicBool` checked per level and every
64 entries.

Gentle mode adds a 1 ms sleep every 128 scanned directories and keeps below-normal
priority. It is intended for spinning disks or when the user is working.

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

## 5. Smart groups

`Tree::detect_groups(custom)` runs after `finalize()` and can be re-run without rescanning
when custom groups change.

- **Libraries**: a directory is a game if its parent path ends with a known library
  suffix (`\steamapps\common`, `\Epic Games`, `\GOG Games`, …) and it is at least 100 MB.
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

## 7. Tauri state and commands

```rust
Inner {
  tree: RwLock<Option<Tree>>,
  scan: Mutex<Option<Arc<ScanJob>>>,
  settings: Mutex<Settings>,
  settings_path: PathBuf,
  delete_lock: Mutex<()>,
  ai: AiState,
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
- `AiState` owns the AI configuration (provider profiles and the active profile),
  per-provider key lookup, reqwest client, in-memory answer cache and a random session id.
  Answer requests are rejected while the assistant is disabled.

### Settings

`%APPDATA%\DiskManager\settings.json`:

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

## 8. Frontend

- Vanilla TypeScript + Vite, no framework runtime.
- `api.ts` is the only module that talks to Tauri. When `window.__TAURI_INTERNALS__` is
  missing it uses `mock.ts`, so the UI can be developed and screenshotted in a browser.
- Views are plain DOM modules; the map is a HiDPI canvas with hit testing.
- Selection is a `Map<id, FileItem>` with ancestor/descendant deduplication by path.
- Treemap payloads are cached until focus/size/grouping changes; hover is pure local hit
  testing, no IPC per frame.

## 9. Security and safety

- Local by default: no telemetry, elevation or background services. The app makes no
  automatic network calls; only the optional AI features contact the selected provider, on
  explicit user actions (load models, test the connection or ask a question).
- The AI assistant is opt-in and off by default. Enabling it requires explicit consent, a
  selected model and, for a keyed provider, a saved key; local providers need no key. File
  metadata goes only to the active profile, only when the user asks.
- AI requests never include file contents. Paths can be redacted, and each key is stored
  under `ai-key:<provider-id>` in Windows Credential Manager, never sent to the frontend,
  written to `settings.json` or logged.
- Remote provider URLs must use HTTPS; HTTP is accepted only for localhost and private LAN
  addresses. The webview never calls a provider and never receives a key.
- AI answers are advisory. Local risk rules are authoritative: the final verdict cannot be
  safer than the local level. The app never auto-deletes and still only moves items to the
  Recycle Bin.
- Deletions go to the Recycle Bin only.
- The scan root is protected in the UI and re-validated in Rust.
- Paths are resolved from the tree, not from user input, and checked against the scan
  root before deletion.
- Reparse points are never followed, preventing scans from escaping the selected root.
- Asset protocol is enabled for local image previews; the webview loads no remote origins.

## 10. AI assistant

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
| `config.rs` | `AiProvider`, `AiConfig`, `AiConfigInput`, `AiProviderInput`, `AiProviderPublic`, `AiConfigPublic` and `AiModel`; reads/writes `%APPDATA%\DiskManager\ai.json`; migrates the flat OpenCode config; validates URLs; requires consent, a model and (for keyed providers) a key before enabling. |
| `key_store.rs` | Stores each key in Windows Credential Manager under `ai-key:<provider-id>` through `keyring`; reads the legacy `opencode-api-key` as an OpenCode fallback; produces the masked `keyHint`. |
| `client.rs` | `reqwest` chat client: OpenCode plan endpoints, generic `/chat/completions`, `/responses`, bearer/`api-key`/no auth, non-streaming requests and actionable HTTP errors. |
| `models.rs` | Per-kind model discovery (OpenCode Console first, inference fallback; generic `/models`), chat/free filtering, context extraction and the connection test. |
| `context.rs` | Builds the metadata-only JSON payload and optional `C:\Users\<user>` path redaction. |
| `prompt.rs` | Versioned system and user prompts with the strict JSON answer schema. |
| `parse.rs` | Tolerant JSON/fenced/plain-text parsing and the local safety clamp. |
| `cache.rs` | In-memory 128-entry answer cache keyed by prompt version, provider id, kind, base URL, model, model plan, mode, question, path, size, modified time, local risk and metadata context. |

`crates/disk-core/src/risk.rs` is the local risk engine: pure, deterministic for a given
input (the recency rule reads the current clock), with no filesystem I/O. It returns `safe`,
`caution`, `risky` or `unknown` from Windows/Program Files/AppData/Temp paths, system files,
extensions, smart groups, recency, installers and caches. It has 24 unit tests.

The final verdict is never more optimistic than the local assessment: local `risky` forces
`risky`, and a local `unknown` item cannot receive a bare `safe` verdict. The assistant is
advisory; it never deletes anything and cannot bypass the Recycle Bin flow. See
[AI.md](AI.md) for setup, payload details and the answer schema.

## 11. Performance budget

| Operation | Budget | Notes |
| --- | --- | --- |
| Scan 1M files | < 90 s SSD | 6 workers, below-normal priority; measured 16k files/s on a 110k-file game library |
| Overview payload | < 5 ms | one pass over category stats + cached top files |
| Treemap layout | < 30 ms | 12k tiles, recursive squarify |
| Map paint | 16 ms | canvas, no DOM per tile |
| Search 1M names | < 200 ms | Rust substring scan, debounced in UI |
| Idle CPU | 0% | no polling when not scanning |

## 12. Known limitations

- Logical sizes, not allocated/compressed sizes.
- Reparse points are skipped (no double counting, but junction targets are not scanned).
- Paths longer than the Windows long-path limit may fail unless enabled system-wide.
- Recycle Bin availability depends on the volume; network/removable volumes may reject it.
- The tree is held in memory; multi-million-entry scans use more RAM.
- The SVG export uses a single label line per container (no text wrapping).
- AI answers are metadata-only guesses and can be wrong; they are advisory only.
- The AI assistant has no streaming, history, tool calling or bundled model; local models
  need a separate Ollama/LM Studio server. It supports no subscription OAuth or Azure-native
  path, free-tier OpenCode models are unavailable outside OpenCode, and usage is billed by
  the selected provider.
