# UI ⇄ Backend API contract (v1)

All payloads are JSON, `camelCase` on the wire. Numbers are bytes unless noted.
Node ids are `u32` handles into the Rust tree arena; the UI treats them as opaque.
The scan root always has id `0`; the map may use `0` as the initial focus before a
layout response arrives.

## Categories

```
video | audio | images | documents | archives | development | applications |
games | appdata | aimodels | system | other
```

Stable colors (must match the backend / CSS):

| category | hex |
| --- | --- |
| video | `#D96BF0` |
| audio | `#F06AA8` |
| images | `#F2607A` |
| documents | `#F2C94C` |
| archives | `#A78BFA` |
| development | `#4ADE80` |
| applications | `#2DD4BF` |
| games | `#F59E0B` |
| appdata | `#60A5FA` |
| aimodels | `#FB923C` |
| system | `#64748B` |
| other | `#6B7280` |

## Types

```ts
type Category = 'video'|'audio'|'images'|'documents'|'archives'|'development'
  |'applications'|'games'|'appdata'|'aimodels'|'system'|'other';

interface DriveInfo {
  mount: string;          // "C:\\"
  label: string;          // "Windows"
  total: number;
  free: number;
  removable: boolean;
}

interface ScanStatus {
  running: boolean;
  done: boolean;
  cancelled: boolean;
  error: string | null;
  root: string | null;
  files: number;
  dirs: number;
  bytes: number;
  errors: number;
  currentPath: string;
  elapsedMs: number;
}

interface ScanSummary {
  root: string;
  rootName: string;
  totalBytes: number;
  files: number;
  dirs: number;
  errors: number;
  elapsedMs: number;
  scannedAt: string;      // ISO-8601
  measure: 'logical' | 'allocated';
}

interface FileItem {
  id: number;
  name: string;
  path: string;
  size: number;
  category: Category;
  modified: number | null; // unix ms
  kind: 'file' | 'dir';
  group: string | null;    // group kind when the item lives inside a smart group
}

interface GroupItem {
  id: number;              // root node id
  name: string;
  kind: 'steam'|'epic'|'gog'|'ea'|'ubisoft'|'xbox'|'battlenet'|'riot'
       |'amazon'|'itch'|'project'|'custom';
  path: string;
  size: number;
  files: number;
  category: Category;
}

interface CategoryStat {
  category: Category;
  bytes: number;
  files: number;
  share: number;           // 0..1 of scanned bytes
}

interface OverviewCategory extends CategoryStat {
  items: FileItem[];       // up to 8 largest items, desc
}

interface Overview {
  summary: ScanSummary;
  categories: OverviewCategory[];
  largest: FileItem[];     // top 12
  groups: GroupItem[];     // top 6
  freeBytes: number | null;
  diskTotalBytes: number | null;
}

interface NodeInfo {
  id: number;
  parent: number | null;
  name: string;
  path: string;
  size: number;
  files: number;
  dirs: number;
  category: Category;
  modified: number | null;
  kind: 'file' | 'dir';
  group: string | null;
  isGroup: boolean;
  children: number;
}

interface Tile {
  id: number;
  name: string;
  path: string;
  size: number;
  category: Category;
  kind: 'file' | 'dir';
  group: boolean;
  rect: [number, number, number, number]; // x, y, w, h in CSS px
  depth: number;
  hasChildren: boolean;
}

interface MapLabel { id: number; name: string; rect: [number,number,number,number]; depth: number; }
interface MapContainer { id: number; rect: [number,number,number,number]; depth: number; }

interface TreemapResult {
  focus: NodeInfo;
  tiles: Tile[];
  labels: MapLabel[];
  containers: MapContainer[];
  hiddenBytes: number;
  hiddenNodes: number;
  totalTiles: number;
}

interface DeleteResult {
  freed: number;
  deleted: number[];
  failures: { id: number; path: string; error: string }[];
  dryRun: boolean;
}

interface CleanupSuggestion {
  id: number;
  name: string;
  path: string;
  size: number;
  category: Category;
  kind: 'file' | 'dir';
  risk: 'low' | 'medium' | 'high';
  description: string;
  requiresAdmin: boolean;
  modified: number | null;
}

interface Settings {
  threads: number;         // 0 = auto (half the logical CPUs)
  gentle: boolean;
  grouping: boolean;
  customGroups: string[];
  lastRoot: string | null;
  measure: 'logical' | 'allocated';
  dedupeHardlinks: boolean;
  dryRun: boolean;
  protectedPaths: string[];
  language: 'en' | 'es';   // UI language, Spanish by default
}

interface RulesInfo {
  path: string;
  errors: string[];
  categories: number;
  groups: number;
  protected: number;
  cleanup: number;
}
```

## Commands

| command | args | returns |
| --- | --- | --- |
| `list_drives` | — | `DriveInfo[]` |
| `get_settings` | — | `Settings` |
| `get_rules_info` | — | `RulesInfo` |
| `open_rules_folder` | — | `void` |
| `add_protected_path` | `{ path }` | `Settings` |
| `remove_protected_path` | `{ path }` | `Settings` |
| `open_actions_log` | — | `void` |
| `save_settings` | `{ settings }` | `Settings` |
| `pick_folder` | — | `string \| null` |
| `start_scan` | `{ path }` | `ScanStatus` |
| `get_scan_status` | — | `ScanStatus` |
| `cancel_scan` | — | `void` |
| `get_overview` | — | `Overview \| null` |
| `get_largest_files` | `{ limit, category?, query? }` | `FileItem[]` |
| `get_groups` | `{ kind? }` | `GroupItem[]` |
| `get_cleanup` | - | `CleanupSuggestion[]` |
| `get_apps` | - | `AppItem[]` |
| `uninstall_app` | `{ name, version }` | `void` (launches the vendor uninstaller) |
| `get_node` | `{ id }` | `NodeInfo \| null` |
| `get_treemap` | `{ focus, width, height, grouping }` | `TreemapResult \| null` |
| `delete_items` | `{ ids, mode?, dryRun? }` | `DeleteResult` |
| `reveal_item` | `{ id }` | `void` |
| `open_item` | `{ id }` | `void` |
| `add_custom_group` | `{ path }` | `GroupItem[]` |
| `remove_custom_group` | `{ path }` | `GroupItem[]` |
| `export_svg` | `{ focus, width, height, grouping }` | `string \| null` |

## Frontend behaviour

- If `window.__TAURI_INTERNALS__` is absent, the app runs in **demo mode** with mock
  data so the UI can be developed and screenshotted in a normal browser.
- Scan status is polled every 250 ms while `running` is true; stop on done/cancel/error.
- After a scan finishes, fetch overview, groups and the root treemap.
- Selection is a `Map<number, FileItem>`; freed bytes = sum of sizes; a selected folder
  removes selected descendants (path prefix, case-insensitive).
- The scan root can never be selected or deleted.
- Delete flow: confirm modal → `delete_items` → clear selection, refresh views, toast.
- Treemap layout is recomputed on focus/size/grouping change only; not on every frame.
- Use CSS pixels for `width`/`height`; the canvas scales by `devicePixelRatio`.
