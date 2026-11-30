import { escapeHtml, formatBytes, plural } from '../format';
import { icon } from '../icons';
import type { SelectableItem } from '../types';

interface ModalState {
  loading: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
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

export function openDeleteModal(items: SelectableItem[], onConfirm: () => Promise<void>): void {
  const host = document.getElementById('modal-root');
  if (!host || items.length === 0) return;
  const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const total = items.reduce((sum, item) => sum + item.size, 0);
  const sorted = [...items].sort((a, b) => b.size - a.size);
  const visible = sorted.slice(0, 4);

  host.innerHTML = `<div class="overlay modal-overlay">
    <div class="modal delete-modal" role="dialog" aria-modal="true" aria-labelledby="delete-modal-title" aria-describedby="delete-modal-desc">
      <div class="modal-head">
        <span class="modal-icon danger">${icon('trash', { size: 18 })}</span>
        <div>
          <div class="eyebrow">Confirm cleanup</div>
          <h2 id="delete-modal-title">Move ${items.length} ${plural(items.length, 'item')} to the Recycle Bin?</h2>
        </div>
        <button type="button" class="icon-btn modal-close" data-modal-cancel aria-label="Close">${icon('x', { size: 14 })}</button>
      </div>
      <div class="modal-body" id="delete-modal-desc">
        <p class="delete-summary"><strong>${formatBytes(total)}</strong> will be freed. Everything can be restored from the Recycle Bin.</p>
        <ul class="delete-list">
          ${visible
            .map(
              (item) => `<li>
                <span class="delete-item-name" title="${escapeHtml(item.path)}">${escapeHtml(item.name)}</span>
                <span class="delete-item-size">${formatBytes(item.size)}</span>
              </li>`,
            )
            .join('')}
          ${items.length > visible.length ? `<li class="delete-more">+ ${items.length - visible.length} more ${plural(items.length - visible.length, 'item')}</li>` : ''}
        </ul>
        <p class="delete-note">${icon('shield-check', { size: 13 })}<span>No permanent deletion. The scan root is protected by the app.</span></p>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-modal-cancel>Cancel</button>
        <button type="button" class="btn btn-danger" data-modal-confirm>${icon('trash', { size: 14 })}<span>Move to Recycle Bin</span></button>
      </div>
    </div>
  </div>`;

  const state: ModalState = { loading: false, onCancel: () => {}, onConfirm };
  const overlay = host.querySelector<HTMLElement>('.modal-overlay');
  const modal = host.querySelector<HTMLElement>('.modal');
  const cancelButton = host.querySelector<HTMLButtonElement>('[data-modal-cancel]');
  const confirmButton = host.querySelector<HTMLButtonElement>('[data-modal-confirm]');
  if (!overlay || !modal || !cancelButton || !confirmButton) return;

  setBackgroundInert(true);
  window.setTimeout(() => cancelButton.focus(), 30);

  const close = (): void => {
    if (state.loading) return;
    document.removeEventListener('keydown', onKeyDown, true);
    host.innerHTML = '';
    setBackgroundInert(false);
    previouslyFocused?.focus({ preventScroll: true });
  };
  state.onCancel = close;

  const confirm = async (): Promise<void> => {
    if (state.loading) return;
    state.loading = true;
    confirmButton.disabled = true;
    confirmButton.classList.add('is-loading');
    confirmButton.innerHTML = `<span class="button-spinner" aria-hidden="true"></span><span>Moving…</span>`;
    try {
      await state.onConfirm();
      state.loading = false;
      close();
    } catch {
      state.loading = false;
      confirmButton.disabled = false;
      confirmButton.classList.remove('is-loading');
      confirmButton.innerHTML = `${icon('trash', { size: 14 })}<span>Move to Recycle Bin</span>`;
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
    ].filter((el) => el.offsetParent !== null);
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
  host.querySelectorAll('[data-modal-cancel]').forEach((button) => {
    if (button !== cancelButton) button.addEventListener('click', close);
  });
  confirmButton.addEventListener('click', () => void confirm());
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });
  document.addEventListener('keydown', onKeyDown, true);
}

interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

export function openConfirmModal(options: ConfirmOptions): void {
  const host = document.getElementById('modal-root');
  if (!host) return;
  const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  host.innerHTML = `<div class="overlay modal-overlay">
    <div class="modal confirm-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-modal-title">
      <div class="modal-head">
        <span class="modal-icon${options.danger ? ' danger' : ''}">${icon(options.danger ? 'alert-triangle' : 'info', { size: 18 })}</span>
        <div>
          <div class="eyebrow">Confirm</div>
          <h2 id="confirm-modal-title">${escapeHtml(options.title)}</h2>
        </div>
        <button type="button" class="icon-btn modal-close" data-confirm-cancel aria-label="Close">${icon('x', { size: 14 })}</button>
      </div>
      <div class="modal-body">
        <p class="confirm-message">${escapeHtml(options.message)}</p>
        <p class="confirm-error" id="confirm-error" hidden></p>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-confirm-cancel>Cancel</button>
        <button type="button" class="btn ${options.danger ? 'btn-danger' : 'btn-primary'}" data-confirm-accept>${escapeHtml(options.confirmLabel ?? 'Confirm')}</button>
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
    document.removeEventListener('keydown', onKeyDown, true);
    host.innerHTML = '';
    setBackgroundInert(false);
    previouslyFocused?.focus({ preventScroll: true });
  };

  const accept = async (): Promise<void> => {
    if (acceptButton.disabled) return;
    acceptButton.disabled = true;
    errorBox.hidden = true;
    const label = acceptButton.textContent;
    acceptButton.textContent = 'Working…';
    try {
      await options.onConfirm();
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
