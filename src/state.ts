import { CATEGORIES } from './catalog';
import type {
  AiConfigPublic,
  AiProvider,
  Category,
  ChangeReport,
  CleanupSuggestion,
  ContextMenuStatus,
  DiskHealthReport,
  AppItem,
  DriveInfo,
  FileItem,
  FolderFilter,
  GroupItem,
  Overview,
  Risk,
  RulesInfo,
  ScanStatus,
  SelectableItem,
  Settings,
  SortKey,
  ViewName,
} from './types';

export interface AppState {
  booted: boolean;
  view: ViewName;
  previousView: ViewName;
  demo: boolean;
  overview: Overview | null;
  changes: ChangeReport | null;
  changesLoading: boolean;
  changesError: string | null;
  contextMenu: ContextMenuStatus | null;
  contextMenuBusy: boolean;
  drives: DriveInfo[];
  groups: GroupItem[];
  settings: Settings;
  rulesInfo: RulesInfo | null;
  files: FileItem[];
  filesQuery: string;
  filesCategory: Category | 'all';
  filesSort: SortKey;
  filesLoading: boolean;
  filesLoaded: boolean;
  overviewFilter: Category | null;
  foldersFilter: FolderFilter;
  scanning: boolean;
  scanStatus: ScanStatus | null;
  scanExpectedBytes: number;
  mapFocus: number | null;
  cleanup: CleanupSuggestion[];
  cleanupLoading: boolean;
  cleanupLoaded: boolean;
  cleanupRisk: Risk | 'all';
  diskHealth: DiskHealthReport | null;
  diskHealthLoading: boolean;
  diskHealthLoaded: boolean;
  diskHealthError: string | null;
  apps: AppItem[];
  appsQuery: string;
  appsLoading: boolean;
  appsLoaded: boolean;
  ai: AiConfigPublic | null;
  aiBusy: boolean;
  aiStatus: string | null;
  updateChecking: boolean;
}

export const state: AppState = {
  booted: false,
  view: 'overview',
  previousView: 'overview',
  demo: false,
  overview: null,
  changes: null,
  changesLoading: false,
  changesError: null,
  contextMenu: null,
  contextMenuBusy: false,
  drives: [],
  groups: [],
  settings: {
    threads: 0,
    gentle: false,
    grouping: true,
    customGroups: [],
    lastRoot: null,
    measure: 'logical',
    dedupeHardlinks: true,
    dryRun: false,
    protectedPaths: [],
    language: 'es',
    checkUpdates: true,
    lastUpdateCheck: null,
    dismissedVersion: null,
  },
  rulesInfo: null,
  files: [],
  filesQuery: '',
  filesCategory: 'all',
  filesSort: 'size',
  filesLoading: false,
  filesLoaded: false,
  overviewFilter: null,
  foldersFilter: 'all',
  scanning: false,
  scanStatus: null,
  scanExpectedBytes: 0,
  mapFocus: null,
  cleanup: [],
  cleanupLoading: false,
  cleanupLoaded: false,
  cleanupRisk: 'all',
  diskHealth: null,
  diskHealthLoading: false,
  diskHealthLoaded: false,
  diskHealthError: null,
  apps: [],
  appsQuery: '',
  appsLoading: false,
  appsLoaded: false,
  ai: null,
  aiBusy: false,
  aiStatus: null,
  updateChecking: false,
};

export const VIEW_TITLES: Record<ViewName, string> = {
  overview: 'Overview',
  files: 'Files',
  folders: 'Folders',
  map: 'Map',
  cleanup: 'Cleanup',
  apps: 'Apps',
  settings: 'Settings',
};

export function activeAiProvider(config: AiConfigPublic | null): AiProvider | null {
  if (!config) return null;
  return (
    config.providers.find((provider) => provider.id === config.activeProvider) ??
    config.providers[0] ??
    null
  );
}

export function defaultScanPath(): string {
  if (state.overview) return state.overview.summary.root;
  if (state.settings.lastRoot) return state.settings.lastRoot;
  const drive = state.drives[0];
  return drive?.mount ?? 'C:\\';
}

export function driveFree(drive: DriveInfo): number {
  return Math.max(0, drive.free);
}

export function driveUsed(drive: DriveInfo): number {
  return Math.max(0, drive.total - drive.free);
}

export function usedShare(drive: DriveInfo): number {
  return drive.total > 0 ? driveUsed(drive) / drive.total : 0;
}

export function totalGroupsBytes(groups: GroupItem[], kinds: GroupItem['kind'][]): number {
  return groups
    .filter((group) => kinds.includes(group.kind))
    .reduce((sum, group) => sum + group.size, 0);
}

export function findListItem(id: number): SelectableItem | null {
  const candidates: SelectableItem[] = [];
  if (state.overview) {
    candidates.push(...state.overview.largest);
    for (const category of state.overview.categories) candidates.push(...category.items);
  }
  candidates.push(...state.files);
  for (const item of state.cleanup) {
    candidates.push({
      id: item.id,
      name: item.name,
      path: item.path,
      size: item.size,
      category: item.category,
      kind: item.kind,
      modified: item.modified,
      group: null,
    });
  }
  for (const group of state.groups) {
    candidates.push({
      id: group.id,
      name: group.name,
      path: group.path,
      size: group.size,
      category: group.category,
      kind: 'dir',
      modified: null,
      group: group.kind,
      isGroup: true,
    });
  }
  return candidates.find((candidate) => candidate.id === id) ?? null;
}

export function groupToSelectable(group: GroupItem): SelectableItem {
  return {
    id: group.id,
    name: group.name,
    path: group.path,
    size: group.size,
    category: group.category,
    kind: 'dir',
    modified: null,
    group: group.kind,
    isGroup: true,
  };
}

export function categoryColorVar(category: Category): string {
  return CATEGORIES[category]?.color ?? CATEGORIES.other.color;
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return (
    tag === 'input' ||
    tag === 'textarea' ||
    tag === 'select' ||
    target.isContentEditable ||
    target.closest('[contenteditable="true"]') !== null
  );
}
