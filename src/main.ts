import '@fontsource-variable/inter';
import './styles/tokens.css';
import './styles/overview.css';
import './styles/files.css';
import './styles/folders.css';
import './styles/cleanup.css';
import './styles/apps.css';
import './styles/health.css';
import './styles/changes.css';
import './styles/duplicates.css';
import './styles/map.css';
import './styles/settings.css';
import './styles/ai.css';
import './styles/update.css';
import './styles/states.css';

import * as api from './api';
import { renderDetailsPanel } from './components/details';
import {
  escapeHtml,
  formatBytes,
  formatCount,
  middleTruncate,
  pathIsEqual,
} from './format';
import { icon, logoMark } from './icons';
import { selection } from './store';
import {
  activeAiProvider,
  defaultScanPath,
  findListItem,
  groupToSelectable,
  isTypingTarget,
  state,
  VIEW_TITLES,
} from './state';
import type {
  AiConfigInput,
  AiConfigPublic,
  AiMode,
  AiProvider,
  AiProviderInput,
  Category,
  FolderFilter,
  Risk,
  ScanStatus,
  SelectableItem,
  SortKey,
  UpdateInfo,
  ViewName,
} from './types';
import { getLanguage, setLanguage, t } from './i18n';
import { failAiModal, openAiModal, resolveAiModal } from './ui/ai-modal';
import { openConfirmModal, openDeleteModal, openUninstallModal } from './ui/modal';
import { openHealthModal } from './ui/health-modal';
import { openChangesModal } from './ui/changes-modal';
import { openDriveModal } from './ui/drive-modal';
import { openDuplicatesModal } from './ui/duplicates-modal';
import { installDropZone } from './ui/drop-zone';
import { installScanRequests } from './ui/scan-requests';
import { openProviderModal } from './ui/provider-modal';
import { openUpdateModal } from './ui/update-modal';
import { showToast } from './ui/toast';
import { hideTooltip, moveTooltip, showTooltip } from './ui/tooltip';
import { categoryTooltip, renderOverview } from './views/overview';
import { renderFiles, renderFilesResults, updateFilesCount } from './views/files';
import { renderFolders } from './views/folders';
import { renderCleanup } from './views/cleanup';
import { renderApps, renderAppsResults, appsCountText } from './views/apps';
import { MapView, renderMapShell } from './views/map';
import { renderSettings } from './views/settings';
import { renderNoScan, renderWelcome } from './views/welcome';

const app = document.getElementById('app');
if (!app) throw new Error('App root not found');

const NAV_ITEMS: { view: Exclude<ViewName, 'settings'>; label: string }[] = [
  { view: 'overview', label: 'Overview' },
  { view: 'files', label: 'Files' },
  { view: 'folders', label: 'Folders' },
  { view: 'map', label: 'Map' },
  { view: 'cleanup', label: 'Cleanup' },
  { view: 'apps', label: 'Apps' },
];

function shellMarkup(): string {
  return `<div class="app-shell">
  <header class="topbar">
    <div class="shell-inner topbar-inner">
      <div class="brand" aria-label="Kerf">
        <span class="brand-mark">${logoMark(22)}</span>
        <span class="wordmark">Kerf</span>
      </div>
      <nav class="nav" aria-label="${escapeHtml(t('Views'))}">
        ${NAV_ITEMS.map(
          (item) =>
            `<button type="button" class="nav-tab" data-action="navigate" data-view="${item.view}">${escapeHtml(t(item.label))}</button>`,
        ).join('')}
      </nav>
      <div class="topbar-spacer"></div>
      <div class="free-pill" id="free-pill" title="${escapeHtml(t('Free space'))}">
        ${icon('hard-drive', { size: 13 })}
        <span id="free-text">— ${escapeHtml(t('free'))}</span>
      </div>
      <button type="button" class="icon-btn top-settings" id="settings-button" data-action="open-settings" aria-label="${escapeHtml(t('Open settings'))}" title="${escapeHtml(t('Settings'))}">
        ${icon('settings', { size: 16 })}
      </button>
      <button type="button" class="btn btn-primary scan-button" id="scan-button" data-action="scan-primary">${escapeHtml(t('Scan'))}</button>
    </div>
  </header>
  <main class="main" id="main" tabindex="-1">
    <div class="main-inner" id="main-inner"></div>
  </main>
  <footer class="footer">
    <div class="shell-inner footer-inner">
      <div class="footer-status">
        <span class="status-dot" id="status-dot" aria-hidden="true"></span>
        <span id="status-text">${escapeHtml(t('Ready'))}</span>
      </div>
      <div class="footer-hints" aria-label="${escapeHtml(t('Keyboard shortcuts'))}">
        <span><kbd>Esc</kbd> ${escapeHtml(t('clear'))}</span>
        <span class="hint-sep">·</span>
        <span><kbd>F5</kbd> ${escapeHtml(t('rescan'))}</span>
        <span class="hint-sep">·</span>
        <span><kbd>Del</kbd> ${escapeHtml(t('delete'))}</span>
      </div>
      <div class="footer-version">v${__APP_VERSION__} <span class="hint-sep">·</span> ${escapeHtml(t('local only'))}</div>
    </div>
  </footer>
</div>
<div class="selection-bar" id="selection-bar" role="region" aria-label="${escapeHtml(t('Selection'))}" aria-hidden="true">
  <div class="sel-summary">
    <span><strong id="sel-count">0</strong> <span id="sel-noun">${escapeHtml(t('items'))}</span> <span id="sel-state">${escapeHtml(t('selected.many'))}</span></span>
    <span class="sel-dot" aria-hidden="true">·</span>
    <span class="sel-free"><strong id="sel-bytes">0 B</strong> ${escapeHtml(t('to free'))}</span>
  </div>
  <div class="sel-actions">
    <button type="button" class="btn btn-sm btn-quiet" data-action="clear-selection">${escapeHtml(t('Clear'))}</button>
    <button type="button" class="btn btn-sm btn-danger-quiet" data-action="request-delete">
      ${icon('trash', { size: 13 })}<span>${escapeHtml(t('Move to Recycle Bin'))}</span>
    </button>
  </div>
</div>
<div id="modal-root"></div>
<div id="scan-root"></div>`;
}

app.innerHTML = shellMarkup();

let mainEl = document.getElementById('main') as HTMLElement | null;
let mainInner = document.getElementById('main-inner') as HTMLElement | null;
let selectionBar = document.getElementById('selection-bar');
let selCount = document.getElementById('sel-count');
let selNoun = document.getElementById('sel-noun');
let selState = document.getElementById('sel-state');
let selBytes = document.getElementById('sel-bytes');
let freeText = document.getElementById('free-text');
let freePill = document.getElementById('free-pill');
let scanButton = document.getElementById('scan-button') as HTMLButtonElement | null;
let settingsButton = document.getElementById('settings-button');
let statusText = document.getElementById('status-text');
let statusDot = document.getElementById('status-dot');
let scanRoot = document.getElementById('scan-root') as HTMLElement;

function cacheShellRefs(): void {
  mainEl = document.getElementById('main') as HTMLElement | null;
  mainInner = document.getElementById('main-inner') as HTMLElement | null;
  selectionBar = document.getElementById('selection-bar');
  selCount = document.getElementById('sel-count');
  selNoun = document.getElementById('sel-noun');
  selState = document.getElementById('sel-state');
  selBytes = document.getElementById('sel-bytes');
  freeText = document.getElementById('free-text');
  freePill = document.getElementById('free-pill');
  scanButton = document.getElementById('scan-button') as HTMLButtonElement | null;
  settingsButton = document.getElementById('settings-button');
  statusText = document.getElementById('status-text');
  statusDot = document.getElementById('status-dot');
  scanRoot = document.getElementById('scan-root') as HTMLElement;
}

cacheShellRefs();

function refreshShellMarkup(): void {
  document.documentElement.lang = getLanguage();
  if (!app) return;
  app.innerHTML = shellMarkup();
  cacheShellRefs();
}

function rebuildShell(): void {
  refreshShellMarkup();
  renderCurrentView();
}

if (!mainEl || !mainInner || !selectionBar) throw new Error('Shell not ready');

let mapView: MapView | null = null;
let filesSeq = 0;
let diskHealthSeq = 0;
let filesTimer = 0;
let rowAnchor: number | null = null;
let scanTimer = 0;
let scanPollBusy = false;
let scanFinishing = false;
let scanPreviousFocus: HTMLElement | null = null;
let settingsSaveTimer = 0;
let savedTimer = 0;
let hoverTipElement: HTMLElement | null = null;

/* ------------------------------------------------------------------ */
/* Routing                                                             */
/* ------------------------------------------------------------------ */

function parseView(value: string | null): ViewName | null {
  if (
    value === 'overview' ||
    value === 'files' ||
    value === 'folders' ||
    value === 'map' ||
    value === 'cleanup' ||
    value === 'apps' ||
    value === 'settings'
  ) {
    return value;
  }
  return null;
}

function updateUrl(view: ViewName, mode: 'push' | 'replace' | 'none' = 'push'): void {
  if (mode === 'none') return;
  const params = new URLSearchParams(window.location.search);
  params.set('view', view);
  const next = `${window.location.pathname}?${params.toString()}`;
  if (mode === 'replace') window.history.replaceState({}, '', next);
  else window.history.pushState({}, '', next);
}

function setView(view: ViewName, options: { force?: boolean; history?: 'push' | 'replace' | 'none' } = {}): void {
  if (view === state.view && !options.force) return;
  if (view === 'settings' && state.view !== 'settings') state.previousView = state.view;
  state.view = view;
  updateUrl(view, options.history ?? 'push');
  if (mainEl) mainEl.scrollTop = 0;
  renderCurrentView();
}

/* ------------------------------------------------------------------ */
/* Chrome                                                              */
/* ------------------------------------------------------------------ */

function currentFreeBytes(): number | null {
  if (state.overview?.freeBytes !== null && state.overview?.freeBytes !== undefined) return state.overview.freeBytes;
  const cDrive = state.drives.find((drive) => drive.mount.toUpperCase().startsWith('C:'));
  return cDrive?.free ?? state.drives[0]?.free ?? null;
}

function updateChrome(): void {
  const activeView = state.view;
  document.querySelectorAll<HTMLElement>('.nav-tab').forEach((tab) => {
    const isActive = tab.dataset.view === activeView;
    tab.classList.toggle('is-active', isActive);
    if (isActive) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  });

  settingsButton?.classList.toggle('is-active', activeView === 'settings');
  settingsButton?.setAttribute('aria-pressed', String(activeView === 'settings'));

  const free = currentFreeBytes();
  if (freeText) freeText.textContent = free === null ? `— ${t('free')}` : t('{size} free', { size: formatBytes(free) });
  if (freePill) {
    const root = state.overview?.summary.root ?? state.drives[0]?.mount ?? 'disk';
    freePill.title = free === null ? t('Free space') : t('{size} free on {root}', { size: formatBytes(free), root });
    freePill.setAttribute('aria-label', freePill.title);
  }

  if (scanButton) {
    scanButton.disabled = state.scanning || !state.booted;
    scanButton.classList.toggle('is-loading', state.scanning);
    scanButton.innerHTML = state.scanning
      ? `<span class="button-spinner" aria-hidden="true"></span><span>${escapeHtml(t('Scanning…'))}</span>`
      : `<span>${escapeHtml(t('Scan'))}</span>`;
  }

  if (statusText) {
    if (state.scanning && state.scanStatus) {
      statusText.textContent = t('Scanning · {n} files', { n: formatCount(state.scanStatus.files) });
    } else if (state.scanning) {
      statusText.textContent = t('Scanning…');
    } else {
      statusText.textContent = t('Ready');
    }
  }
  statusDot?.classList.toggle('is-busy', state.scanning);

  const title =
    activeView === 'overview'
      ? 'Kerf'
      : `Kerf — ${t(VIEW_TITLES[activeView])}`;
  document.title = title;
}

function updateSelectionBar(): void {
  const count = selection.count;
  const visible = count > 0;
  selectionBar?.classList.toggle('is-visible', visible);
  selectionBar?.setAttribute('aria-hidden', String(!visible));
  if (selectionBar) {
    if (visible) selectionBar.removeAttribute('inert');
    else selectionBar.setAttribute('inert', '');
  }
  if (selCount) selCount.textContent = String(count);
  if (selNoun) selNoun.textContent = t(count === 1 ? 'item' : 'items');
  if (selState) selState.textContent = t(count === 1 ? 'selected.one' : 'selected.many');
  if (selBytes) selBytes.textContent = formatBytes(selection.bytes);
}

function setBackgroundInert(inert: boolean): void {
  document.querySelectorAll<HTMLElement>('.app-shell').forEach((element) => {
    if (inert) element.setAttribute('inert', '');
    else element.removeAttribute('inert');
  });
  if (selectionBar) {
    if (inert) selectionBar.setAttribute('inert', '');
    else if (selectionBar.classList.contains('is-visible')) selectionBar.removeAttribute('inert');
    else selectionBar.setAttribute('inert', '');
  }
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function renderCurrentView(): void {
  if (!mainInner) return;
  mapView?.dispose();
  mapView = null;

  const fixed = state.view === 'files' || state.view === 'map';
  mainEl?.classList.toggle('is-fixed', fixed);

  let html = '';
  if (state.view === 'settings') {
    html = renderSettings();
  } else if (!state.overview) {
    html = state.view === 'overview' ? renderWelcome() : renderNoScan(state.view);
  } else if (state.view === 'overview') {
    html = renderOverview(state.overview);
  } else if (state.view === 'files') {
    html = renderFiles();
  } else if (state.view === 'folders') {
    html = renderFolders();
  } else if (state.view === 'map') {
    html = renderMapShell();
  } else if (state.view === 'cleanup') {
    html = renderCleanup();
  } else if (state.view === 'apps') {
    html = renderApps();
  }

  mainInner.innerHTML = html;

  if (state.view === 'map' && state.overview) {
    mapView = new MapView({
      requestDelete: () => requestDeleteSelection(),
    });
    mapView.mount();
  }

  if (state.view === 'files' && state.overview && !state.filesLoaded && !state.filesLoading) {
    void loadFiles();
  }

  if (
    state.view === 'cleanup' &&
    state.overview &&
    !state.cleanupLoaded &&
    !state.cleanupLoading
  ) {
    void loadCleanup();
  }

  if (state.view === 'apps' && state.overview && !state.appsLoaded && !state.appsLoading) {
    void loadApps();
  }

  if (
    state.view === 'overview' &&
    state.overview &&
    !state.diskHealthLoaded &&
    !state.diskHealthLoading
  ) {
    void loadDiskHealth();
  }

  updateChrome();
  updateSelectionBar();
  syncSelectionUI();
  updateDetails();
}

function syncSelectionUI(): void {
  document.querySelectorAll<HTMLElement>('[data-row-id]').forEach((row) => {
    const id = Number(row.dataset.rowId);
    const selected = selection.has(id);
    row.classList.toggle('is-selected', selected);
    row.setAttribute('aria-selected', String(selected));
    const checkbox = row.querySelector<HTMLElement>('.check');
    if (checkbox) {
      checkbox.classList.toggle('is-checked', selected);
      checkbox.setAttribute('aria-checked', String(selected));
    }
  });

  document.querySelectorAll<HTMLElement>('[data-group-card]').forEach((card) => {
    const id = Number(card.dataset.groupCard);
    card.classList.toggle('is-selected', selection.has(id));
  });

  document.querySelectorAll<HTMLElement>('[data-cleanup-row]').forEach((row) => {
    const id = Number(row.dataset.cleanupRow);
    const item = resolveSelectable(id);
    const covering = item ? selection.covering(item) : null;
    const selected = selection.has(id) || !!covering;
    const covered = !!covering && !selection.has(id);
    row.classList.toggle('is-selected', selected);
    row.classList.toggle('is-covered', covered);
    row.setAttribute('aria-selected', String(selected));
    const checkbox = row.querySelector<HTMLElement>('.check');
    if (!checkbox) return;
    checkbox.classList.toggle('is-checked', selected);
    checkbox.classList.toggle('is-covered', covered);
    checkbox.setAttribute('aria-checked', String(selected));
    const label = covered
      ? t('Included in {name}', { name: t(covering?.name ?? '') })
      : t('Select {name}', { name: t(item?.name ?? '') });
    checkbox.setAttribute('aria-label', label);
    checkbox.title = label;
  });
}

function updateDetails(): void {
  if (!state.overview) return;
  const active = document.activeElement as HTMLElement | null;
  const detailsSlot = active?.closest('.details-slot');
  const activeAction = detailsSlot ? active?.dataset.action : undefined;
  const activeId = detailsSlot ? active?.dataset.id : undefined;

  if (state.view === 'overview') {
    const slot = document.getElementById('overview-details');
    if (slot) {
      slot.innerHTML = renderDetailsPanel({
        item: selection.last,
        overview: state.overview,
        groups: state.groups,
        variant: 'overview',
      });
    }
  } else if (state.view === 'files') {
    const slot = document.getElementById('files-details');
    if (slot) {
      slot.innerHTML = renderDetailsPanel({
        item: selection.last,
        overview: state.overview,
        groups: state.groups,
        variant: 'files',
      });
    }
  } else {
    return;
  }

  if (activeAction && activeId) {
    const selector = `[data-action="${activeAction}"][data-id="${activeId}"]`;
    const replacement = document.querySelector<HTMLElement>(`#${state.view === 'overview' ? 'overview-details' : 'files-details'} ${selector}`);
    replacement?.focus({ preventScroll: true });
  }
}

selection.subscribe(() => {
  updateSelectionBar();
  syncSelectionUI();
  updateDetails();
});

/* ------------------------------------------------------------------ */
/* Files                                                               */
/* ------------------------------------------------------------------ */

function sortFiles(): void {
  const sorted = [...state.files];
  if (state.filesSort === 'name') {
    sorted.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  } else if (state.filesSort === 'modified') {
    sorted.sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0));
  } else {
    sorted.sort((a, b) => b.size - a.size);
  }
  state.files = sorted;
}

function refreshFilesResults(): void {
  if (state.view !== 'files') return;
  const host = document.getElementById('files-results');
  if (host) host.innerHTML = renderFilesResults();
  updateFilesCount();
}

async function loadFiles(): Promise<void> {
  if (!state.overview) return;
  const seq = ++filesSeq;
  state.filesLoading = true;
  updateFilesCount();
  const count = document.getElementById('files-count');
  if (count) count.textContent = t('Searching…');
  try {
    const results = await api.getLargestFiles({
      limit: 500,
      category: state.filesCategory,
      query: state.filesQuery.trim() || null,
    });
    if (seq !== filesSeq) return;
    state.files = results;
    sortFiles();
    state.filesLoading = false;
    state.filesLoaded = true;
    rowAnchor = null;
    refreshFilesResults();
  } catch (error) {
    if (seq !== filesSeq) return;
    state.filesLoading = false;
    state.filesLoaded = true;
    refreshFilesResults();
    showToast({
      kind: 'error',
      title: t('Could not load files'),
      message: api.errorMessage(error),
    });
  }
}

function queueFilesFetch(): void {
  if (filesTimer) window.clearTimeout(filesTimer);
  filesTimer = window.setTimeout(() => {
    void loadFiles();
  }, 250);
}

async function loadCleanup(): Promise<void> {
  if (!state.overview) return;
  state.cleanupLoading = true;
  try {
    state.cleanup = await api.getCleanup();
    state.cleanupLoaded = true;
  } catch (error) {
    state.cleanupLoaded = true;
    showToast({
      kind: 'error',
      title: t('Could not load cleanup suggestions'),
      message: api.errorMessage(error),
    });
  } finally {
    state.cleanupLoading = false;
    if (state.view === 'cleanup') renderCurrentView();
  }
}

async function loadApps(): Promise<void> {
  if (!state.overview) return;
  state.appsLoading = true;
  try {
    state.apps = await api.getApps();
    state.appsLoaded = true;
  } catch (error) {
    state.appsLoaded = true;
    showToast({
      kind: 'error',
      title: t('Could not read installed apps'),
      message: api.errorMessage(error),
    });
  } finally {
    state.appsLoading = false;
    if (state.view === 'apps') renderCurrentView();
  }
}

async function loadDiskHealth(): Promise<void> {
  if (!state.overview) return;
  const seq = ++diskHealthSeq;
  state.diskHealthLoading = true;
  state.diskHealthError = null;
  try {
    const report = await api.getDiskHealth();
    if (seq !== diskHealthSeq) return;
    state.diskHealth = report;
    state.diskHealthLoaded = true;
  } catch (error) {
    if (seq !== diskHealthSeq) return;
    state.diskHealthLoaded = true;
    state.diskHealthError = api.errorMessage(error);
  } finally {
    if (seq === diskHealthSeq) {
      state.diskHealthLoading = false;
      if (state.view === 'overview') renderCurrentView();
    }
  }
}

function updateSearchClearButton(): void {
  const clear = document.querySelector<HTMLElement>('.search-clear');
  if (clear) clear.classList.toggle('is-hidden', !state.filesQuery);
}

function focusFilesSearch(): void {
  if (state.view !== 'files') setView('files');
  window.requestAnimationFrame(() => {
    const input = document.getElementById('files-search') as HTMLInputElement | null;
    input?.focus();
    input?.select();
  });
}

/* ------------------------------------------------------------------ */
/* Row selection                                                       */
/* ------------------------------------------------------------------ */

function resolveSelectable(id: number): SelectableItem | null {
  return findListItem(id);
}

function selectRowElement(row: HTMLElement, mode: 'plain' | 'toggle' | 'range'): void {
  const id = Number(row.dataset.rowId);
  const item = resolveSelectable(id);
  if (!item) return;
  if (state.view === 'files') {
    const index = Number(row.dataset.rowIndex);
    if (mode === 'range') {
      if (rowAnchor === null || Number.isNaN(index)) {
        selection.clear();
        selection.add(item);
      } else {
        const start = Math.min(rowAnchor, index);
        const end = Math.max(rowAnchor, index);
        const range = state.files.slice(start, end + 1);
        selection.addRange(range, false);
      }
      return;
    }
    if (!Number.isNaN(index)) rowAnchor = index;
  }
  if (mode === 'toggle') selection.toggle(item);
  else {
    selection.clear();
    selection.add(item);
  }
}

function handleRowClick(row: HTMLElement, event: MouseEvent): void {
  const mode = event.ctrlKey || event.metaKey ? 'toggle' : event.shiftKey && state.view === 'files' ? 'range' : 'plain';
  selectRowElement(row, mode);
}

/* ------------------------------------------------------------------ */
/* Category filtering                                                  */
/* ------------------------------------------------------------------ */

function applyOverviewFilter(category: Category | null): void {
  state.overviewFilter = category;
  document.querySelectorAll<HTMLElement>('.cat-seg').forEach((segment) => {
    const isActive = category === segment.dataset.category;
    const dim = category !== null && !isActive;
    segment.classList.toggle('is-filter', isActive);
    segment.classList.toggle('is-dim', dim);
    segment.setAttribute('aria-pressed', String(isActive));
  });
  document.querySelectorAll<HTMLElement>('.legend-item').forEach((item) => {
    const isActive = category === item.dataset.category;
    item.classList.toggle('is-active', isActive);
    item.classList.toggle('is-dim', category !== null && !isActive);
    item.setAttribute('aria-pressed', String(isActive));
  });
  const clear = document.querySelector<HTMLElement>('.legend-clear');
  if (clear) clear.hidden = category === null;
  hideTooltip();
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

function autoThreadCount(): number {
  return Math.max(1, Math.floor((navigator.hardwareConcurrency || 8) / 2));
}

function showSaved(): void {
  const saved = document.getElementById('settings-saved');
  if (!saved) return;
  saved.classList.add('is-visible');
  if (savedTimer) window.clearTimeout(savedTimer);
  savedTimer = window.setTimeout(() => saved.classList.remove('is-visible'), 1600);
}

function scheduleSettingsSave(delay = 220): void {
  if (settingsSaveTimer) window.clearTimeout(settingsSaveTimer);
  settingsSaveTimer = window.setTimeout(async () => {
    try {
      const saved = await api.saveSettings(state.settings);
      state.settings = saved;
      showSaved();
    } catch (error) {
      showToast({ kind: 'error', title: t('Settings not saved'), message: api.errorMessage(error) });
    }
  }, delay);
}

/* ------------------------------------------------------------------ */
/* Update check                                                        */
/* ------------------------------------------------------------------ */

let updateRetryTimer = 0;
let updateRetryCount = 0;

function updateNoticeBlocked(): boolean {
  if (state.scanning) return true;
  const root = document.getElementById('modal-root');
  return Boolean(root && root.childElementCount > 0);
}

function showUpdate(info: UpdateInfo): void {
  if (updateNoticeBlocked()) {
    if (updateRetryCount >= 16) return;
    updateRetryCount += 1;
    if (updateRetryTimer) window.clearTimeout(updateRetryTimer);
    updateRetryTimer = window.setTimeout(() => showUpdate(info), 15_000);
    return;
  }
  updateRetryCount = 0;
  openUpdateModal(info, {
    onDownload: () => api.openReleasePage(),
    onSkip: () => {
      state.settings.dismissedVersion = info.latest;
      scheduleSettingsSave(0);
    },
  });
}

async function checkForUpdates(force = false): Promise<void> {
  if (state.demo) {
    if (force) {
      showToast({
        kind: 'info',
        title: t('Updates'),
        message: t('The browser demo cannot check for updates.'),
      });
    }
    return;
  }
  if (state.updateChecking) return;
  state.updateChecking = true;
  if (state.view === 'settings') renderCurrentView();
  try {
    const info = await api.checkUpdate(force);
    if (force) state.settings.lastUpdateCheck = new Date().toISOString();
    if (info) {
      showUpdate(info);
    } else if (force) {
      showToast({
        title: t('You are up to date'),
        message: t('v{version} is the latest release.', { version: __APP_VERSION__ }),
      });
    }
  } catch (error) {
    if (force) {
      showToast({
        kind: 'error',
        title: t('Could not check for updates'),
        message: api.errorMessage(error),
      });
    }
  } finally {
    state.updateChecking = false;
    if (state.view === 'settings') renderCurrentView();
  }
}

/* ------------------------------------------------------------------ */
/* AI assistant                                                        */
/* ------------------------------------------------------------------ */

function aiInputFromState(overrides: Partial<AiConfigInput> = {}): AiConfigInput {
  const ai = state.ai;
  return {
    enabled: ai?.enabled ?? false,
    consent: ai?.consent ?? false,
    redactPaths: ai?.redactPaths ?? true,
    activeProvider: ai?.activeProvider ?? 'opencode',
    ...overrides,
  };
}

function currentAiProvider(): AiProvider | null {
  return activeAiProvider(state.ai);
}

function providerToInput(
  provider: AiProvider,
  overrides: Partial<AiProviderInput> = {},
): AiProviderInput {
  return {
    id: provider.id,
    name: provider.name,
    kind: provider.kind,
    baseUrl: provider.baseUrl,
    auth: provider.auth,
    model: provider.model,
    modelPlan: provider.modelPlan,
    isLocal: provider.isLocal,
    ...overrides,
  };
}

async function saveAiSettings(
  input: AiConfigInput,
  options: { toast?: boolean } = {},
): Promise<AiConfigPublic | null> {
  state.aiBusy = true;
  renderCurrentView();
  try {
    const ai = await api.saveAiConfig(input);
    state.ai = ai;
    state.aiStatus = ai.enabled ? t('Ready') : t('Disabled');
    if (options.toast) showToast({ title: t('AI settings saved') });
    return ai;
  } catch (error) {
    showToast({ kind: 'error', title: t('AI settings not saved'), message: api.errorMessage(error) });
    return null;
  } finally {
    state.aiBusy = false;
    renderCurrentView();
  }
}

async function saveAiProviderConfig(
  input: AiProviderInput,
  options: { toast?: boolean } = {},
): Promise<AiConfigPublic | null> {
  state.aiBusy = true;
  renderCurrentView();
  try {
    const ai = await api.saveAiProvider(input);
    state.ai = ai;
    state.aiStatus = ai.enabled ? t('Ready') : t('Disabled');
    if (options.toast) showToast({ title: t('Provider saved') });
    return ai;
  } catch (error) {
    showToast({ kind: 'error', title: t('Provider not saved'), message: api.errorMessage(error) });
    return null;
  } finally {
    state.aiBusy = false;
    renderCurrentView();
  }
}

async function refreshAiModels(providerId?: string): Promise<void> {
  const provider = currentAiProvider();
  const id = providerId ?? provider?.id;
  if (!provider || !id) return;
  if (provider.auth !== 'none' && !provider.hasKey) {
    showToast({
      kind: 'info',
      title: t('API key required'),
      message: t('Save the API key for {provider} first.', { provider: provider.name }),
    });
    return;
  }
  state.aiBusy = true;
  state.aiStatus = t('Loading models…');
  renderCurrentView();
  try {
    const models = await api.listAiModels(id);
    if (state.ai) {
      state.ai = {
        ...state.ai,
        providers: state.ai.providers.map((entry) =>
          entry.id === id ? { ...entry, models } : entry,
        ),
      };
    }
    state.aiStatus = t('{n} models loaded', { n: models.length });
    showToast({
      title: t('Models loaded'),
      message: t('{n} chat models available for {provider}.', { n: models.length, provider: provider.name }),
    });
  } catch (error) {
    state.aiStatus = null;
    showToast({ kind: 'error', title: t('Could not load models'), message: api.errorMessage(error) });
  } finally {
    state.aiBusy = false;
    renderCurrentView();
  }
}

async function saveAiKey(): Promise<void> {
  const provider = currentAiProvider();
  const input = document.getElementById('ai-api-key') as HTMLInputElement | null;
  const key = input?.value.trim() ?? '';
  if (!provider) return;
  if (!key && !provider.hasKey && provider.auth !== 'none') {
    showToast({
      kind: 'error',
      title: t('API key required'),
      message: t('Paste the API key for {provider}.', { provider: provider.name }),
    });
    return;
  }
  const saved = await saveAiProviderConfig(
    providerToInput(provider, { apiKey: key || null }),
    { toast: true },
  );
  if (saved && provider.auth !== 'none') {
    await refreshAiModels(provider.id);
  }
}

async function clearAiKeyFlow(): Promise<void> {
  const provider = currentAiProvider();
  if (!provider) return;
  state.aiBusy = true;
  renderCurrentView();
  try {
    state.ai = await api.clearAiKey(provider.id);
    state.aiStatus = t('Key removed');
    showToast({
      title: t('API key removed'),
      message: t('{provider} is no longer ready.', { provider: provider.name }),
    });
  } catch (error) {
    showToast({ kind: 'error', title: t('Could not remove the API key'), message: api.errorMessage(error) });
  } finally {
    state.aiBusy = false;
    renderCurrentView();
  }
}

async function testAiConnectionFlow(): Promise<void> {
  const provider = currentAiProvider();
  if (!provider) return;
  state.aiBusy = true;
  state.aiStatus = t('Testing…');
  renderCurrentView();
  try {
    const result = await api.testAiConnection(provider.id);
    state.aiStatus = result.ok
      ? `Connected · ${result.providerName} · ${result.model} · ${result.latencyMs} ms`
      : result.message;
    showToast({
      kind: result.ok ? 'success' : 'error',
      title: result.ok ? t('AI connection works') : t('AI connection failed'),
      message: result.message,
    });
  } catch (error) {
    state.aiStatus = null;
    showToast({ kind: 'error', title: t('AI connection failed'), message: api.errorMessage(error) });
  } finally {
    state.aiBusy = false;
    renderCurrentView();
  }
}

async function toggleAiEnabled(): Promise<void> {
  const next = !(state.ai?.enabled ?? false);
  const provider = currentAiProvider();
  if (next) {
    if (!state.ai?.consent) {
      showToast({
        kind: 'info',
        title: t('Confirm the privacy notice'),
        message: t('Tick the notice in the AI card before enabling the assistant.'),
      });
      return;
    }
    if (!provider) {
      showToast({ kind: 'info', title: t('No provider'), message: t('Add an AI provider first.') });
      return;
    }
    if (provider.auth !== 'none' && !provider.hasKey) {
      showToast({
        kind: 'info',
        title: 'API key required',
        message: `Save the API key for ${provider.name} first.`,
      });
      return;
    }
    if (!provider.model) {
      showToast({
        kind: 'info',
        title: t('Select a model'),
        message: t('Choose a model for {provider} first.', { provider: provider.name }),
      });
      return;
    }
  }
  await saveAiSettings(aiInputFromState({ enabled: next }));
}

async function toggleAiConsent(consent: boolean): Promise<void> {
  await saveAiSettings(
    aiInputFromState({ consent, enabled: consent ? (state.ai?.enabled ?? false) : false }),
  );
}

async function selectAiProvider(providerId: string): Promise<void> {
  const ai = state.ai;
  if (!ai || !ai.providers.some((provider) => provider.id === providerId)) return;
  const next = ai.providers.find((provider) => provider.id === providerId);
  if (!next) return;
  const ready = Boolean(
    ai.consent && (next.auth === 'none' || next.hasKey) && next.model,
  );
  const enabled = Boolean(ai.enabled && ready);
  await saveAiSettings(aiInputFromState({ activeProvider: providerId, enabled }));
  if (enabled) state.aiStatus = t('Ready · {provider}', { provider: next.name });
}

async function handleAiModelChange(value: string): Promise<void> {
  const provider = currentAiProvider();
  if (!provider || !value) return;
  let model = value;
  let modelPlan = provider.modelPlan;
  if (provider.kind === 'open_code') {
    const separator = value.indexOf('::');
    if (separator <= 0) return;
    modelPlan = value.slice(0, separator);
    model = value.slice(separator + 2);
  }
  if (!model) return;
  await saveAiProviderConfig(providerToInput(provider, { model, modelPlan }));
}

async function saveAiManualModel(): Promise<void> {
  const provider = currentAiProvider();
  const input = document.getElementById('ai-model-manual') as HTMLInputElement | null;
  const model = input?.value.trim() ?? '';
  if (!provider || !model) {
    showToast({ kind: 'info', title: t('Model required'), message: t('Type a model ID first.') });
    return;
  }
  let modelPlan = provider.modelPlan;
  if (provider.kind === 'open_code') {
    const match = provider.models.find((entry) => entry.id === model);
    modelPlan = match?.provider ?? provider.modelPlan ?? null;
    if (modelPlan !== 'opencode' && modelPlan !== 'opencode-go') modelPlan = null;
  }
  await saveAiProviderConfig(providerToInput(provider, { model, modelPlan }));
}

function openAddProviderFlow(): void {
  const existing = new Set(state.ai?.providers.map((provider) => provider.id) ?? []);
  openProviderModal({
    existingIds: [...existing],
    onSave: async (input) => {
      const saved = await api.saveAiProvider(input);
      const added = saved.providers.find((provider) => !existing.has(provider.id));
      if (added) {
        state.ai = await api.saveAiConfig({
          enabled: false,
          consent: saved.consent,
          redactPaths: saved.redactPaths,
          activeProvider: added.id,
        });
      } else {
        state.ai = saved;
      }
      state.aiStatus = t('Provider added');
      showToast({ title: t('Provider added'), message: added?.name ?? input.name });
      renderCurrentView();
    },
  });
}

function openEditProviderFlow(): void {
  const provider = currentAiProvider();
  if (!provider) return;
  openProviderModal({
    provider,
    onSave: async (input) => {
      state.ai = await api.saveAiProvider(input);
      state.aiStatus = t('Provider saved');
      showToast({ title: t('Provider saved'), message: input.name });
      renderCurrentView();
    },
  });
}

function deleteAiProviderFlow(): void {
  const provider = currentAiProvider();
  const ai = state.ai;
  if (!provider || !ai || ai.providers.length <= 1) return;
  openConfirmModal({
    title: t('Remove {provider}?', { provider: provider.name }),
    message: t('Its saved API key will be deleted. If it is the active provider, the assistant will switch to another one.'),
    confirmLabel: t('Remove provider'),
    danger: true,
    onConfirm: async () => {
      state.ai = await api.deleteAiProvider(provider.id);
      state.aiStatus = t('Provider removed');
      showToast({ title: t('Provider removed'), message: provider.name });
      renderCurrentView();
    },
  });
}

async function askAiFlow(id: number, mode: AiMode, question?: string): Promise<void> {
  const item = resolveSelectable(id);
  if (!item || document.querySelector('.modal-overlay')) return;
  const ai = state.ai;
  const provider = currentAiProvider();
  if (!ai?.enabled) {
    showToast({
      kind: 'info',
      title: t('AI assistant is off'),
      message: t('Enable it in Settings and configure a provider.'),
    });
    return;
  }
  if (!provider) {
    showToast({ kind: 'info', title: t('No provider'), message: t('Add an AI provider in Settings.') });
    return;
  }
  if (provider.auth !== 'none' && !provider.hasKey) {
    showToast({
      kind: 'info',
      title: t('API key required'),
      message: t('Add the API key for {provider} in Settings.', { provider: provider.name }),
    });
    return;
  }
  if (!provider.model) {
    showToast({
      kind: 'info',
      title: t('Select a model'),
      message: t('Choose a model for {provider} in Settings.', { provider: provider.name }),
    });
    return;
  }
  openAiModal(item, mode);
  try {
    const answer = await api.askAi({ nodeId: id, question: question?.trim() || null, mode });
    resolveAiModal(answer);
  } catch (error) {
    failAiModal(api.errorMessage(error));
  }
}

/* ------------------------------------------------------------------ */
/* Custom groups                                                       */
/* ------------------------------------------------------------------ */

async function addCustomGroupFlow(): Promise<void> {
  if (state.scanning) return;
  try {
    const path = await api.pickFolder();
    if (!path) return;
    const groups = await api.addCustomGroup(path);
    state.groups = groups;
    if (!state.settings.customGroups.some((entry) => pathIsEqual(entry, path))) {
      state.settings.customGroups = [...state.settings.customGroups, path];
      void api.saveSettings(state.settings).catch(() => undefined);
    }
    if (state.overview) {
      state.overview.groups = groups.slice(0, 6);
    } else {
      const overview = await api.getOverview();
      if (overview) {
        state.overview = overview;
        selection.setRoot(overview.summary.root);
      }
    }
    showToast({
      kind: 'success',
      title: t('Group added'),
      message: t('{path} now behaves like an app.', { path: middleTruncate(path, 58) }),
    });
    renderCurrentView();
  } catch (error) {
    showToast({ kind: 'error', title: t('Could not add group'), message: api.errorMessage(error) });
  }
}

async function removeCustomGroupFlow(path: string): Promise<void> {
  try {
    const groups = await api.removeCustomGroup(path);
    state.groups = groups;
    state.settings.customGroups = state.settings.customGroups.filter((entry) => !pathIsEqual(entry, path));
    if (state.overview) state.overview.groups = groups.slice(0, 6);
    await api.saveSettings(state.settings).catch(() => undefined);
    showToast({ title: t('Group removed'), message: middleTruncate(path, 64) });
    renderCurrentView();
  } catch (error) {
    showToast({ kind: 'error', title: t('Could not remove group'), message: api.errorMessage(error) });
  }
}

/* ------------------------------------------------------------------ */
/* Deletion                                                            */
/* ------------------------------------------------------------------ */

async function toggleShellIntegration(): Promise<void> {
  if (state.demo || state.contextMenuBusy) return;
  const enabled = state.contextMenu?.state === 'enabled';
  state.contextMenuBusy = true;
  renderCurrentView();
  try {
    state.contextMenu = await api.setContextMenu(!enabled);
    showToast({
      title: t(enabled ? 'Explorer integration disabled' : 'Explorer integration enabled'),
      message: t(
        enabled
          ? 'The context menu entry was removed from your user account.'
          : 'Right-click a folder or drive to analyze it with Kerf.',
      ),
    });
  } catch (error) {
    showToast({
      kind: 'error',
      title: t('Could not update the Explorer integration'),
      message: api.errorMessage(error),
    });
  } finally {
    state.contextMenuBusy = false;
    renderCurrentView();
  }
}

async function refreshAfterMutation(): Promise<void> {
  state.filesLoaded = false;
  state.files = [];
  state.filesLoading = false;
  state.cleanupLoaded = false;
  state.cleanup = [];
  state.cleanupLoading = false;
  state.appsLoaded = false;
  state.apps = [];
  state.appsLoading = false;
  state.diskHealth = null;
  state.diskHealthLoaded = false;
  state.diskHealthLoading = false;
  state.diskHealthError = null;
  diskHealthSeq += 1;
  const [overview, groups, drives, changes] = await Promise.all([
    api.getOverview(),
    api.getGroups(),
    api.listDrives(),
    api.getChanges().catch(() => null),
  ]);
  state.overview = overview;
  state.changes = changes;
  state.groups = groups;
  state.drives = drives;
  if (overview) {
    selection.setRoot(overview.summary.root);
    state.settings.lastRoot = overview.summary.root;
    if (state.overviewFilter && !overview.categories.some((entry) => entry.category === state.overviewFilter)) {
      state.overviewFilter = null;
    }
  } else {
    state.overviewFilter = null;
  }
  renderCurrentView();
}

function requestDeleteSelection(): void {
  if (document.querySelector('.modal-overlay') || state.scanning) return;
  const items = selection.list();
  if (items.length === 0) return;
  openDeleteModal(items, {
    dryRun: state.settings.dryRun,
    onConfirm: async (mode, phrase) => {
      try {
        const ids = items.map((item) => item.id);
        // The backend refuses a permanent delete without a ticket bound to
        // this selection; the typed phrase is checked there, not just here.
        const confirmation =
          mode === 'permanent' && !state.settings.dryRun
            ? (await api.requestPermanentDelete(ids, phrase)).token
            : undefined;
        const result = await api.deleteItems(ids, mode, state.settings.dryRun, confirmation);
        if (result.dryRun) {
          showToast({
            kind: 'info',
            title: t('Dry run: {size} would be freed', { size: formatBytes(result.freed) }),
            message: t(items.length === 1 ? '{n} item was not touched.' : '{n} items were not touched.', { n: items.length }),
          });
        } else {
          selection.clear();
          try {
            await refreshAfterMutation();
          } catch (error) {
            showToast({
              kind: 'error',
              title: t('Could not refresh the view'),
              message: api.errorMessage(error),
            });
          }
          if (result.deleted.length > 0) {
            const permanent = mode === 'permanent';
            showToast({
              kind: 'success',
              title: t('Freed {size}', { size: formatBytes(result.freed) }),
              message: t(
                result.deleted.length === 1 ? '{n} item was {action}.' : '{n} items were {action}.',
                {
                  n: result.deleted.length,
                  action: t(permanent ? 'permanently deleted' : 'moved to the Recycle Bin'),
                },
              ),
            });
          }
        }
        if (result.failures.length > 0) {
          showToast({
            kind: 'error',
            title: t(result.failures.length === 1 ? '{n} item was not removed' : '{n} items were not removed', { n: result.failures.length }),
            message: result.failures[0]?.error ?? t('The item may be locked or already gone.'),
          });
        }
      } catch (error) {
        showToast({ kind: 'error', title: t('Deletion failed'), message: api.errorMessage(error) });
        throw error;
      }
    },
  });
}

function requestDeleteItem(id: number): void {
  const item = resolveSelectable(id);
  if (!item) return;
  if (selection.isProtected(item)) {
    showToast({ kind: 'error', title: t('Protected item'), message: t('The scan root cannot be deleted.') });
    return;
  }
  selection.clear();
  if (!selection.add(item)) return;
  requestDeleteSelection();
}

/* ------------------------------------------------------------------ */
/* Scanning                                                            */
/* ------------------------------------------------------------------ */

function createScanOverlay(root: string): void {
  scanPreviousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const expected = state.scanExpectedBytes;
  scanRoot.innerHTML = `<div class="overlay scan-overlay" role="dialog" aria-modal="true" aria-labelledby="scan-title">
    <div class="scan-card">
      <span class="scan-sheen" aria-hidden="true"></span>
      <div class="scan-head">
        <div class="scan-eyebrow"><span class="scan-pulse" aria-hidden="true"></span><span id="scan-title">${escapeHtml(t('Scanning'))}</span></div>
        <div class="scan-root" title="${escapeHtml(root)}">${icon('hard-drive', { size: 12 })}<span>${escapeHtml(middleTruncate(root, 56))}</span></div>
      </div>
      <div class="scan-count"><strong id="scan-file-count">0</strong><span>${escapeHtml(t('files'))}</span></div>
      <div class="scan-current" id="scan-current-path">${escapeHtml(t('Preparing the walk…'))}</div>
      <div class="scan-progress${expected <= 0 ? ' is-indeterminate' : ''}" id="scan-progress" role="progressbar" aria-label="${escapeHtml(t('Scan progress'))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
        <span id="scan-progress-fill"></span>
      </div>
      <div class="scan-meta">
        <span id="scan-bytes">0 B</span>
        <span class="scan-meta-dot" aria-hidden="true">·</span>
        <span id="scan-dirs">0 ${escapeHtml(t('folders'))}</span>
        <span class="scan-meta-dot" aria-hidden="true">·</span>
        <span id="scan-elapsed">0.0s ${escapeHtml(t('elapsed'))}</span>
      </div>
      <div class="scan-actions">
        <span class="scan-errors" id="scan-errors">${icon('shield-check', { size: 12 })}<span>${escapeHtml(t('Indexing locally'))}</span></span>
        <button type="button" class="btn btn-secondary" data-action="scan-cancel">${escapeHtml(t('Cancel scan'))}</button>
      </div>
    </div>
  </div>`;
  setBackgroundInert(true);
  const overlay = scanRoot.querySelector<HTMLElement>('.scan-overlay');
  const cancel = scanRoot.querySelector<HTMLButtonElement>('[data-action="scan-cancel"]');
  if (overlay) {
    overlay.addEventListener('keydown', (event) => {
      if (event.key === 'Tab') {
        event.preventDefault();
        cancel?.focus();
      }
    });
  }
  window.setTimeout(() => cancel?.focus(), 40);
}

function updateScanVisual(status: ScanStatus): void {
  const fileCount = document.getElementById('scan-file-count');
  const currentPath = document.getElementById('scan-current-path');
  const bytes = document.getElementById('scan-bytes');
  const dirs = document.getElementById('scan-dirs');
  const elapsed = document.getElementById('scan-elapsed');
  const progress = document.getElementById('scan-progress');
  const fill = document.getElementById('scan-progress-fill');
  const errors = document.getElementById('scan-errors');

  if (fileCount) fileCount.textContent = formatCount(status.files);
  if (currentPath) {
    const path = status.currentPath ? middleTruncate(status.currentPath, 74) : t('Preparing the walk…');
    currentPath.textContent = path;
    currentPath.title = status.currentPath;
  }
  if (bytes) bytes.textContent = formatBytes(status.bytes);
  if (dirs) dirs.textContent = t('{n} folders', { n: formatCount(status.dirs) });
  if (elapsed) elapsed.textContent = t('{time}s elapsed', { time: (status.elapsedMs / 1000).toFixed(1) });
  if (errors) {
    errors.innerHTML =
      status.errors > 0
        ? `${icon('circle-alert', { size: 12 })}<span>${escapeHtml(t('{n} inaccessible items', { n: formatCount(status.errors) }))}</span>`
        : `${icon('shield-check', { size: 12 })}<span>${escapeHtml(t('Indexing locally'))}</span>`;
  }

  const expected = state.scanExpectedBytes;
  let percent = 0;
  if (expected > 0) {
    percent = Math.max(0, Math.min(100, (status.bytes / expected) * 100));
    progress?.classList.remove('is-indeterminate');
    if (fill) fill.style.width = `${percent.toFixed(2)}%`;
  } else {
    progress?.classList.add('is-indeterminate');
    if (fill) fill.style.width = '38%';
  }
  progress?.setAttribute('aria-valuenow', String(Math.round(percent)));
}

function cleanupScan(): void {
  if (scanTimer) window.clearTimeout(scanTimer);
  scanTimer = 0;
  state.scanning = false;
  scanFinishing = false;
  scanPollBusy = false;
  scanRoot.innerHTML = '';
  setBackgroundInert(false);
  scanPreviousFocus?.focus({ preventScroll: true });
  scanPreviousFocus = null;
}

function closeScanOverlay(): void {
  scanRoot.innerHTML = '';
  setBackgroundInert(false);
}

function failScan(message: string): void {
  cleanupScan();
  state.scanStatus = null;
  updateChrome();
  showToast({ kind: 'error', title: t('Scan failed'), message });
}

async function pollScan(): Promise<void> {
  if (!state.scanning || scanPollBusy || scanFinishing) return;
  scanPollBusy = true;
  try {
    const status = await api.getScanStatus();
    if (!state.scanning) return;
    state.scanStatus = status;
    updateScanVisual(status);
    updateChrome();
    if (status.error) {
      failScan(status.error);
      return;
    }
    if (!status.running) {
      if (status.cancelled) {
        cleanupScan();
        updateChrome();
        showToast({ title: t('Scan cancelled'), message: t('The previous snapshot was kept.') });
        return;
      }
      if (status.done) {
        await finishScanFlow(status);
        return;
      }
    }
    scanTimer = window.setTimeout(() => void pollScan(), 250);
  } catch (error) {
    failScan(api.errorMessage(error));
  } finally {
    scanPollBusy = false;
  }
}

async function finishScanFlow(status: ScanStatus): Promise<void> {
  if (scanFinishing) return;
  scanFinishing = true;
  if (scanTimer) window.clearTimeout(scanTimer);
  scanTimer = 0;
  state.scanning = false;
  state.scanStatus = status;
  closeScanOverlay();
  updateChrome();
  try {
    const [overview, groups, drives, changes] = await Promise.all([
      api.getOverview(),
      api.getGroups(),
      api.listDrives(),
      api.getChanges().catch(() => null),
    ]);
    state.overview = overview;
    state.changes = changes;
    state.groups = groups;
    state.drives = drives;
    state.files = [];
    state.filesLoaded = false;
    state.filesLoading = false;
    state.cleanup = [];
    state.cleanupLoaded = false;
    state.cleanupLoading = false;
    state.cleanupRisk = 'all';
    state.apps = [];
    state.appsLoaded = false;
    state.appsLoading = false;
    state.appsQuery = '';
    state.diskHealth = null;
    state.diskHealthLoaded = false;
    state.diskHealthLoading = false;
    state.diskHealthError = null;
    diskHealthSeq += 1;
    state.filesQuery = '';
    state.filesCategory = 'all';
    state.filesSort = 'size';
    state.overviewFilter = null;
    state.foldersFilter = 'all';
    state.mapFocus = null;
    if (overview) {
      selection.setRoot(overview.summary.root);
      state.settings.lastRoot = overview.summary.root;
    } else {
      selection.clear();
    }
    setView('overview', { force: true });
    const bytes = overview?.summary.totalBytes ?? status.bytes;
    const files = overview?.summary.files ?? status.files;
    showToast({
      kind: 'success',
      title: t('Scan complete'),
      message: t('{files} files · {size} indexed.', { files: formatCount(files), size: formatBytes(bytes) }),
    });
  } catch (error) {
    showToast({ kind: 'error', title: t('Scan finished, but the view could not refresh'), message: api.errorMessage(error) });
  } finally {
    scanFinishing = false;
    scanPreviousFocus?.focus({ preventScroll: true });
    scanPreviousFocus = null;
    updateChrome();
  }
}

async function startScanFlow(path: string): Promise<void> {
  if (state.scanning) return;
  state.scanning = true;
  state.scanStatus = null;
  state.scanExpectedBytes =
    state.overview?.summary.totalBytes ?? (api.isDemoMode() ? api.DEMO_SCAN_BYTES : 0);
  createScanOverlay(path);
  updateChrome();
  updateScanVisual({
    running: true,
    done: false,
    cancelled: false,
    error: null,
    root: path,
    files: 0,
    dirs: 0,
    bytes: 0,
    errors: 0,
    currentPath: '',
    elapsedMs: 0,
  });
  try {
    const status = await api.startScan(path);
    if (!state.scanning) {
      void api.cancelScan().catch(() => undefined);
      return;
    }
    state.scanStatus = status;
    updateScanVisual(status);
    updateChrome();
    scanTimer = window.setTimeout(() => void pollScan(), 250);
  } catch (error) {
    cleanupScan();
    updateChrome();
    showToast({ kind: 'error', title: t('Scan could not start'), message: api.errorMessage(error) });
  }
}

async function cancelScanFlow(): Promise<void> {
  if (!state.scanning) return;
  state.scanning = false;
  if (scanTimer) window.clearTimeout(scanTimer);
  scanTimer = 0;
  try {
    await api.cancelScan();
  } catch {
    // The overlay still closes; the backend keeps the previous snapshot.
  }
  cleanupScan();
  state.scanStatus = null;
  updateChrome();
  showToast({ title: t('Scan cancelled'), message: t('The previous snapshot was kept.') });
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

function openSettings(): void {
  setView('settings');
  void loadRulesInfo();
}

async function loadRulesInfo(notify = false): Promise<void> {
  try {
    state.rulesInfo = await api.getRulesInfo();
    if (state.view === 'settings') renderCurrentView();
    if (notify) {
      if (state.rulesInfo.errors.length > 0) {
        showToast({
          kind: 'error',
          title: t('Rules need attention'),
          message: state.rulesInfo.errors[0],
        });
      } else {
        showToast({
          title: t('Rules reloaded'),
          message: t('Changes apply on the next scan.'),
        });
      }
    }
  } catch (error) {
    showToast({
      kind: 'error',
      title: t('Could not read rules'),
      message: api.errorMessage(error),
    });
  }
}

async function openRulesFolder(): Promise<void> {
  try {
    await api.openRulesFolder();
    showToast({ title: t('Rules folder opened'), message: t('Edit the TOML files, then rescan.') });
  } catch (error) {
    showToast({
      kind: 'error',
      title: t('Could not open the rules folder'),
      message: api.errorMessage(error),
    });
  }
}

async function addProtectedPathFlow(): Promise<void> {
  try {
    const path = await api.pickFolder();
    if (!path) return;
    state.settings = await api.addProtectedPath(path);
    renderCurrentView();
    showToast({ title: t('Path protected'), message: t('Deletions under this path are now blocked.') });
  } catch (error) {
    showToast({
      kind: 'error',
      title: t('Could not protect the folder'),
      message: api.errorMessage(error),
    });
  }
}

async function removeProtectedPathFlow(path: string): Promise<void> {
  try {
    state.settings = await api.removeProtectedPath(path);
    renderCurrentView();
    showToast({ title: t('Protection removed'), message: middleTruncate(path, 64) });
  } catch (error) {
    showToast({
      kind: 'error',
      title: t('Could not remove the protection'),
      message: api.errorMessage(error),
    });
  }
}

async function openActionsLog(): Promise<void> {
  try {
    await api.openActionsLog();
  } catch (error) {
    showToast({
      kind: 'error',
      title: t('Could not open the actions log'),
      message: api.errorMessage(error),
    });
  }
}

function scanPrimary(): void {
  if (state.scanning) return;
  const path = state.overview?.summary.root ?? defaultScanPath();
  void startScanFlow(path);
}

function scanDrive(path: string): void {
  if (state.scanning) return;
  let target = path;
  if (api.isDemoMode() && /^[A-Za-z]:\\?$/.test(path) && path.toUpperCase().startsWith('C:')) {
    target = 'C:\\Users\\adri';
  }
  void startScanFlow(target);
}

async function scanFolder(): Promise<void> {
  if (state.scanning) return;
  try {
    const path = await api.pickFolder();
    if (path) void startScanFlow(path);
  } catch (error) {
    showToast({ kind: 'error', title: t('Folder picker failed'), message: api.errorMessage(error) });
  }
}

async function copyPath(path: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(path);
    } else {
      const area = document.createElement('textarea');
      area.value = path;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    showToast({ kind: 'success', title: t('Path copied'), message: middleTruncate(path, 64) });
  } catch {
    showToast({ kind: 'error', title: t('Could not copy path'), message: t('Clipboard access is not available.') });
  }
}

function revealItem(id: number): void {
  const item = resolveSelectable(id);
  void api.revealItem(id).then(() => {
    if (api.isDemoMode()) {
      showToast({
        title: t('Demo mode'),
        message: t('Would reveal {path} in Explorer.', { path: middleTruncate(item?.path ?? t('this item'), 58) }),
      });
    }
  }).catch((error) => {
    showToast({ kind: 'error', title: t('Could not reveal item'), message: api.errorMessage(error) });
  });
}

function openItem(id: number): void {
  const item = resolveSelectable(id);
  void api.openItem(id).then(() => {
    if (api.isDemoMode()) {
      showToast({
        title: t('Demo mode'),
        message: t('Would open {name} with its default app.', { name: middleTruncate(item?.name ?? t('this item'), 52) }),
      });
    }
  }).catch((error) => {
    showToast({ kind: 'error', title: t('Could not open item'), message: api.errorMessage(error) });
  });
}

function handleAction(action: string, element: HTMLElement): void {
  if (element instanceof HTMLButtonElement && element.disabled) return;
  switch (action) {
    case 'navigate': {
      const view = parseView(element.dataset.view ?? null);
      if (view) setView(view);
      break;
    }
    case 'open-settings':
      openSettings();
      break;
    case 'settings-back':
      setView(state.previousView === 'settings' ? 'overview' : state.previousView);
      break;
    case 'open-rules':
      void openRulesFolder();
      break;
    case 'reload-rules':
      void loadRulesInfo(true);
      break;
    case 'add-protected-path':
      void addProtectedPathFlow();
      break;
    case 'remove-protected-path': {
      const path = element.dataset.path;
      if (path) void removeProtectedPathFlow(path);
      break;
    }
    case 'open-actions-log':
      void openActionsLog();
      break;
    case 'scan-primary':
      scanPrimary();
      break;
    case 'scan-again': {
      const root = state.overview?.summary.root ?? defaultScanPath();
      void startScanFlow(root);
      break;
    }
    case 'scan-default':
      scanPrimary();
      break;
    case 'scan-drive':
      scanDrive(element.dataset.path ?? defaultScanPath());
      break;
    case 'scan-folder':
      void scanFolder();
      break;
    case 'scan-cancel':
      void cancelScanFlow();
      break;
    case 'filter-category': {
      const category = element.dataset.category as Category | undefined;
      if (!category) break;
      applyOverviewFilter(state.overviewFilter === category ? null : category);
      break;
    }
    case 'clear-category':
      applyOverviewFilter(null);
      break;
    case 'clear-selection':
      selection.clear();
      break;
    case 'toggle-select': {
      const item = resolveSelectable(Number(element.dataset.id));
      if (!item) break;
      const covering = selection.covering(item);
      if (covering && !selection.has(item.id)) {
        showToast({
          kind: 'info',
          title: t('Already included'),
          message: t(
            '{name} is inside {folder}, which is already selected. Uncheck the folder to select it separately.',
            { name: t(item.name), folder: t(covering.name) },
          ),
        });
        break;
      }
      selection.toggle(item);
      break;
    }
    case 'select-item': {
      const item = resolveSelectable(Number(element.dataset.id));
      if (item) {
        if (selection.has(item.id)) selection.remove(item.id);
        else selection.add(item);
      }
      break;
    }
    case 'select-group': {
      const group = state.groups.find((entry) => entry.id === Number(element.dataset.id));
      if (group) selection.toggle(groupToSelectable(group));
      break;
    }
    case 'reveal-item':
      revealItem(Number(element.dataset.id));
      break;
    case 'open-item':
      openItem(Number(element.dataset.id));
      break;
    case 'open-app-folder': {
      const id = Number(element.dataset.id);
      if (Number.isFinite(id)) revealItem(id);
      break;
    }
    case 'uninstall-app': {
      const name = element.dataset.name ?? '';
      const version = element.dataset.version ?? '';
      const app = state.apps.find((entry) => entry.name === name && entry.version === version);
      if (!app) break;
      openUninstallModal(app, async () => {
        try {
          await api.uninstallApp(name, version);
          showToast({
            title: t('Uninstaller started'),
            message: t('{name} is being removed by its own uninstaller.', { name: app.name }),
          });
        } catch (error) {
          showToast({
            kind: 'error',
            title: t('Could not start uninstaller'),
            message: api.errorMessage(error),
          });
          throw error;
        }
      });
      break;
    }
    case 'copy-path': {
      const item = resolveSelectable(Number(element.dataset.id));
      if (item) void copyPath(item.path);
      break;
    }
    case 'open-map-node': {
      const id = Number(element.dataset.id);
      if (Number.isFinite(id)) {
        state.mapFocus = id;
        setView('map');
      }
      break;
    }
    case 'open-health': {
      openHealthModal();
      break;
    }
    case 'open-changes': {
      openChangesModal({ onDelete: () => requestDeleteSelection() });
      break;
    }
    case 'open-drives': {
      openDriveModal((path) => void startScanFlow(path));
      break;
    }
    case 'toggle-shell': {
      void toggleShellIntegration();
      break;
    }
    case 'open-duplicates': {
      openDuplicatesModal({ onDelete: () => requestDeleteSelection() });
      break;
    }
    case 'reload-health': {
      state.diskHealth = null;
      state.diskHealthLoaded = false;
      state.diskHealthError = null;
      diskHealthSeq += 1;
      void loadDiskHealth();
      break;
    }
    case 'open-group-map': {
      const id = Number(element.dataset.id);
      const group = state.groups.find((entry) => entry.id === id);
      if (group) {
        state.mapFocus = id;
        setView('map');
      }
      break;
    }
    case 'request-delete':
    case 'delete-selection':
      requestDeleteSelection();
      break;
    case 'delete-item':
      requestDeleteItem(Number(element.dataset.id));
      break;
    case 'folders-filter': {
      const filter = element.dataset.filter as FolderFilter | undefined;
      if (filter) {
        state.foldersFilter = filter;
        renderCurrentView();
        window.requestAnimationFrame(() => {
          document.querySelector<HTMLElement>(`[data-action="folders-filter"][data-filter="${filter}"]`)?.focus({ preventScroll: true });
        });
      }
      break;
    }
    case 'cleanup-filter': {
      const filter = element.dataset.filter as Risk | 'all' | undefined;
      if (filter) {
        state.cleanupRisk = filter;
        renderCurrentView();
        window.requestAnimationFrame(() => {
          document.querySelector<HTMLElement>(`[data-action="cleanup-filter"][data-filter="${filter}"]`)?.focus({ preventScroll: true });
        });
      }
      break;
    }
    case 'select-low-risk': {
      for (const item of state.cleanup.filter((entry) => entry.risk === 'low')) {
        selection.add({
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
      renderCurrentView();
      break;
    }
    case 'add-custom-group':
      void addCustomGroupFlow();
      break;
    case 'remove-custom-group': {
      const path = element.dataset.path;
      if (path) void removeCustomGroupFlow(path);
      break;
    }
    case 'toggle-auto-workers': {
      const auto = state.settings.threads === 0;
      state.settings.threads = auto ? autoThreadCount() : 0;
      renderCurrentView();
      window.requestAnimationFrame(() => {
        const next = document.querySelector<HTMLElement>('[data-action="toggle-auto-workers"]');
        next?.focus({ preventScroll: true });
      });
      scheduleSettingsSave(80);
      break;
    }
    case 'set-language': {
      const next = element.dataset.language === 'en' ? 'en' : 'es';
      if (getLanguage() === next) break;
      setLanguage(next);
      state.settings.language = next;
      scheduleSettingsSave(80);
      rebuildShell();
      showToast({
        title: t('Language changed'),
        message: t(next === 'es' ? 'The interface is now in Spanish.' : 'The interface is now in English.'),
      });
      break;
    }
    case 'toggle-setting': {
      const setting = element.dataset.setting;
      if (
        setting !== 'gentle' &&
        setting !== 'grouping' &&
        setting !== 'dedupeHardlinks' &&
        setting !== 'dryRun' &&
        setting !== 'checkUpdates'
      ) {
        break;
      }
      const next = !state.settings[setting];
      state.settings[setting] = next;
      element.classList.toggle('is-on', next);
      element.setAttribute('aria-checked', String(next));
      scheduleSettingsSave(120);
      break;
    }
    case 'check-updates':
      void checkForUpdates(true);
      break;
    case 'toggle-measure': {
      const allocated = state.settings.measure === 'allocated';
      state.settings.measure = allocated ? 'logical' : 'allocated';
      scheduleSettingsSave(120);
      renderCurrentView();
      showToast({
        title: t(allocated ? 'Logical sizes' : 'Size on disk'),
        message: t('Rescan to apply the new measurement.'),
      });
      break;
    }
    case 'toggle-ai-enabled':
      void toggleAiEnabled();
      break;
    case 'ai-save-key':
      void saveAiKey();
      break;
    case 'ai-refresh-models':
      void refreshAiModels();
      break;
    case 'ai-clear-key':
      void clearAiKeyFlow();
      break;
    case 'ai-test':
      void testAiConnectionFlow();
      break;
    case 'ai-add-provider':
      openAddProviderFlow();
      break;
    case 'ai-edit-provider':
      openEditProviderFlow();
      break;
    case 'ai-delete-provider':
      deleteAiProviderFlow();
      break;
    case 'ai-save-manual-model':
      void saveAiManualModel();
      break;
    case 'ai-explain':
      void askAiFlow(Number(element.dataset.id), 'explain');
      break;
    case 'ai-delete-advice':
      void askAiFlow(Number(element.dataset.id), 'delete_advice');
      break;
    case 'ai-custom': {
      const wrap = element.closest('.ai-ask');
      const input = wrap?.querySelector<HTMLInputElement>('input[name="ai-question"]');
      const question = input?.value.trim() ?? '';
      if (question) void askAiFlow(Number(element.dataset.id), 'custom', question);
      else input?.focus();
      break;
    }
    case 'files-clear-search': {
      state.filesQuery = '';
      const input = document.getElementById('files-search') as HTMLInputElement | null;
      if (input) input.value = '';
      updateSearchClearButton();
      if (filesTimer) window.clearTimeout(filesTimer);
      void loadFiles();
      break;
    }
    case 'files-clear': {
      state.filesQuery = '';
      state.filesCategory = 'all';
      const input = document.getElementById('files-search') as HTMLInputElement | null;
      const select = document.getElementById('files-category') as HTMLSelectElement | null;
      if (input) input.value = '';
      if (select) select.value = 'all';
      updateSearchClearButton();
      if (filesTimer) window.clearTimeout(filesTimer);
      void loadFiles();
      break;
    }
    default:
      break;
  }
}

/* ------------------------------------------------------------------ */
/* Document events                                                     */
/* ------------------------------------------------------------------ */

document.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const actionElement = target.closest<HTMLElement>('[data-action]');
  if (actionElement) {
    handleAction(actionElement.dataset.action ?? '', actionElement);
    return;
  }

  const groupCard = target.closest<HTMLElement>('[data-group-card]');
  if (groupCard && !target.closest('button, a, input, select, label')) {
    const id = Number(groupCard.dataset.groupCard);
    if (Number.isFinite(id)) {
      state.mapFocus = id;
      setView('map');
    }
    return;
  }

  const row = target.closest<HTMLElement>('[data-row-id]');
  if (row && !target.closest('button, a, input, select, label')) {
    handleRowClick(row, event);
  }
});

document.addEventListener('change', (event) => {
  const target = event.target;
  if (target instanceof HTMLSelectElement) {
    if (target.id === 'files-category') {
      state.filesCategory = target.value as Category | 'all';
      if (filesTimer) window.clearTimeout(filesTimer);
      void loadFiles();
    } else if (target.id === 'files-sort') {
      state.filesSort = target.value as SortKey;
      sortFiles();
      refreshFilesResults();
    } else if (target.id === 'ai-provider') {
      void selectAiProvider(target.value);
    } else if (target.id === 'ai-model') {
      void handleAiModelChange(target.value);
    }
    return;
  }
  if (target instanceof HTMLInputElement) {
    if (target.id === 'ai-consent') void toggleAiConsent(target.checked);
    else if (target.id === 'ai-redact') {
      void saveAiSettings(aiInputFromState({ redactPaths: target.checked }));
    }
  }
});

document.addEventListener('input', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  if (target.id === 'files-search') {
    state.filesQuery = target.value;
    updateSearchClearButton();
    queueFilesFetch();
  } else if (target.id === 'apps-search') {
    state.appsQuery = target.value;
    const count = document.getElementById('apps-count');
    if (count) count.textContent = appsCountText();
    const results = document.getElementById('apps-results');
    if (results) results.innerHTML = renderAppsResults();
  } else if (target.id === 'threads-range') {
    const value = Math.max(1, Math.min(32, Number(target.value) || 1));
    state.settings.threads = value;
    const label = document.getElementById('threads-value');
    if (label) label.textContent = `${value} threads`;
    scheduleSettingsSave(260);
  }
});

document.addEventListener('pointerover', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const tip = target.closest<HTMLElement>('[data-tip-category]');
  if (!tip || !state.overview) return;
  if (hoverTipElement !== tip) {
    hoverTipElement = tip;
    const category = tip.dataset.tipCategory as Category | undefined;
    if (!category) return;
    const model = categoryTooltip(category);
    showTooltip(
      {
        title: model.label,
        color: model.color,
        rows: [
          { label: t('Bytes'), value: model.bytes },
          { label: t('Share'), value: model.share },
          { label: t('Files'), value: model.files },
          { label: t('Largest'), value: model.items },
        ],
        hint: t('Click to filter this category'),
      },
      event.clientX,
      event.clientY,
    );
  }
});

document.addEventListener('pointermove', (event) => {
  if (hoverTipElement) moveTooltip(event.clientX, event.clientY);
});

document.addEventListener('pointerout', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const tip = target.closest<HTMLElement>('[data-tip-category]');
  if (!tip || tip !== hoverTipElement) return;
  const related = event.relatedTarget;
  if (related instanceof Node && tip.contains(related)) return;
  hoverTipElement = null;
  hideTooltip(60);
});

document.addEventListener('keydown', (event) => {
  if (document.querySelector('.modal-overlay')) return;
  if (scanRoot.querySelector('.scan-overlay')) return;

  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
    event.preventDefault();
    focusFilesSearch();
    return;
  }

  const target = event.target;
  const typing = isTypingTarget(target);

  if (event.key === 'Escape') {
    hideTooltip();
    if (typing) {
      const input = target as HTMLInputElement;
      if (input.id === 'files-search' && input.value) {
        state.filesQuery = '';
        input.value = '';
        updateSearchClearButton();
        if (filesTimer) window.clearTimeout(filesTimer);
        void loadFiles();
      } else {
        input.blur?.();
      }
      return;
    }
    if (selection.count > 0) {
      selection.clear();
      return;
    }
    if (state.view === 'settings') {
      setView(state.previousView === 'settings' ? 'overview' : state.previousView);
    }
    return;
  }

  if (event.key === 'F5') {
    event.preventDefault();
    if (!state.scanning) scanPrimary();
    return;
  }

  if (
    event.key === 'Enter' &&
    target instanceof HTMLInputElement &&
    target.name === 'ai-question'
  ) {
    event.preventDefault();
    target
      .closest('.ai-ask')
      ?.querySelector<HTMLButtonElement>('[data-action="ai-custom"]')
      ?.click();
    return;
  }

  if (typing) return;

  if (event.key === 'Delete' && selection.count > 0) {
    event.preventDefault();
    requestDeleteSelection();
    return;
  }

  if (event.key === 'Enter' || event.key === ' ') {
    const row = target instanceof Element ? target.closest<HTMLElement>('[data-row-id]') : null;
    if (row && !(target instanceof Element && target.closest('button, a, input, select'))) {
      event.preventDefault();
      const item = resolveSelectable(Number(row.dataset.rowId));
      if (!item) return;
      if (event.key === ' ' && !event.ctrlKey && !event.metaKey) selection.toggle(item);
      else selectRowElement(row, event.ctrlKey || event.metaKey ? 'toggle' : event.shiftKey ? 'range' : 'plain');
      return;
    }
  }

  if (state.view === 'map' && mapView) {
    if (event.key === 'Backspace' || (event.altKey && event.key === 'ArrowUp')) {
      event.preventDefault();
      mapView.up();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      mapView.selectAllVisible(100);
      return;
    }
  }

  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
    const last = selection.last;
    const nativeSelection = window.getSelection()?.toString() ?? '';
    if (last && !nativeSelection) {
      event.preventDefault();
      void copyPath(last.path);
    }
  }
});

window.addEventListener('popstate', () => {
  if (document.querySelector('.modal-overlay') || state.scanning) return;
  const view = parseView(new URLSearchParams(window.location.search).get('view')) ?? 'overview';
  state.view = view;
  if (mainEl) mainEl.scrollTop = 0;
  renderCurrentView();
});

/* ------------------------------------------------------------------ */
/* Bootstrap                                                           */
/* ------------------------------------------------------------------ */

async function init(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const requestedView = parseView(params.get('view')) ?? 'overview';
  const wantsDemo = params.get('demo') === '1';
  const demoEnvironment = api.isDemoMode();
  state.demo = demoEnvironment;

  try {
    if (wantsDemo && demoEnvironment) api.seedDemoData();
    const [drives, settings, ai, contextMenu] = await Promise.all([
      api.listDrives(),
      api.getSettings(),
      api.getAiConfig().catch(() => null),
      api.getContextMenuStatus().catch(() => null),
    ]);
    state.drives = drives;
    state.settings = settings;
    state.ai = ai;
    state.contextMenu = contextMenu;
    const language = settings.language === 'en' ? 'en' : 'es';
    if (getLanguage() !== language) {
      setLanguage(language);
      refreshShellMarkup();
    }
    document.documentElement.lang = getLanguage();

    const overview = await api.getOverview();
    state.overview = overview;
    state.changes = overview ? await api.getChanges().catch(() => null) : null;
    if (overview) {
      state.groups = await api.getGroups();
      selection.setRoot(overview.summary.root);
      state.settings.lastRoot = overview.summary.root;
    } else {
      state.groups = [];
      selection.setRoot(settings.lastRoot, null);
    }
    state.view = requestedView;
    state.previousView = 'overview';
    state.booted = true;
    renderCurrentView();
    app?.setAttribute('aria-busy', 'false');
  } catch (error) {
    state.booted = true;
    renderCurrentView();
    app?.setAttribute('aria-busy', 'false');
    showToast({
      kind: 'error',
      title: t('Could not start Kerf'),
      message: api.errorMessage(error),
    });
  }
  // Wait for the first paint: the check must never compete with the initial view.
  window.setTimeout(() => void checkForUpdates(false), 3000);
  void installDropZone((path) => void startScanFlow(path));
  void installScanRequests((path) => {
    if (state.scanning) {
      showToast({
        title: t('A scan is already running'),
        message: t('Wait for it to finish or cancel it before starting another one.'),
      });
      return;
    }
    void startScanFlow(path);
  });
  void api
    .takeStartupScan()
    .then((path) => {
      if (path && !state.scanning) void startScanFlow(path);
    })
    .catch(() => null);
}

void init();
