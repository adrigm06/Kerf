import * as api from '../api';
import { escapeHtml, formatBytes, formatCount } from '../format';
import { icon } from '../icons';
import { t } from '../i18n';
import { selection } from '../store';
import type { DuplicateFile, DuplicateGroup, DuplicateScan } from '../types';

interface Options {
  onDelete: () => void;
}

function basename(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

function keepFirst(files: DuplicateFile[]): DuplicateFile | null {
  return (
    [...files].sort(
      (a, b) => (a.modified ?? 0) - (b.modified ?? 0) || a.path.localeCompare(b.path),
    )[0] ?? null
  );
}

export function openDuplicatesModal(options: Options): void {
  const host = document.getElementById('modal-root');
  if (!host) return;
  const previousFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  let status: DuplicateScan | null = null;
  let groups: DuplicateGroup[] = [];
  let selected = new Set<number>();
  let timer = 0;
  let closed = false;
  const byNode = new Map<number, DuplicateFile>();

  const indexGroups = (): void => {
    byNode.clear();
    for (const group of groups) {
      for (const file of group.files) byNode.set(file.node, file);
    }
  };

  const selectedBytes = (): number => {
    let bytes = 0;
    for (const node of selected) bytes += byNode.get(node)?.size ?? 0;
    return bytes;
  };

  const startScreen = (): string => `<div class="dup-start">
    <p>${escapeHtml(t('Kerf compares files by size and content. Only files that appear more than once are listed.'))}</p>
    <label class="dup-size">
      <span>${escapeHtml(t('Minimum file size'))}</span>
      <select id="dup-min-size">
        <option value="${1 << 20}" selected>${escapeHtml(t('1 MB'))}</option>
        <option value="${10 << 20}">${escapeHtml(t('10 MB'))}</option>
        <option value="${100 << 20}">${escapeHtml(t('100 MB'))}</option>
      </select>
    </label>
    <p class="dup-hint">${icon('info', { size: 12 })}<span>${escapeHtml(t('Reading many large files can take a while. You can cancel at any time.'))}</span></p>
  </div>`;

  const runningScreen = (): string => {
    const progress = status?.progress;
    const total = progress?.totalBytes ?? 0;
    const done = progress?.bytes ?? 0;
    const percent = total > 0 ? Math.min(1, done / total) : 0;
    return `<div class="dup-running">
      <div class="dup-progress-head">
        <strong>${escapeHtml(t('Reading files…'))}</strong>
        <span>${formatBytes(done)} / ${formatBytes(total)}</span>
      </div>
      <div class="dup-bar"><span style="width:${(percent * 100).toFixed(1)}%"></span></div>
      <p class="dup-hint">${escapeHtml(
        t('{files} of {total} files checked.', {
          files: formatCount(progress?.files ?? 0),
          total: formatCount(progress?.totalFiles ?? 0),
        }),
      )}</p>
    </div>`;
  };

  const resultScreen = (): string => {
    if (!status) return '';
    if (status.state === 'error') {
      return `<div class="dup-empty">${icon('alert-triangle', { size: 20 })}<p>${escapeHtml(status.error ?? t('The search failed.'))}</p></div>`;
    }
    if (status.state === 'cancelled') {
      return `<div class="dup-empty">${icon('info', { size: 20 })}<p>${escapeHtml(t('Search cancelled. Results were discarded.'))}</p></div>`;
    }
    if (groups.length === 0) {
      return `<div class="dup-empty">${icon('check', { size: 20 })}<p>${escapeHtml(t('No duplicates found above the selected size.'))}</p></div>`;
    }
    const wasted = groups.reduce((sum, group) => sum + group.wasted, 0);
    const visible = groups.slice(0, 100);
    return `<div class="dup-summary">
      <span>${escapeHtml(t('{groups} groups', { groups: formatCount(groups.length) }))}</span>
      <span class="dup-summary-waste">${escapeHtml(t('{size} recoverable', { size: formatBytes(wasted) }))}</span>
    </div>
    <div class="dup-groups">
      ${visible
        .map((group, index) => {
          const oldest = keepFirst(group.files);
          return `<div class="dup-group">
            <div class="dup-group-head">
              <div class="dup-group-meta">
                <strong>${formatBytes(group.size)}</strong>
                <span>${escapeHtml(
                  t('{n} copies · {size} recoverable', {
                    n: group.files.length,
                    size: formatBytes(group.wasted),
                  }),
                )}</span>
              </div>
              <button type="button" class="btn btn-sm btn-secondary" data-dup-select="${index}">
                ${escapeHtml(t('Keep the oldest'))}
              </button>
            </div>
            <div class="dup-files">
              ${group.files
                .map(
                  (file) => `<label class="dup-file">
                    <input type="checkbox" data-dup-node="${file.node}" ${selected.has(file.node) ? 'checked' : ''}>
                    <span class="dup-file-main">
                      <span class="dup-file-name">${escapeHtml(basename(file.path))}${file.node === oldest?.node ? `<em>${escapeHtml(t('kept'))}</em>` : ''}</span>
                      <span class="dup-file-path">${escapeHtml(file.path)}</span>
                    </span>
                    <span class="dup-file-size">${formatBytes(file.size)}</span>
                  </label>`,
                )
                .join('')}
            </div>
          </div>`;
        })
        .join('')}
      ${groups.length > visible.length ? `<p class="dup-hint">${escapeHtml(t('Showing the {n} largest groups.', { n: visible.length }))}</p>` : ''}
    </div>`;
  };

  const paint = (): void => {
    const body = host.querySelector<HTMLElement>('#dup-body');
    const foot = host.querySelector<HTMLElement>('#dup-foot');
    if (!body || !foot) return;
    if (!status) {
      body.innerHTML = `<p class="dup-hint">${escapeHtml(t('Loading…'))}</p>`;
      return;
    }
    if (status.state === 'idle') {
      body.innerHTML = startScreen();
      foot.innerHTML = `<button type="button" class="btn btn-primary" data-dup-start>${escapeHtml(t('Find duplicates'))}</button>
        <button type="button" class="btn btn-quiet" data-dup-close>${escapeHtml(t('Close'))}</button>`;
      return;
    }
    if (status.state === 'running') {
      body.innerHTML = runningScreen();
      foot.innerHTML = `<button type="button" class="btn btn-secondary" data-dup-cancel>${escapeHtml(t('Cancel search'))}</button>
        <button type="button" class="btn btn-quiet" data-dup-close>${escapeHtml(t('Close'))}</button>`;
      return;
    }
    body.innerHTML = resultScreen();
    const count = selected.size;
    foot.innerHTML = `<span class="dup-selected" id="dup-selected">${escapeHtml(
      t('{n} selected · {size}', { n: count, size: formatBytes(selectedBytes()) }),
    )}</span>
      <div class="dup-foot-actions">
        <button type="button" class="btn btn-quiet" data-dup-close>${escapeHtml(t('Close'))}</button>
        <button type="button" class="btn btn-danger-quiet" data-dup-delete ${count === 0 ? 'disabled' : ''}>
          ${icon('trash', { size: 13 })}<span>${escapeHtml(t('Move to Recycle Bin'))}</span>
        </button>
      </div>`;
  };

  const refresh = async (): Promise<void> => {
    if (closed) return;
    try {
      status = await api.getDuplicateScan();
      if (closed) return;
      if (status.state === 'done' && groups.length === 0) {
        groups = await api.getDuplicateGroups();
        indexGroups();
      }
      paint();
      if (status.state === 'running') {
        timer = window.setTimeout(() => void refresh(), 400);
      }
    } catch {
      if (!closed) {
        status = null;
        paint();
      }
    }
  };

  const close = (): void => {
    closed = true;
    if (timer) window.clearTimeout(timer);
    document.removeEventListener('keydown', onKeyDown, true);
    host.innerHTML = '';
    setInert(false);
    previousFocus?.focus({ preventScroll: true });
  };

  const setInert = (inert: boolean): void => {
    document.querySelectorAll<HTMLElement>('.app-shell').forEach((element) => {
      if (inert) element.setAttribute('inert', '');
      else element.removeAttribute('inert');
    });
  };

  host.innerHTML = `<div class="overlay modal-overlay dup-overlay">
    <div class="modal dup-modal" role="dialog" aria-modal="true" aria-labelledby="dup-title">
      <div class="modal-head">
        <span class="modal-icon dup-icon">${icon('copy', { size: 18 })}</span>
        <div>
          <div class="eyebrow">${escapeHtml(t('Cleanup'))}</div>
          <h2 id="dup-title">${escapeHtml(t('Duplicate files'))}</h2>
          <p class="changes-subtitle">${escapeHtml(t('Same size and same content, in two or more places.'))}</p>
        </div>
        <button type="button" class="icon-btn modal-close" data-dup-close aria-label="${escapeHtml(t('Close'))}">${icon('x', { size: 14 })}</button>
      </div>
      <div class="modal-body dup-body" id="dup-body"></div>
      <div class="modal-actions dup-actions" id="dup-foot"></div>
    </div>
  </div>`;

  const overlay = host.querySelector<HTMLElement>('.dup-overlay');
  const closeButton = host.querySelector<HTMLButtonElement>('[data-dup-close]');
  if (!overlay || !closeButton) {
    host.innerHTML = '';
    return;
  }

  setInert(true);
  window.setTimeout(() => closeButton.focus(), 30);
  paint();
  void refresh();

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  };
  document.addEventListener('keydown', onKeyDown, true);

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });

  host.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || !target.dataset.dupNode) return;
    const node = Number(target.dataset.dupNode);
    if (!Number.isFinite(node)) return;
    if (target.checked) selected.add(node);
    else selected.delete(node);
    paint();
  });

  host.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('[data-dup-close]')) {
      close();
      return;
    }
    if (target.closest('[data-dup-start]')) {
      const select = host.querySelector<HTMLSelectElement>('#dup-min-size');
      const minSize = Number(select?.value ?? 1 << 20);
      groups = [];
      selected = new Set();
      byNode.clear();
      void api
        .startDuplicateScan(Number.isFinite(minSize) ? minSize : 1 << 20)
        .then((next) => {
          status = next;
          paint();
          if (next.state === 'running') void refresh();
          else if (next.state === 'done') void refresh();
        })
        .catch(() => {
          status = {
            state: 'error',
            running: false,
            minSize,
            progress: {
              files: 0,
              totalFiles: 0,
              bytes: 0,
              totalBytes: 0,
              groups: 0,
              errors: 0,
            },
            error: t('Could not start the duplicate search.'),
            elapsedMs: 0,
          };
          paint();
        });
      return;
    }
    if (target.closest('[data-dup-cancel]')) {
      void api.cancelDuplicateScan();
      return;
    }
    const select = target.closest<HTMLElement>('[data-dup-select]');
    if (select) {
      const index = Number(select.dataset.dupSelect);
      const group = groups[index];
      if (!group) return;
      const oldest = keepFirst(group.files);
      for (const file of group.files) {
        if (file.node !== oldest?.node) selected.add(file.node);
      }
      paint();
      return;
    }
    if (target.closest('[data-dup-delete]')) {
      if (selected.size === 0) return;
      selection.clear();
      for (const node of selected) {
        const file = byNode.get(node);
        if (!file) continue;
        selection.add({
          id: file.node,
          name: basename(file.path),
          path: file.path,
          size: file.size,
          category: 'other',
          kind: 'file',
          modified: file.modified,
        });
      }
      close();
      options.onDelete();
    }
  });
}
