import * as mock from './mock';
import type {
  AppItem,
  AiAnswer,
  AiConfigInput,
  AiConfigPublic,
  AiModel,
  AiMode,
  AiProviderInput,
  AiTestResult,
  Category,
  ChangeEntry,
  ChangeReport,
  CleanupSuggestion,
  ContextMenuStatus,
  DeleteProgress,
  DuplicateGroup,
  DuplicateScan,
  DeleteMode,
  DeleteResult,
  DiskHealthReport,
  DriveInfo,
  FileItem,
  GroupItem,
  GroupKind,
  NodeInfo,
  Overview,
  PermanentDeleteTicket,
  RulesInfo,
  ScanStatus,
  Settings,
  TreemapResult,
  UpdateInfo,
} from './types';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export const DEMO_SCAN_BYTES = 233_000_000_000;

export function isDemoMode(): boolean {
  return typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window);
}

async function invokeCommand<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(command, args);
}

export function seedDemoData(): void {
  mock.seedDemoData();
}

export function demoDataReady(): boolean {
  return mock.isDemoReady();
}

export async function listDrives(): Promise<DriveInfo[]> {
  if (isDemoMode()) return mock.listDrives();
  return invokeCommand<DriveInfo[]>('list_drives');
}

export async function getSettings(): Promise<Settings> {
  if (isDemoMode()) return mock.getSettings();
  return invokeCommand<Settings>('get_settings');
}

export async function getRulesInfo(): Promise<RulesInfo> {
  if (isDemoMode()) return mock.getRulesInfo();
  return invokeCommand<RulesInfo>('get_rules_info');
}

export async function openRulesFolder(): Promise<void> {
  if (isDemoMode()) return mock.openRulesFolder();
  return invokeCommand<void>('open_rules_folder');
}

export async function addProtectedPath(path: string): Promise<Settings> {
  if (isDemoMode()) return mock.addProtectedPath(path);
  return invokeCommand<Settings>('add_protected_path', { path });
}

export async function removeProtectedPath(path: string): Promise<Settings> {
  if (isDemoMode()) return mock.removeProtectedPath(path);
  return invokeCommand<Settings>('remove_protected_path', { path });
}

export async function openActionsLog(): Promise<void> {
  if (isDemoMode()) return mock.openActionsLog();
  return invokeCommand<void>('open_actions_log');
}

export async function saveSettings(settings: Settings): Promise<Settings> {
  if (isDemoMode()) return mock.saveSettings(settings);
  return invokeCommand<Settings>('save_settings', { settings });
}

export async function pickFolder(): Promise<string | null> {
  if (isDemoMode()) return mock.pickFolder();
  return invokeCommand<string | null>('pick_folder');
}

export async function startScan(path: string): Promise<ScanStatus> {
  if (isDemoMode()) return mock.startScan(path);
  return invokeCommand<ScanStatus>('start_scan', { path });
}

export async function getScanStatus(): Promise<ScanStatus> {
  if (isDemoMode()) return mock.getScanStatus();
  return invokeCommand<ScanStatus>('get_scan_status');
}

export async function cancelScan(): Promise<void> {
  if (isDemoMode()) return mock.cancelScan();
  return invokeCommand<void>('cancel_scan');
}

export async function getOverview(): Promise<Overview | null> {
  if (isDemoMode()) return mock.getOverview();
  return invokeCommand<Overview | null>('get_overview');
}

export async function getChanges(): Promise<ChangeReport> {
  if (isDemoMode()) return mock.getChanges();
  return invokeCommand<ChangeReport>('get_changes');
}

export async function getChangesAt(node: number): Promise<ChangeEntry[]> {
  if (isDemoMode()) return mock.getChangesAt(node);
  return invokeCommand<ChangeEntry[]>('get_changes_at', { node });
}

export async function takeStartupScan(): Promise<string | null> {
  if (isDemoMode()) return null;
  return invokeCommand<string | null>('take_startup_scan');
}

export async function getContextMenuStatus(): Promise<ContextMenuStatus> {
  if (isDemoMode()) return { state: 'disabled', exe: null };
  return invokeCommand<ContextMenuStatus>('get_context_menu_status');
}

export async function setContextMenu(enabled: boolean): Promise<ContextMenuStatus> {
  if (isDemoMode()) return { state: enabled ? 'enabled' : 'disabled', exe: null };
  return invokeCommand<ContextMenuStatus>('set_context_menu', { enabled });
}

export async function startDuplicateScan(minSize: number): Promise<DuplicateScan> {
  if (isDemoMode()) return mock.startDuplicateScan(minSize);
  return invokeCommand<DuplicateScan>('start_duplicate_scan', { minSize });
}

export async function getDuplicateScan(): Promise<DuplicateScan> {
  if (isDemoMode()) return mock.getDuplicateScan();
  return invokeCommand<DuplicateScan>('get_duplicate_scan');
}

export async function getDuplicateGroups(): Promise<DuplicateGroup[]> {
  if (isDemoMode()) return mock.getDuplicateGroups();
  return invokeCommand<DuplicateGroup[]>('get_duplicate_groups');
}

export async function cancelDuplicateScan(): Promise<void> {
  if (isDemoMode()) return mock.cancelDuplicateScan();
  return invokeCommand<void>('cancel_duplicate_scan');
}

export async function getDeleteStatus(): Promise<DeleteProgress> {
  if (isDemoMode()) {
    return { running: false, total: 0, done: 0, currentPath: '' };
  }
  return invokeCommand<DeleteProgress>('get_delete_status');
}

export async function getLargestFiles(options: {
  limit: number;
  category?: Category | 'all' | null;
  query?: string | null;
}): Promise<FileItem[]> {
  if (isDemoMode()) {
    return mock.getLargestFiles({
      limit: options.limit,
      category: options.category ?? null,
      query: options.query ?? null,
    });
  }
  return invokeCommand<FileItem[]>('get_largest_files', {
    limit: options.limit,
    category: options.category && options.category !== 'all' ? options.category : null,
    query: options.query || null,
  });
}

export async function getGroups(kind?: GroupKind): Promise<GroupItem[]> {
  if (isDemoMode()) return mock.getGroups(kind);
  return invokeCommand<GroupItem[]>('get_groups', kind ? { kind } : {});
}

export async function getDiskHealth(): Promise<DiskHealthReport | null> {
  if (isDemoMode()) return mock.getDiskHealth();
  return invokeCommand<DiskHealthReport | null>('get_disk_health');
}

export async function getCleanup(): Promise<CleanupSuggestion[]> {
  if (isDemoMode()) return mock.getCleanup();
  return invokeCommand<CleanupSuggestion[]>('get_cleanup');
}

export async function getApps(): Promise<AppItem[]> {
  if (isDemoMode()) return mock.getApps();
  return invokeCommand<AppItem[]>('get_apps');
}

export async function uninstallApp(name: string, version: string): Promise<void> {
  if (isDemoMode()) return mock.uninstallApp(name, version);
  return invokeCommand<void>('uninstall_app', { name, version });
}

export async function getNode(id: number): Promise<NodeInfo | null> {
  if (isDemoMode()) return mock.getNode(id);
  return invokeCommand<NodeInfo | null>('get_node', { id });
}

export async function getTreemap(options: {
  focus: number;
  width: number;
  height: number;
  grouping: boolean;
}): Promise<TreemapResult | null> {
  if (isDemoMode()) return mock.getTreemap(options);
  return invokeCommand<TreemapResult | null>('get_treemap', {
    focus: options.focus,
    width: Math.max(1, Math.round(options.width)),
    height: Math.max(1, Math.round(options.height)),
    grouping: options.grouping,
  });
}

export async function requestPermanentDelete(
  ids: number[],
  phrase: string,
): Promise<PermanentDeleteTicket> {
  if (isDemoMode()) {
    if (phrase.trim() !== 'DELETE') {
      throw new Error('Type DELETE to confirm a permanent delete.');
    }
    return { token: 'demo', expiresInMs: 120_000, count: ids.length };
  }
  return invokeCommand<PermanentDeleteTicket>('request_permanent_delete', { ids, phrase });
}

export async function deleteItems(
  ids: number[],
  mode: DeleteMode = 'trash',
  dryRun = false,
  confirmation?: string,
): Promise<DeleteResult> {
  if (isDemoMode()) return mock.deleteItems(ids, mode, dryRun);
  return invokeCommand<DeleteResult>('delete_items', { ids, mode, dryRun, confirmation });
}

export async function revealItem(id: number): Promise<void> {
  if (isDemoMode()) return mock.revealItem(id);
  return invokeCommand<void>('reveal_item', { id });
}

export async function openItem(id: number): Promise<void> {
  if (isDemoMode()) return mock.openItem(id);
  return invokeCommand<void>('open_item', { id });
}

export async function addCustomGroup(path: string): Promise<GroupItem[]> {
  if (isDemoMode()) return mock.addCustomGroup(path);
  return invokeCommand<GroupItem[]>('add_custom_group', { path });
}

export async function removeCustomGroup(path: string): Promise<GroupItem[]> {
  if (isDemoMode()) return mock.removeCustomGroup(path);
  return invokeCommand<GroupItem[]>('remove_custom_group', { path });
}

export async function checkUpdate(force = false): Promise<UpdateInfo | null> {
  if (isDemoMode()) return mock.checkUpdate(force);
  return invokeCommand<UpdateInfo | null>('check_update', { force });
}

export async function openReleasePage(): Promise<void> {
  if (isDemoMode()) return mock.openReleasePage();
  return invokeCommand<void>('open_release_page');
}

export async function exportSvg(options: {
  focus: number;
  width: number;
  height: number;
  grouping: boolean;
}): Promise<string | null> {
  if (isDemoMode()) return mock.exportSvg(options);
  return invokeCommand<string | null>('export_svg', {
    focus: options.focus,
    width: Math.max(1, Math.round(options.width)),
    height: Math.max(1, Math.round(options.height)),
    grouping: options.grouping,
  });
}

export async function getAiConfig(): Promise<AiConfigPublic> {
  if (isDemoMode()) return mock.getAiConfig();
  return invokeCommand<AiConfigPublic>('get_ai_config');
}

export async function saveAiConfig(input: AiConfigInput): Promise<AiConfigPublic> {
  if (isDemoMode()) return mock.saveAiConfig(input);
  return invokeCommand<AiConfigPublic>('save_ai_config', { input });
}

export async function saveAiProvider(input: AiProviderInput): Promise<AiConfigPublic> {
  if (isDemoMode()) return mock.saveAiProvider(input);
  return invokeCommand<AiConfigPublic>('save_ai_provider', { input });
}

export async function deleteAiProvider(providerId: string): Promise<AiConfigPublic> {
  if (isDemoMode()) return mock.deleteAiProvider(providerId);
  return invokeCommand<AiConfigPublic>('delete_ai_provider', { providerId });
}

export async function clearAiKey(providerId: string): Promise<AiConfigPublic> {
  if (isDemoMode()) return mock.clearAiKey(providerId);
  return invokeCommand<AiConfigPublic>('clear_ai_key', { providerId });
}

export async function listAiModels(providerId?: string | null): Promise<AiModel[]> {
  if (isDemoMode()) return mock.listAiModels(providerId);
  return invokeCommand<AiModel[]>('list_ai_models', { providerId: providerId ?? null });
}

export async function testAiConnection(providerId?: string | null): Promise<AiTestResult> {
  if (isDemoMode()) return mock.testAiConnection(providerId);
  return invokeCommand<AiTestResult>('test_ai_connection', { providerId: providerId ?? null });
}

export async function askAi(options: {
  nodeId: number;
  question?: string | null;
  mode: AiMode;
}): Promise<AiAnswer> {
  if (isDemoMode()) {
    return mock.askAi({
      nodeId: options.nodeId,
      question: options.question ?? null,
      mode: options.mode,
    });
  }
  return invokeCommand<AiAnswer>('ask_ai', {
    nodeId: options.nodeId,
    question: options.question ?? null,
    mode: options.mode,
  });
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Something went wrong.';
}
