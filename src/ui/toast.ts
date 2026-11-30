import { escapeHtml } from '../format';
import { icon } from '../icons';
import { t } from '../i18n';
import type { ToastOptions } from '../types';

const timers = new Map<HTMLElement, number>();
let toastId = 0;

export function showToast(options: ToastOptions): void {
  const host = document.getElementById('toasts');
  if (!host) return;
  const kind = options.kind ?? 'info';
  const toast = document.createElement('div');
  toast.className = `toast toast-${kind}`;
  toast.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  toast.dataset.toastId = String(++toastId);

  const glyph =
    kind === 'success'
      ? icon('circle-check', { size: 16 })
      : kind === 'error'
        ? icon('circle-alert', { size: 16 })
        : icon('info', { size: 16 });

  toast.innerHTML = `
    <span class="toast-icon">${glyph}</span>
    <div class="toast-copy">
      <div class="toast-title">${escapeHtml(options.title)}</div>
      ${options.message ? `<div class="toast-message">${escapeHtml(options.message)}</div>` : ''}
    </div>
    <button type="button" class="toast-close" aria-label="${escapeHtml(t('Dismiss notification'))}">${icon('x', { size: 13 })}</button>
    <span class="toast-progress"></span>
  `;

  const close = (): void => {
    const timer = timers.get(toast);
    if (timer) window.clearTimeout(timer);
    timers.delete(toast);
    toast.classList.add('is-leaving');
    window.setTimeout(() => toast.remove(), 180);
  };

  toast.querySelector('.toast-close')?.addEventListener('click', close);
  host.appendChild(toast);

  const children = host.querySelectorAll('.toast');
  if (children.length > 3) children[0]?.remove();

  const timeout = options.timeout ?? (kind === 'error' ? 8000 : 5200);
  timers.set(toast, window.setTimeout(close, timeout));
}

export function clearToasts(): void {
  for (const timer of timers.values()) window.clearTimeout(timer);
  timers.clear();
  const host = document.getElementById('toasts');
  if (host) host.innerHTML = '';
}
