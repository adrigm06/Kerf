import * as api from '../api';
import { categoryLabel } from '../catalog';
import { escapeHtml, formatBytes, formatCount } from '../format';
import { icon } from '../icons';
import { locale, t } from '../i18n';
import { state } from '../state';
import { selection } from '../store';
import type { ChangeEntry, ScanChanges } from '../types';
import { showToast } from './toast';

function signedBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const sign = bytes > 0 ? '+' : '−';
  return `${sign}${formatBytes(Math.abs(bytes))}`;
}

function scanDate(ms: number | null): string {
  if (!ms) return '';
  return new Date(ms).toLocaleDateString(locale(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function row(entry: ChangeEntry, browsable: boolean): string {
  const positive = entry.delta > 0;
  const actions =
    entry.isDir || !entry.node
      ? ''
      : `<span class="changes-row-actions">
          <button type="button" class="icon-btn changes-action" data-change-reveal="${entry.node}" title="${escapeHtml(t('Reveal in Explorer'))}" aria-label="${escapeHtml(t('Reveal {name} in Explorer', { name: entry.name }))}">${icon('folder-open', { size: 13 })}</button>
          <button type="button" class="icon-btn changes-action is-danger" data-change-trash="${entry.node}" title="${escapeHtml(t('Move to Recycle Bin'))}" aria-label="${escapeHtml(t('Move {name} to the Recycle Bin', { name: entry.name }))}">${icon('trash', { size: 13 })}</button>
        </span>`;
  const body = `<span class="changes-row-icon">${icon(entry.isDir ? 'folder' : 'file', { size: 15 })}</span>
    <span class="changes-row-main">
      <span class="changes-row-name">${escapeHtml(entry.name)}</span>
      <span class="changes-row-path">${escapeHtml(entry.path)}</span>
    </span>
    <span class="changes-row-delta ${positive ? 'is-up' : 'is-down'}">${signedBytes(entry.delta)}</span>
    ${actions}`;
  if (!entry.isDir || !entry.node || !browsable) {
    return `<div class="changes-row is-static">${body}</div>`;
  }
  return `<button type="button" class="changes-row" data-change-node="${entry.node}" data-change-name="${escapeHtml(entry.name)}">${body}</button>`;
}

function list(entries: ChangeEntry[], browsable: boolean, empty: string): string {
  if (entries.length === 0) {
    return `<p class="changes-empty">${escapeHtml(t(empty))}</p>`;
  }
  return entries.map((entry) => row(entry, browsable)).join('');
}

function summaryMetrics(changes: ScanChanges): string {
  return `<div class="changes-metrics">
    <div class="changes-metric"><span>${escapeHtml(t('Added'))}</span><strong class="is-up">${formatBytes(changes.addedBytes)}</strong></div>
    <div class="changes-metric"><span>${escapeHtml(t('Removed'))}</span><strong class="is-down">${formatBytes(changes.removedBytes)}</strong></div>
    <div class="changes-metric"><span>${escapeHtml(t('Net change'))}</span><strong class="${changes.netBytes > 0 ? 'is-up' : 'is-down'}">${signedBytes(changes.netBytes)}</strong></div>
    <div class="changes-metric"><span>${escapeHtml(t('Files changed'))}</span><strong>${formatCount(changes.changedFiles)}</strong></div>
  </div>`;
}

function categories(changes: ScanChanges): string {
  if (changes.categories.length === 0) return '';
  return `<div class="changes-cats">${changes.categories
    .slice(0, 6)
    .map(
      (entry) => `<span class="changes-cat ${entry.delta > 0 ? 'is-up' : 'is-down'}">
        <span class="changes-cat-name">${escapeHtml(categoryLabel(entry.category))}</span>
        <span class="changes-cat-delta">${signedBytes(entry.delta)}</span>
      </span>`,
    )
    .join('')}</div>`;
}

export function openChangesModal(options: { onDelete: () => void }): void {
  const host = document.getElementById('modal-root');
  const report = state.changes;
  if (!host || !report?.available || !report.changes) return;
  const changes = report.changes;
  const previousFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  let stack: { node: number; name: string }[] = [];
  let current: ChangeEntry[] | null = null;

  const trail = (): string => {
    if (stack.length === 0) return escapeHtml(t('Every folder'));
    return `${escapeHtml(t('Every folder'))} ${stack
      .map((item) => `${icon('chevron-right', { size: 11 })} ${escapeHtml(item.name)}`)
      .join(' ')}`;
  };

  host.innerHTML = `<div class="overlay modal-overlay changes-overlay">
    <div class="modal changes-modal" role="dialog" aria-modal="true" aria-labelledby="changes-modal-title">
      <div class="modal-head">
        <span class="modal-icon changes-icon">${icon('rotate-cw', { size: 18 })}</span>
        <div>
          <div class="eyebrow">${escapeHtml(t('What changed'))}</div>
          <h2 id="changes-modal-title">${escapeHtml(t('Since the last scan'))}</h2>
          <p class="changes-subtitle">${escapeHtml(
            t('Compared with {date}', { date: scanDate(report.previousScannedAt) }),
          )}</p>
        </div>
        <button type="button" class="icon-btn modal-close" data-changes-close aria-label="${escapeHtml(t('Close'))}">${icon('x', { size: 14 })}</button>
      </div>
      <div class="modal-body changes-modal-body">
        ${summaryMetrics(changes)}
        ${categories(changes)}
        <section class="changes-section">
          <div class="changes-section-head">
            <h3 id="changes-browse-title">${escapeHtml(t('Folders'))}</h3>
            <div class="changes-crumb" id="changes-crumb">${trail()}</div>
          </div>
          <div class="changes-rows" id="changes-rows">${list(changes.topDirs, true, 'No folder changed more than 1 MB.')}</div>
          <div class="changes-section-foot" id="changes-back-wrap" hidden>
            <button type="button" class="text-link" data-changes-back>
              ${icon('arrow-left', { size: 12 })}<span>${escapeHtml(t('Back'))}</span>
            </button>
          </div>
        </section>
        <section class="changes-section" id="changes-files-section">
          <div class="changes-section-head"><h3>${escapeHtml(t('Largest file changes'))}</h3></div>
          <div class="changes-rows">${list(changes.topFiles, false, 'No file changed more than 1 MB.')}</div>
        </section>
        <p class="changes-footnote">${icon('info', { size: 12 })}<span>${escapeHtml(
          t('Sizes are compared with the previous scan of the same folder. Removed items cannot be opened.'),
        )}</span></p>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-changes-close>${escapeHtml(t('Close'))}</button>
      </div>
    </div>
  </div>`;

  const overlay = host.querySelector<HTMLElement>('.changes-overlay');
  const closeButton = host.querySelector<HTMLButtonElement>('[data-changes-close]');
  const rows = host.querySelector<HTMLElement>('#changes-rows');
  const crumb = host.querySelector<HTMLElement>('#changes-crumb');
  const title = host.querySelector<HTMLElement>('#changes-browse-title');
  const backWrap = host.querySelector<HTMLElement>('#changes-back-wrap');
  const filesSection = host.querySelector<HTMLElement>('#changes-files-section');
  if (!overlay || !closeButton || !rows || !crumb || !title || !backWrap || !filesSection) {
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

  const paint = (): void => {
    crumb.innerHTML = trail();
    backWrap.hidden = stack.length === 0;
    if (stack.length === 0) {
      title.textContent = t('Folders');
      rows.innerHTML = list(changes.topDirs, true, 'No folder changed more than 1 MB.');
      filesSection.hidden = false;
      return;
    }
    title.textContent = stack[stack.length - 1]?.name ?? t('Folders');
    filesSection.hidden = true;
    rows.innerHTML = current
      ? list(current, true, 'Nothing changed in this folder.')
      : `<p class="changes-empty">${escapeHtml(t('Loading…'))}</p>`;
  };

  const browse = async (node: number, name: string): Promise<void> => {
    stack = [...stack, { node, name }];
    current = null;
    paint();
    try {
      current = await api.getChangesAt(node);
    } catch {
      current = [];
    }
    paint();
  };

  setInert(true);
  window.setTimeout(() => closeButton.focus(), 30);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = Array.from(
      host.querySelectorAll<HTMLElement>('button:not([disabled]):not([hidden])'),
    ).filter((element) => element.offsetParent !== null);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  };
  document.addEventListener('keydown', onKeyDown, true);

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });

  const revealEntry = async (node: number): Promise<void> => {
    try {
      await api.revealItem(node);
    } catch (error) {
      showToast({
        kind: 'error',
        title: t('Could not open Explorer'),
        message: api.errorMessage(error),
      });
    }
  };

  const trashEntry = async (node: number): Promise<void> => {
    try {
      const info = await api.getNode(node);
      if (!info) {
        showToast({
          kind: 'error',
          title: t('Could not select that file'),
          message: t('It may have been removed by another change.'),
        });
        return;
      }
      selection.clear();
      const added = selection.add({
        id: info.id,
        name: info.name,
        path: info.path,
        size: info.size,
        category: info.category,
        kind: info.kind,
        modified: info.modified,
      });
      if (!added) {
        showToast({
          kind: 'error',
          title: t('Could not select that file'),
          message: t('It may be the scan root or already selected.'),
        });
        return;
      }
      close();
      options.onDelete();
    } catch (error) {
      showToast({
        kind: 'error',
        title: t('Could not select that file'),
        message: api.errorMessage(error),
      });
    }
  };

  host.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('[data-changes-close]')) {
      close();
      return;
    }
    const reveal = target.closest<HTMLElement>('[data-change-reveal]');
    if (reveal) {
      const node = Number(reveal.dataset.changeReveal);
      if (Number.isFinite(node)) void revealEntry(node);
      return;
    }
    const trash = target.closest<HTMLElement>('[data-change-trash]');
    if (trash) {
      const node = Number(trash.dataset.changeTrash);
      if (Number.isFinite(node)) void trashEntry(node);
      return;
    }
    const back = target.closest('[data-changes-back]');
    if (back) {
      stack = stack.slice(0, -1);
      current = null;
      paint();
      return;
    }
    const rowElement = target.closest<HTMLElement>('[data-change-node]');
    if (!rowElement) return;
    const node = Number(rowElement.dataset.changeNode);
    const name = rowElement.dataset.changeName ?? '';
    if (Number.isFinite(node)) void browse(node, name);
  });
}
