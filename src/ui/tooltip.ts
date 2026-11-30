import { escapeHtml } from '../format';

export interface TooltipRow {
  label: string;
  value: string;
  muted?: boolean;
}

export interface TooltipContent {
  title: string;
  subtitle?: string;
  color?: string;
  rows?: TooltipRow[];
  hint?: string;
}

let tooltip: HTMLElement | null = null;
let hideTimer = 0;

function element(): HTMLElement | null {
  if (!tooltip) tooltip = document.getElementById('tooltip');
  return tooltip;
}

export function showTooltip(content: TooltipContent, clientX: number, clientY: number): void {
  const el = element();
  if (!el) return;
  if (hideTimer) window.clearTimeout(hideTimer);
  const color = content.color ?? 'rgba(255,255,255,0.3)';
  const rows = (content.rows ?? [])
    .map(
      (row) =>
        `<div class="tip-row"><span>${escapeHtml(row.label)}</span><strong class="${row.muted ? 'muted' : ''}">${escapeHtml(row.value)}</strong></div>`,
    )
    .join('');
  el.innerHTML = `
    <div class="tip-title-row">
      <span class="tip-dot" style="background:${color}"></span>
      <span class="tip-title">${escapeHtml(content.title)}</span>
    </div>
    ${content.subtitle ? `<div class="tip-subtitle">${escapeHtml(content.subtitle)}</div>` : ''}
    ${rows ? `<div class="tip-rows">${rows}</div>` : ''}
    ${content.hint ? `<div class="tip-hint">${escapeHtml(content.hint)}</div>` : ''}
  `;
  el.setAttribute('aria-hidden', 'false');
  el.classList.add('is-visible');
  positionTooltip(clientX, clientY);
}

export function moveTooltip(clientX: number, clientY: number): void {
  if (!tooltip?.classList.contains('is-visible')) return;
  positionTooltip(clientX, clientY);
}

function positionTooltip(clientX: number, clientY: number): void {
  const el = element();
  if (!el) return;
  const offset = 16;
  const margin = 12;
  const rect = el.getBoundingClientRect();
  let x = clientX + offset;
  let y = clientY + offset;
  if (x + rect.width > window.innerWidth - margin) x = clientX - rect.width - offset;
  if (y + rect.height > window.innerHeight - margin) y = clientY - rect.height - offset;
  if (x < margin) x = margin;
  if (y < margin) y = margin;
  el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
}

export function hideTooltip(delay = 0): void {
  const el = element();
  if (!el) return;
  if (hideTimer) window.clearTimeout(hideTimer);
  const apply = (): void => {
    el.classList.remove('is-visible');
    el.setAttribute('aria-hidden', 'true');
  };
  if (delay > 0) hideTimer = window.setTimeout(apply, delay);
  else apply();
}
