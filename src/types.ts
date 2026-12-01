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

export type ViewName = 'overview' | 'files' | 'folders' | 'map' | 'cleanup' | 'apps' | 'settings';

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
  measure: 'logical' | 'allocated';
}

export type ChangeKind = 'added' | 'removed' | 'grew' | 'shrunk';

export interface ChangeEntry {
  name: string;
  path: string;
  isDir: boolean;
  delta: number;
  kind: ChangeKind;
  node: number | null;
  fileCount: number;
}

export interface CategoryDelta {
  category: Category;
  delta: number;
}

export interface ScanChanges {
  addedBytes: number;
  removedBytes: number;
  netBytes: number;
  addedFiles: number;
  removedFiles: number;
  changedFiles: number;
  oldTotalBytes: number;
  newTotalBytes: number;
  oldFiles: number;
  newFiles: number;
  categories: CategoryDelta[];
  topDirs: ChangeEntry[];
  topFiles: ChangeEntry[];
  truncated: boolean;
}

export interface ChangeReport {
  available: boolean;
  reason: string | null;
  previousScannedAt: number | null;
  currentScannedAt: number;
  changes: ScanChanges | null;
}

export type ContextMenuState = 'enabled' | 'disabled' | 'stale';

export interface ContextMenuStatus {
  state: ContextMenuState;
  exe: string | null;
}

export type DuplicateState = 'idle' | 'running' | 'done' | 'cancelled' | 'error';

export interface DuplicateFile {
  node: number;
  path: string;
  size: number;
  modified: number | null;
}

export interface DuplicateGroup {
  size: number;
  wasted: number;
  files: DuplicateFile[];
}

export interface DuplicateProgress {
  files: number;
  totalFiles: number;
  bytes: number;
  totalBytes: number;
  groups: number;
  errors: number;
}

export interface DuplicateScan {
  state: DuplicateState;
  running: boolean;
  minSize: number;
  progress: DuplicateProgress;
  error: string | null;
  elapsedMs: number;
}

export interface DeleteProgress {
  running: boolean;
  total: number;
  done: number;
  currentPath: string;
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
  dryRun: boolean;
}

export type DeleteMode = 'trash' | 'permanent';

/** Single-use proof that the user typed DELETE for this exact selection. */
export interface PermanentDeleteTicket {
  token: string;
  expiresInMs: number;
  count: number;
}
export type Risk = 'low' | 'medium' | 'high';

export interface CleanupSuggestion {
  id: number;
  name: string;
  path: string;
  size: number;
  category: Category;
  kind: ItemKind;
  risk: Risk;
  description: string;
  requiresAdmin: boolean;
  modified: number | null;
}

export interface AppItem {
  id: number | null;
  name: string;
  version: string;
  publisher: string;
  installLocation: string | null;
  uninstallString: string | null;
  installDate: string;
  estimatedSize: number;
  size: number;
  category: Category;
}

export type HealthStatus = 'unknown' | 'good' | 'caution' | 'bad';
export type HealthProtocol = 'nvme' | 'ata' | 'none';
export type AttributeUnit =
  | 'none'
  | 'count'
  | 'percent'
  | 'celsius'
  | 'hours'
  | 'minutes'
  | 'bytes'
  | 'bitfield';

export interface SmartAttribute {
  id: string;
  name: string;
  value: number | null;
  worst: number | null;
  threshold: number | null;
  raw: number | null;
  unit: AttributeUnit;
  status: HealthStatus;
}

export interface DiskHealth {
  diskNumber: number;
  model: string;
  firmware: string;
  serial: string;
  bus: string;
  protocol: HealthProtocol;
  status: HealthStatus;
  temperatureC: number | null;
  temperatureMaxC: number | null;
  lifePercent: number | null;
  powerOnHours: number | null;
  powerCycles: number | null;
  unsafeShutdowns: number | null;
  mediaErrors: number | null;
  errorLogEntries: number | null;
  dataReadBytes: number | null;
  dataWrittenBytes: number | null;
  availableSpare: number | null;
  spareThreshold: number | null;
  percentageUsed: number | null;
  criticalWarning: number | null;
  attributes: SmartAttribute[];
  note: string | null;
}

export interface DiskHealthReport {
  volume: string;
  disks: DiskHealth[];
  note: string | null;
}

export interface Settings {
  threads: number;
  gentle: boolean;
  grouping: boolean;
  customGroups: string[];
  lastRoot: string | null;
  measure: 'logical' | 'allocated';
  dedupeHardlinks: boolean;
  dryRun: boolean;
  protectedPaths: string[];
  language: 'en' | 'es';
  checkUpdates: boolean;
  lastUpdateCheck: string | null;
  dismissedVersion: string | null;
}

export interface UpdateInfo {
  current: string;
  latest: string;
  notes: string;
  publishedAt: string | null;
}

export interface RulesInfo {
  path: string;
  errors: string[];
  categories: number;
  groups: number;
  protected: number;
  cleanup: number;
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
export type AiProviderKind = 'open_code' | 'open_ai_compatible' | 'open_ai_responses';
export type AiAuthKind = 'bearer' | 'api_key' | 'none';

export interface AiModel {
  id: string;
  name: string;
  provider: string; // 'opencode' | 'opencode-go' for OpenCode plans; provider id otherwise
  context: number | null;
  free: boolean;
}

export interface AiProvider {
  id: string;
  name: string;
  kind: AiProviderKind;
  baseUrl: string;
  auth: AiAuthKind;
  model: string | null;
  modelPlan: string | null; // OpenCode only: 'opencode' | 'opencode-go'
  models: AiModel[];
  isLocal: boolean;
  hasKey: boolean;
  keyHint: string | null;
}

export interface AiConfigPublic {
  enabled: boolean;
  consent: boolean;
  redactPaths: boolean;
  activeProvider: string;
  providers: AiProvider[];
}

export interface AiConfigInput {
  enabled: boolean;
  consent: boolean;
  redactPaths: boolean;
  activeProvider: string;
}

export interface AiProviderInput {
  id?: string | null;
  name: string;
  kind: AiProviderKind;
  baseUrl: string;
  auth: AiAuthKind;
  model?: string | null;
  modelPlan?: string | null;
  isLocal: boolean;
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
  providerName: string;
  cached: boolean;
  localRisk: AiVerdict;
}

export interface AiTestResult {
  ok: boolean;
  providerName: string;
  model: string;
  latencyMs: number;
  message: string;
}
