import * as api from '../api';
import { escapeHtml, formatBytes, formatPercent } from '../format';
import { icon } from '../icons';
import { t } from '../i18n';
import { driveUsed, state, usedShare } from '../state';
import type { DriveInfo } from '../types';

function card(drive: DriveInfo, current: string | null): string {
  const used = driveUsed(drive);
  const share = usedShare(drive);
  const isCurrent =
    !!current &&
    (current.toLowerCase().startsWith(drive.mount.toLowerCase()) ||
      drive.mount.toLowerCase().startsWith(current.toLowerCase()));
  return `<button type="button" class="drive-card${isCurrent ? ' is-current' : ''}" data-drive-path="${escapeHtml(drive.mount)}">
    ${isCurrent ? `<span class="drive-current">${escapeHtml(t('Current'))}</span>` : ''}
    <span class="drive-top">
      <span class="drive-icon">${icon('hard-drive', { size: 16 })}</span>
      <span class="drive-labels">
        <span class="drive-label">${escapeHtml(drive.label || t('Local disk'))}</span>
        <span class="drive-mount">${escapeHtml(drive.mount)}</span>
      </span>
      <span class="drive-arrow">${icon('arrow-right', { size: 14 })}</span>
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

function grid(drives: DriveInfo[], current: string | null): string {
  if (drives.length === 0) {
    return `<p class="changes-empty">${escapeHtml(t('No drives found.'))}</p>`;
  }
  return `<div class="drive-grid">${drives.map((drive) => card(drive, current)).join('')}</div>`;
}

export function openDriveModal(onPick: (path: string) => void): void {
  const host = document.getElementById('modal-root');
  if (!host) return;
  const current = state.settings.lastRoot ?? state.overview?.summary.root ?? null;
  const previousFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;

  host.innerHTML = `<div class="overlay modal-overlay drive-overlay">
    <div class="modal drive-modal" role="dialog" aria-modal="true" aria-labelledby="drive-modal-title">
      <div class="modal-head">
        <span class="modal-icon drive-icon-modal">${icon('hard-drive', { size: 18 })}</span>
        <div>
          <div class="eyebrow">${escapeHtml(t('New scan'))}</div>
          <h2 id="drive-modal-title">${escapeHtml(t('Choose a drive'))}</h2>
          <p class="changes-subtitle">${escapeHtml(t('Pick another drive or folder. The current snapshot stays until the new scan finishes.'))}</p>
        </div>
        <button type="button" class="icon-btn modal-close" data-drive-close aria-label="${escapeHtml(t('Close'))}">${icon('x', { size: 14 })}</button>
      </div>
      <div class="modal-body drive-modal-body">
        <div id="drive-modal-grid">${grid(state.drives, current)}</div>
      </div>
      <div class="modal-actions drive-modal-actions">
        <button type="button" class="btn btn-secondary" data-drive-folder>
          ${icon('folder-open', { size: 14 })}<span>${escapeHtml(t('or choose a folder'))}</span>
        </button>
        <button type="button" class="btn btn-quiet" data-drive-close>${escapeHtml(t('Cancel'))}</button>
      </div>
    </div>
  </div>`;

  const overlay = host.querySelector<HTMLElement>('.drive-overlay');
  const closeButton = host.querySelector<HTMLButtonElement>('[data-drive-close]');
  const gridHost = host.querySelector<HTMLElement>('#drive-modal-grid');
  if (!overlay || !closeButton || !gridHost) {
    host.innerHTML = '';
    return;
  }

  const setInert = (inert: boolean): void => {
    document.querySelectorAll<HTMLElement>('.app-shell').forEach((element) => {
      if (inert) element.setAttribute('inert', '');
      else element.removeAttribute('inert');
    });
  };

  const close = (): void => {
    document.removeEventListener('keydown', onKeyDown, true);
    host.innerHTML = '';
    setInert(false);
    previousFocus?.focus({ preventScroll: true });
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  };
  document.addEventListener('keydown', onKeyDown, true);

  setInert(true);
  window.setTimeout(() => closeButton.focus(), 30);

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });

  host.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('[data-drive-close]')) {
      close();
      return;
    }
    const drive = target.closest<HTMLElement>('[data-drive-path]');
    if (drive) {
      if (state.scanning) return;
      const path = drive.dataset.drivePath;
      if (!path) return;
      close();
      onPick(path);
      return;
    }
    if (target.closest('[data-drive-folder]')) {
      if (state.scanning) return;
      void (async () => {
        try {
          const path = await api.pickFolder();
          if (!path) return;
          close();
          onPick(path);
        } catch {
          // The picker was cancelled or is unavailable; keep the dialog open.
        }
      })();
    }
  });

  // Drives can change (USB sticks, network mounts) while the app is open.
  void api
    .listDrives()
    .then((drives) => {
      if (!host.querySelector('.drive-modal')) return;
      state.drives = drives;
      gridHost.innerHTML = grid(drives, current);
    })
    .catch(() => null);
}
