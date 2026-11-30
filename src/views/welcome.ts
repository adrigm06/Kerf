import { escapeHtml, formatBytes, formatPercent } from '../format';
import { icon, largeMark } from '../icons';
import { t } from '../i18n';
import { driveUsed, state, usedShare } from '../state';
import type { DriveInfo, ViewName } from '../types';

function driveCard(drive: DriveInfo): string {
  const used = driveUsed(drive);
  const share = usedShare(drive);
  return `<button type="button" class="drive-card" data-action="scan-drive" data-path="${escapeHtml(drive.mount)}" aria-label="${escapeHtml(t('Scan {mount} {label}', { mount: drive.mount, label: drive.label }))}">
    <span class="drive-top">
      <span class="drive-icon">${icon('hard-drive', { size: 16 })}</span>
      <span class="drive-labels">
        <span class="drive-label">${escapeHtml(drive.label || t('Local disk'))}</span>
        <span class="drive-mount">${escapeHtml(drive.mount)}</span>
      </span>
      <span class="drive-arrow">${icon('arrow-up-right', { size: 14 })}</span>
    </span>
    <span class="drive-numbers">
      <span class="drive-used">${formatBytes(used)} <span>${escapeHtml(t('used'))}</span></span>
      <span class="drive-free">${escapeHtml(t('{size} free', { size: formatBytes(drive.free) }))}</span>
    </span>
    <span class="drive-bar" role="img" aria-label="${escapeHtml(t('{pct} used', { pct: formatPercent(share, 0) }))}">
      <span style="width:${(share * 100).toFixed(1)}%"></span>
    </span>
    <span class="drive-foot">
      <span>${escapeHtml(t('{size} total', { size: formatBytes(drive.total) }))}</span>
      <span>${escapeHtml(t('{pct} used', { pct: formatPercent(share, 0) }))}</span>
    </span>
  </button>`;
}

export function renderWelcome(): string {
  const drives = state.drives;
  const driveCards =
    drives.length > 0
      ? drives.map(driveCard).join('')
      : Array.from(
          { length: 4 },
          () => `<div class="drive-card drive-skeleton" aria-hidden="true"><span class="skeleton skeleton-drive"></span></div>`,
        ).join('');

  return `<section class="view welcome" aria-label="${escapeHtml(t('Welcome'))}">
    <div class="welcome-inner">
      <div class="welcome-mark">${largeMark(48)}</div>
      <div class="eyebrow welcome-eyebrow">${escapeHtml(t('Local disk explorer'))}</div>
      <h1 class="welcome-title">${escapeHtml(t('See where your space went.'))}</h1>
      <p class="welcome-copy">${escapeHtml(t('Pick a drive or folder. Disk Manager maps every byte by category, surfaces the largest files and lets you reclaim space without leaving the Recycle Bin behind.'))}</p>

      <div class="drive-grid" aria-label="${escapeHtml(t('Available drives'))}">
        ${driveCards}
      </div>

      <div class="welcome-actions">
        <button type="button" class="btn btn-secondary choose-folder" data-action="scan-folder">
          ${icon('folder-open', { size: 15 })}<span>${escapeHtml(t('or choose a folder'))}</span>
        </button>
      </div>
      <p class="welcome-note">${icon('lock', { size: 12 })}<span>${escapeHtml(t('Everything stays on this device. No telemetry, no network requests.'))}</span></p>
    </div>
  </section>`;
}

const EMPTY_VIEW_COPY: Record<Exclude<ViewName, 'settings'>, { icon: 'file' | 'folder' | 'map' | 'layout-grid' | 'app-window'; title: string; copy: string }> = {
  overview: { icon: 'layout-grid', title: 'Nothing scanned yet', copy: 'Choose a drive or folder to build your first snapshot.' },
  files: { icon: 'file', title: 'No files to list yet', copy: 'Run a scan and the 500 largest files will appear here, sortable and ready to clean up.' },
  folders: { icon: 'folder', title: 'No smart groups yet', copy: 'Once a scan finds games, projects or pinned folders, they will be collected here.' },
  map: { icon: 'map', title: 'The map is empty', copy: 'A completed scan fills this canvas with a proportional map of everything on disk.' },
  cleanup: { icon: 'layout-grid', title: 'Nothing to clean yet', copy: 'Run a scan and conservative cleanup suggestions will appear here.' },
  apps: { icon: 'app-window', title: 'No apps to list yet', copy: 'Run a scan to match installed applications against the folders on disk.' },
};

export function renderNoScan(view: Exclude<ViewName, 'settings'>): string {
  const copy = EMPTY_VIEW_COPY[view];
  return `<section class="view no-scan" aria-label="${escapeHtml(t(copy.title))}">
    <div class="no-scan-card">
      <span class="empty-glyph large">${icon(copy.icon, { size: 24 })}</span>
      <div class="eyebrow">${escapeHtml(t('No snapshot'))}</div>
      <h1>${escapeHtml(t(copy.title))}</h1>
      <p>${escapeHtml(t(copy.copy))}</p>
      <div class="no-scan-actions">
        <button type="button" class="btn btn-primary" data-action="scan-default">${icon('hard-drive', { size: 14 })}<span>${escapeHtml(t('Scan a drive'))}</span></button>
        <button type="button" class="btn btn-secondary" data-action="scan-folder">${icon('folder-open', { size: 14 })}<span>${escapeHtml(t('Choose folder'))}</span></button>
      </div>
    </div>
  </section>`;
}
