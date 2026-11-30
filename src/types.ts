export type Category =
  | 'video'
  | 'audio'
  | 'images'
  | 'documents'
  | 'archives'
  | 'development'
  | 'applications'
  | 'games'
  | 'appdata'
  | 'aimodels'
  | 'system'
  | 'other';

export type GroupKind =
  | 'steam'
  | 'epic'
  | 'gog'
  | 'ea'
  | 'ubisoft'
  | 'xbox'
  | 'battlenet'
  | 'riot'
  | 'amazon'
  | 'itch'
  | 'project'
  | 'custom';

export type ViewName = 'overview' | 'files' | 'folders' | 'map' | 'settings';

export type ItemKind = 'file' | 'dir';

export interface DriveInfo {
  mount: string;
  label: string;
  total: number;
  free: number;
  removable: boolean;
}

export interface ScanStatus {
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

export interface ScanSummary {
  root: string;
  rootName: string;
  totalBytes: number;
  files: number;
  dirs: number;
  errors: number;
  elapsedMs: number;
  scannedAt: string;
}

export interface FileItem {
  id: number;
  name: string;
  path: string;
  size: number;
  category: Category;
  modified: number | null;
  kind: ItemKind;
  group: string | null;
}

export interface GroupItem {
  id: number;
  name: string;
  kind: GroupKind;
  path: string;
  size: number;
  files: number;
  category: Category;
}

export interface CategoryStat {
  category: Category;
  bytes: number;
  files: number;
  share: number;
}

export interface OverviewCategory extends CategoryStat {
  items: FileItem[];
}

export interface Overview {
  summary: ScanSummary;
  categories: OverviewCategory[];
  largest: FileItem[];
  groups: GroupItem[];
  freeBytes: number | null;
  diskTotalBytes: number | null;
}

export interface NodeInfo {
  id: number;
  parent: number | null;
  name: string;
  path: string;
  size: number;
  files: number;
  dirs: number;
  category: Category;
  modified: number | null;
  kind: ItemKind;
  group: string | null;
  isGroup: boolean;
  children: number;
}

export interface Tile {
  id: number;
  name: string;
  path: string;
  size: number;
  category: Category;
  kind: ItemKind;
  group: boolean;
  rect: [number, number, number, number];
  depth: number;
  hasChildren: boolean;
}

export interface MapLabel {
  id: number;
  name: string;
  rect: [number, number, number, number];
  depth: number;
}

export interface MapContainer {
  id: number;
  rect: [number, number, number, number];
  depth: number;
}

export interface TreemapResult {
  focus: NodeInfo;
  tiles: Tile[];
  labels: MapLabel[];
  containers: MapContainer[];
  hiddenBytes: number;
  hiddenNodes: number;
  totalTiles: number;
}

export interface DeleteResult {
  freed: number;
  deleted: number[];
  failures: { id: number; path: string; error: string }[];
}

export interface Settings {
  threads: number;
  gentle: boolean;
  grouping: boolean;
  customGroups: string[];
  lastRoot: string | null;
}

export type SortKey = 'size' | 'name' | 'modified';
export type FolderFilter = 'all' | 'games' | 'projects' | 'custom';

export interface SelectableItem {
  id: number;
  name: string;
  path: string;
  size: number;
  category: Category;
  kind: ItemKind;
  modified?: number | null;
  group?: string | null;
  isGroup?: boolean;
}

export interface ToastOptions {
  kind?: 'success' | 'error' | 'info';
  title: string;
  message?: string;
  timeout?: number;
}

export interface ScanProgress {
  status: ScanStatus;
  expectedBytes: number;
  startedAt: number;
}

export type AiVerdict = 'safe' | 'caution' | 'risky' | 'unknown';
export type AiMode = 'explain' | 'delete_advice' | 'custom';

export interface AiModel {
  id: string;
  name: string;
  provider: string; // 'opencode' | 'opencode-go'
  context: number | null;
  free: boolean;
}

export interface AiConfig {
  enabled: boolean;
  consent: boolean;
  model: string | null;
  modelProvider: string | null;
  redactPaths: boolean;
  models: AiModel[];
}

export interface AiConfigPublic extends AiConfig {
  hasKey: boolean;
  keyHint: string | null;
}

export interface AiConfigInput {
  enabled: boolean;
  consent: boolean;
  model: string | null;
  modelProvider: string | null;
  redactPaths: boolean;
  apiKey?: string | null;
}

export interface AiAnswer {
  verdict: AiVerdict;
  confidence: number;
  purpose: string;
  explanation: string;
  evidence: string[];
  suggestedAction: string;
  model: string;
  cached: boolean;
  localRisk: AiVerdict;
}

export interface AiTestResult {
  ok: boolean;
  model: string;
  latencyMs: number;
  message: string;
}
