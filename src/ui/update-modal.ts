import { escapeHtml } from '../format';
import { icon } from '../icons';
import { locale, t } from '../i18n';
import type { UpdateInfo } from '../types';

export interface UpdateModalOptions {
  onDownload: () => Promise<void>;
  onSkip: () => void;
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

function releaseDate(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Announce a newer release.
 *
 * Kerf is portable, so this never installs anything: the primary action opens the
 * release page and the copy tells the user to replace their own executable.
 */
export function openUpdateModal(info: UpdateInfo, options: UpdateModalOptions): void {
  const host = document.getElementById('modal-root');
  if (!host) return;
  const previouslyFocused =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const published = releaseDate(info.publishedAt);
  const notes = info.notes.trim();

  host.innerHTML = `<div class="overlay modal-overlay">
    <div class="modal update-modal" role="dialog" aria-modal="true" aria-labelledby="update-modal-title" aria-describedby="update-modal-desc">
      <div class="modal-head">
        <span class="modal-icon accent">${icon('download', { size: 18 })}</span>
        <div>
          <div class="eyebrow">${escapeHtml(t('Update available'))}</div>
          <h2 id="update-modal-title">${escapeHtml(t('Kerf {version} is out', { version: info.latest }))}</h2>
        </div>
        <button type="button" class="icon-btn modal-close" data-update-cancel aria-label="${escapeHtml(t('Close'))}">${icon('x', { size: 14 })}</button>
      </div>
      <div class="modal-body" id="update-modal-desc">
        <div class="update-versions">
          <span class="update-version">v${escapeHtml(info.current)}</span>
          <span class="update-arrow" aria-hidden="true">${icon('arrow-right', { size: 14 })}</span>
          <span class="update-version is-latest">v${escapeHtml(info.latest)}</span>
          ${published ? `<span class="update-date">${escapeHtml(published)}</span>` : ''}
        </div>
        ${
          notes
            ? `<div class="update-notes" role="region" aria-label="${escapeHtml(t('Release notes'))}">${escapeHtml(notes)}</div>`
            : ''
        }
        <p class="update-hint">${icon('info', { size: 13 })}<span>${escapeHtml(t('Kerf is portable: download Kerf.exe, close it and replace your copy. Nothing on disk is touched for you.'))}</span></p>
        <p class="update-error" id="update-error" hidden></p>
      </div>
      <div class="modal-actions update-actions">
        <button type="button" class="text-link" data-update-skip>${escapeHtml(t('Skip this version'))}</button>
        <div class="update-action-buttons">
          <button type="button" class="btn btn-secondary" data-update-cancel>${escapeHtml(t('Remind me later'))}</button>
          <button type="button" class="btn btn-primary" data-update-download>${icon('download', { size: 14 })}<span>${escapeHtml(t('Download Kerf.exe'))}</span></button>
        </div>
      </div>
    </div>
  </div>`;

  const overlay = host.querySelector<HTMLElement>('.modal-overlay');
  const modal = host.querySelector<HTMLElement>('.modal');
  const cancelButton = host.querySelector<HTMLButtonElement>('[data-update-cancel]');
  const skipButton = host.querySelector<HTMLButtonElement>('[data-update-skip]');
  const downloadButton = host.querySelector<HTMLButtonElement>('[data-update-download]');
  const errorBox = host.querySelector<HTMLElement>('#update-error');
  if (!overlay || !modal || !cancelButton || !skipButton || !downloadButton || !errorBox) return;

  setBackgroundInert(true);
  window.setTimeout(() => downloadButton.focus(), 30);

  const close = (): void => {
    if (downloadButton.disabled) return;
    document.removeEventListener('keydown', onKeyDown, true);
    host.innerHTML = '';
    setBackgroundInert(false);
    previouslyFocused?.focus({ preventScroll: true });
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
        'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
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

  const download = async (): Promise<void> => {
    if (downloadButton.disabled) return;
    downloadButton.disabled = true;
    errorBox.hidden = true;
    try {
      await options.onDownload();
      close();
    } catch (error) {
      downloadButton.disabled = false;
      errorBox.textContent = error instanceof Error ? error.message : String(error);
      errorBox.hidden = false;
      downloadButton.focus();
    }
  };

  cancelButton.addEventListener('click', close);
  host.querySelectorAll('[data-update-cancel]').forEach((button) => {
    if (button !== cancelButton) button.addEventListener('click', close);
  });
  skipButton.addEventListener('click', () => {
    options.onSkip();
    close();
  });
  downloadButton.addEventListener('click', () => void download());
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });
  document.addEventListener('keydown', onKeyDown, true);
}
