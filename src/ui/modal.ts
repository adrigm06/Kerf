import { escapeHtml, formatBytes } from '../format';
import { icon } from '../icons';
import { t } from '../i18n';
import * as api from '../api';
import type { AppItem, DeleteMode, SelectableItem } from '../types';

interface ModalOptions {
  dryRun: boolean;
  onConfirm: (mode: DeleteMode, phrase: string) => Promise<void>;
}

interface ModalState {
  loading: boolean;
  mode: DeleteMode;
  onCancel: () => void;
  onConfirm: (mode: DeleteMode, phrase: string) => Promise<void>;
}

function setBackgroundInert(inert: boolean): void {
  document.querySelectorAll<HTMLElement>('.app-shell').forEach((element) => {
    if (inert) element.setAttribute('inert', '');
    else element.removeAttribute('inert');
  });
  const bar = document.getElementById('selection-bar');
  if (!bar) return;
  if (inert) bar.setAttribute('inert', '');
  else if (bar.classList.contains('is-visible')) bar.removeAttribute('inert');
  else bar.setAttribute('inert', '');
}

export function openDeleteModal(items: SelectableItem[], options: ModalOptions): void {
  const host = document.getElementById('modal-root');
  if (!host || items.length === 0) return;
  const previouslyFocused =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const total = items.reduce((sum, item) => sum + item.size, 0);
  const sorted = [...items].sort((a, b) => b.size - a.size);
  const visible = sorted.slice(0, 4);
  const dryRun = options.dryRun;

  host.innerHTML = `<div class="overlay modal-overlay">
    <div class="modal delete-modal" role="dialog" aria-modal="true" aria-labelledby="delete-modal-title" aria-describedby="delete-modal-desc">
      <div class="modal-head">
        <span class="modal-icon danger">${icon('trash', { size: 18 })}</span>
        <div>
          <div class="eyebrow">${escapeHtml(t('Confirm cleanup'))}</div>
          <h2 id="delete-modal-title">${escapeHtml(t('Delete {n} items?', { n: items.length }))}</h2>
        </div>
        <button type="button" class="icon-btn modal-close" data-modal-cancel aria-label="${escapeHtml(t('Close'))}">${icon('x', { size: 14 })}</button>
      </div>
      <div class="modal-body" id="delete-modal-desc">
        <p class="delete-summary"><strong>${formatBytes(total)}</strong> ${escapeHtml(t('will be freed.'))}</p>
        <div class="delete-modes" role="radiogroup" aria-label="${escapeHtml(t('Deletion mode'))}">
          <button type="button" class="delete-mode is-active" role="radio" aria-checked="true" data-delete-mode="trash">
            <span class="delete-mode-icon">${icon('rotate-cw', { size: 16 })}</span>
            <span class="delete-mode-copy">
              <strong>${escapeHtml(t('Recycle Bin'))}</strong>
              <span>${escapeHtml(t('Recoverable. Recommended.'))}</span>
            </span>
          </button>
          <button type="button" class="delete-mode mode-danger" role="radio" aria-checked="false" data-delete-mode="permanent">
            <span class="delete-mode-icon">${icon('alert-triangle', { size: 16 })}</span>
            <span class="delete-mode-copy">
              <strong>${escapeHtml(t('Delete permanently'))}</strong>
              <span>${escapeHtml(t('Cannot be undone.'))}</span>
            </span>
          </button>
        </div>
        ${dryRun ? `<div class="dry-run-banner">${icon('eye', { size: 13 })}<span>${escapeHtml(t('Dry run is on. No files will be touched.'))}</span></div>` : ''}
        <ul class="delete-list">
          ${visible
            .map(
              (item) => `<li>
                <span class="delete-item-name" title="${escapeHtml(item.path)}">${escapeHtml(item.name)}</span>
                <span class="delete-item-size">${formatBytes(item.size)}</span>
              </li>`,
            )
            .join('')}
          ${items.length > visible.length ? `<li class="delete-more">${escapeHtml(t(items.length - visible.length === 1 ? '+ {n} more item' : '+ {n} more items', { n: items.length - visible.length }))}</li>` : ''}
        </ul>
        <div class="permanent-confirm" hidden>
          <label for="delete-confirm-input">${escapeHtml(t('Type DELETE to confirm this cannot be undone.'))}</label>
          <input id="delete-confirm-input" class="delete-confirm-input" type="text" autocomplete="off" spellcheck="false" placeholder="DELETE" data-delete-confirm-input />
        </div>
        <p class="delete-note">${icon('shield-check', { size: 13 })}<span data-delete-note>${escapeHtml(t('Recoverable from the Recycle Bin. The scan root is protected.'))}</span></p>
        <div class="delete-progress" data-delete-progress hidden>
          <div class="delete-progress-head">
            <span data-delete-progress-label>${escapeHtml(t('Preparing…'))}</span>
            <span data-delete-progress-pct></span>
          </div>
          <div class="delete-progress-bar"><span data-delete-progress-fill style="width:0%"></span></div>
          <p class="delete-progress-path" data-delete-progress-path></p>
        </div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-modal-cancel>${escapeHtml(t('Cancel'))}</button>
        <button type="button" class="btn btn-danger" data-modal-confirm>${icon('trash', { size: 14 })}<span>${escapeHtml(t('Move to Recycle Bin'))}</span></button>
      </div>
    </div>
  </div>`;

  const state: ModalState = {
    loading: false,
    mode: 'trash',
    onCancel: () => {},
    onConfirm: options.onConfirm,
  };
  const overlay = host.querySelector<HTMLElement>('.modal-overlay');
  const modal = host.querySelector<HTMLElement>('.modal');
  const cancelButton = host.querySelector<HTMLButtonElement>('[data-modal-cancel]');
  const confirmButton = host.querySelector<HTMLButtonElement>('[data-modal-confirm]');
  const title = host.querySelector<HTMLElement>('#delete-modal-title');
  const summary = host.querySelector<HTMLElement>('.delete-summary');
  const note = host.querySelector<HTMLElement>('[data-delete-note]');
  const permanentBox = host.querySelector<HTMLElement>('.permanent-confirm');
  const input = host.querySelector<HTMLInputElement>('[data-delete-confirm-input]');
  const progressHost = host.querySelector<HTMLElement>('[data-delete-progress]');
  const progressLabel = host.querySelector<HTMLElement>('[data-delete-progress-label]');
  const progressPct = host.querySelector<HTMLElement>('[data-delete-progress-pct]');
  const progressFill = host.querySelector<HTMLElement>('[data-delete-progress-fill]');
  const progressPath = host.querySelector<HTMLElement>('[data-delete-progress-path]');
  const modeButtons = [
    ...host.querySelectorAll<HTMLButtonElement>('[data-delete-mode]'),
  ];
  if (
    !overlay ||
    !modal ||
    !cancelButton ||
    !confirmButton ||
    !title ||
    !summary ||
    !note ||
    !permanentBox ||
    !input
  ) {
    return;
  }

  const confirmLabel = (): string => {
    if (dryRun) {
      return state.mode === 'permanent' ? t('Simulate permanent delete') : t('Simulate move');
    }
    return state.mode === 'permanent' ? t('Delete permanently') : t('Move to Recycle Bin');
  };

  const refresh = (): void => {
    const permanent = state.mode === 'permanent';
    const count = items.length;
    title.textContent = dryRun
      ? t(count === 1 ? 'Simulate deletion of {n} item?' : 'Simulate deletion of {n} items?', { n: count })
      : permanent
        ? t(count === 1 ? 'Permanently delete {n} item?' : 'Permanently delete {n} items?', { n: count })
        : t(count === 1 ? 'Move {n} item to the Recycle Bin?' : 'Move {n} items to the Recycle Bin?', { n: count });
    summary.innerHTML = `<strong>${formatBytes(total)}</strong> ${escapeHtml(t('will be freed.'))} ${escapeHtml(t(dryRun ? 'This is a dry run.' : permanent ? 'This cannot be undone.' : 'Everything can be restored from the Recycle Bin.'))}`;
    note.textContent = dryRun
      ? t('Dry run is on: no filesystem changes will be made. The scan root is protected.')
      : permanent
        ? t('Permanent deletion cannot be undone. Protected paths and the scan root are blocked.')
        : t('Recoverable from the Recycle Bin. The scan root is protected.');
    for (const button of modeButtons) {
      const active = button.dataset.deleteMode === state.mode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-checked', String(active));
    }
    permanentBox.hidden = !permanent;
    confirmButton.innerHTML = `${icon(permanent ? 'alert-triangle' : 'trash', { size: 14 })}<span>${confirmLabel()}</span>`;
    confirmButton.disabled =
      state.loading || (permanent && input.value.trim() !== 'DELETE');
    if (permanent && !dryRun) {
      window.setTimeout(() => input.focus(), 0);
    }
  };

  setBackgroundInert(true);
  window.setTimeout(() => cancelButton.focus(), 30);
  refresh();

  const close = (): void => {
    if (state.loading) return;
    stopProgress();
    document.removeEventListener('keydown', onKeyDown, true);
    host.innerHTML = '';
    setBackgroundInert(false);
    previouslyFocused?.focus({ preventScroll: true });
  };
  state.onCancel = close;

  let progressTimer = 0;
  const stopProgress = (): void => {
    if (progressTimer) {
      window.clearInterval(progressTimer);
      progressTimer = 0;
    }
    if (progressHost) progressHost.hidden = true;
  };
  const pollProgress = async (): Promise<void> => {
    if (!state.loading) return;
    try {
      const progress = await api.getDeleteStatus();
      if (!progressHost || !progressLabel || !progressPct || !progressFill || !progressPath) {
        return;
      }
      progressHost.hidden = false;
      const total = progress.total;
      const done = progress.done;
      const current = total > 0 ? Math.min(total, done + 1) : 0;
      progressLabel.textContent =
        total > 0
          ? t('Deleting {current} of {total}', { current, total })
          : t('Preparing…');
      progressPct.textContent = total > 0 ? `${Math.round((done / total) * 100)}%` : '';
      progressFill.style.width = total > 0 ? `${Math.min(100, (done / total) * 100)}%` : '0%';
      progressPath.textContent = progress.currentPath;
      progressPath.title = progress.currentPath;
    } catch {
      // The delete command may not have started yet; keep the last state.
    }
  };
  const startProgress = (): void => {
    if (!progressHost) return;
    progressHost.hidden = false;
    void pollProgress();
    if (!progressTimer) {
      progressTimer = window.setInterval(() => void pollProgress(), 300);
    }
  };

  const confirm = async (): Promise<void> => {
    if (state.loading) return;
    if (state.mode === 'permanent' && input.value.trim() !== 'DELETE') return;
    state.loading = true;
    confirmButton.disabled = true;
    confirmButton.classList.add('is-loading');
    confirmButton.innerHTML = `<span class="button-spinner" aria-hidden="true"></span><span>${escapeHtml(t('Deleting…'))}</span>`;
    startProgress();
    try {
      await state.onConfirm(state.mode, input.value.trim());
      state.loading = false;
      stopProgress();
      close();
    } catch {
      state.loading = false;
      stopProgress();
      confirmButton.disabled = false;
      confirmButton.classList.remove('is-loading');
      refresh();
      confirmButton.focus();
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [
      ...modal.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ].filter((element) => element.offsetParent !== null);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  for (const button of modeButtons) {
    button.addEventListener('click', () => {
      state.mode = button.dataset.deleteMode === 'permanent' ? 'permanent' : 'trash';
      refresh();
    });
  }
  input.addEventListener('input', refresh);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && input.value.trim() === 'DELETE') {
      event.preventDefault();
      void confirm();
    }
  });
  cancelButton.addEventListener('click', close);
  host.querySelectorAll('[data-modal-cancel]').forEach((button) => {
    if (button !== cancelButton) button.addEventListener('click', close);
  });
  confirmButton.addEventListener('click', () => void confirm());
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });
  document.addEventListener('keydown', onKeyDown, true);
}

export function openUninstallModal(app: AppItem, onConfirm: () => Promise<void>): void {
  const host = document.getElementById('modal-root');
  if (!host || !app.uninstallString) return;
  const previouslyFocused =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;

  host.innerHTML = `<div class="overlay modal-overlay">
    <div class="modal uninstall-modal" role="dialog" aria-modal="true" aria-labelledby="uninstall-title">
      <div class="modal-head">
        <span class="modal-icon danger">${icon('alert-triangle', { size: 18 })}</span>
        <div>
          <div class="eyebrow">${escapeHtml(t('Uninstall application'))}</div>
          <h2 id="uninstall-title">${escapeHtml(t('Uninstall {name}?', { name: app.name }))}</h2>
        </div>
        <button type="button" class="icon-btn modal-close" data-modal-cancel aria-label="${escapeHtml(t('Close'))}">${icon('x', { size: 14 })}</button>
      </div>
      <div class="modal-body">
        <p class="delete-summary"><strong>${escapeHtml(app.name)}</strong>${app.version ? ` ${escapeHtml(app.version)}` : ''}${app.publisher ? ` · ${escapeHtml(app.publisher)}` : ''}</p>
        <p class="uninstall-copy">${escapeHtml(t('This launches the vendor\'s uninstaller. It may remove application data, settings and caches outside the scanned folder.'))}</p>
        <div class="uninstall-command" title="${escapeHtml(app.uninstallString)}">${escapeHtml(app.uninstallString)}</div>
        <p class="delete-note">${icon('shield-check', { size: 13 })}<span>${escapeHtml(t('The command comes from the Windows uninstall registry and is shown before it runs.'))}</span></p>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-modal-cancel>${escapeHtml(t('Cancel'))}</button>
        <button type="button" class="btn btn-danger" data-modal-confirm>${icon('trash', { size: 14 })}<span>${escapeHtml(t('Run uninstaller'))}</span></button>
      </div>
    </div>
  </div>`;

  const overlay = host.querySelector<HTMLElement>('.modal-overlay');
  const modal = host.querySelector<HTMLElement>('.modal');
  const cancelButton = host.querySelector<HTMLButtonElement>('[data-modal-cancel]');
  const confirmButton = host.querySelector<HTMLButtonElement>('[data-modal-confirm]');
  if (!overlay || !modal || !cancelButton || !confirmButton) return;
  setBackgroundInert(true);
  window.setTimeout(() => cancelButton.focus(), 30);

  const close = (): void => {
    if (confirmButton.disabled) return;
    host.innerHTML = '';
    setBackgroundInert(false);
    previouslyFocused?.focus({ preventScroll: true });
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  };

  cancelButton.addEventListener('click', close);
  host.querySelectorAll('[data-modal-cancel]').forEach((button) => {
    if (button !== cancelButton) button.addEventListener('click', close);
  });
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });
  document.addEventListener('keydown', onKeyDown, true);

  confirmButton.addEventListener('click', async () => {
    confirmButton.disabled = true;
    confirmButton.classList.add('is-loading');
    confirmButton.innerHTML = `<span class="button-spinner" aria-hidden="true"></span><span>${escapeHtml(t('Starting…'))}</span>`;
    try {
      await onConfirm();
      confirmButton.disabled = false;
      close();
    } catch {
      confirmButton.disabled = false;
      confirmButton.classList.remove('is-loading');
      confirmButton.innerHTML = `${icon('trash', { size: 14 })}<span>${escapeHtml(t('Run uninstaller'))}</span>`;
      confirmButton.focus();
    }
  });
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

export function openConfirmModal(options: ConfirmOptions): void {
  const host = document.getElementById('modal-root');
  if (!host) return;
  const previouslyFocused =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;

  host.innerHTML = `<div class="overlay modal-overlay">
    <div class="modal confirm-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-modal-title">
      <div class="modal-head">
        <span class="modal-icon${options.danger ? ' danger' : ''}">${icon(options.danger ? 'alert-triangle' : 'info', { size: 18 })}</span>
        <div>
          <div class="eyebrow">${escapeHtml(t('Confirm'))}</div>
          <h2 id="confirm-modal-title">${escapeHtml(options.title)}</h2>
        </div>
        <button type="button" class="icon-btn modal-close" data-confirm-cancel aria-label="${escapeHtml(t('Close'))}">${icon('x', { size: 14 })}</button>
      </div>
      <div class="modal-body">
        <p class="confirm-message">${escapeHtml(options.message)}</p>
        <p class="confirm-error" id="confirm-error" hidden></p>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-confirm-cancel>${escapeHtml(t('Cancel'))}</button>
        <button type="button" class="btn ${options.danger ? 'btn-danger' : 'btn-primary'}" data-confirm-accept>${escapeHtml(options.confirmLabel ?? t('Confirm'))}</button>
      </div>
    </div>
  </div>`;

  const overlay = host.querySelector<HTMLElement>('.modal-overlay');
  const modal = host.querySelector<HTMLElement>('.modal');
  const cancelButton = host.querySelector<HTMLButtonElement>('[data-confirm-cancel]');
  const acceptButton = host.querySelector<HTMLButtonElement>('[data-confirm-accept]');
  const errorBox = host.querySelector<HTMLElement>('#confirm-error');
  if (!overlay || !modal || !cancelButton || !acceptButton || !errorBox) return;

  setBackgroundInert(true);
  window.setTimeout(() => cancelButton.focus(), 30);

  const close = (): void => {
    if (acceptButton.disabled) return;
    document.removeEventListener('keydown', onKeyDown, true);
    host.innerHTML = '';
    setBackgroundInert(false);
    previouslyFocused?.focus({ preventScroll: true });
  };

  const accept = async (): Promise<void> => {
    if (acceptButton.disabled) return;
    acceptButton.disabled = true;
    errorBox.hidden = true;
    const label = acceptButton.textContent ?? '';
    acceptButton.textContent = t('Working…');
    try {
      await options.onConfirm();
      acceptButton.disabled = false;
      close();
    } catch (error) {
      acceptButton.disabled = false;
      acceptButton.textContent = label;
      errorBox.textContent = error instanceof Error ? error.message : String(error);
      errorBox.hidden = false;
      acceptButton.focus();
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [
      ...modal.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ].filter((element) => element.offsetParent !== null);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  cancelButton.addEventListener('click', close);
  host.querySelectorAll('[data-confirm-cancel]').forEach((button) => {
    if (button !== cancelButton) button.addEventListener('click', close);
  });
  acceptButton.addEventListener('click', () => void accept());
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });
  document.addEventListener('keydown', onKeyDown, true);
}
