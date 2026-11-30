import { CATEGORY_ORDER, categoryColor, categoryLabel } from '../catalog';
import {
  escapeHtml,
  formatBytes,
  formatCount,
  parentPath,
  relativeTime,
} from '../format';
import { categoryIcon, icon } from '../icons';
import { t } from '../i18n';
import { selection } from '../store';
import { state } from '../state';
import type { Category, FileItem, SortKey } from '../types';
import { renderDetailsPanel } from '../components/details';

function highlight(name: string, query: string): string {
  const trimmed = query.trim();
  if (!trimmed) return escapeHtml(name);
  const index = name.toLowerCase().indexOf(trimmed.toLowerCase());
  if (index < 0) return escapeHtml(name);
  const before = name.slice(0, index);
  const match = name.slice(index, index + trimmed.length);
  const after = name.slice(index + trimmed.length);
  return `${escapeHtml(before)}<mark>${escapeHtml(match)}</mark>${escapeHtml(after)}`;
}

function fileTableRow(item: FileItem, index: number): string {
  const selected = selection.has(item.id);
  return `<tr class="${selected ? 'is-selected' : ''}" data-row-id="${item.id}" data-row-index="${index}" tabindex="0" aria-selected="${selected}">
    <td class="cell-check">
      <button type="button" class="check${selected ? ' is-checked' : ''}" role="checkbox" aria-checked="${selected}" aria-label="${escapeHtml(t('Select {name}', { name: item.name }))}" data-action="toggle-select" data-id="${item.id}">
        ${icon('check', { size: 11 })}
      </button>
    </td>
    <td class="cell-name">
      <span class="table-file">
        <span class="file-icon small" style="--cat:${categoryColor(item.category)}">${categoryIcon(item.category, 14)}</span>
        <span class="table-name" title="${escapeHtml(item.name)}">${highlight(item.name, state.filesQuery)}</span>
      </span>
    </td>
    <td class="cell-category">
      <span class="table-cat" style="--cat:${categoryColor(item.category)}"><span class="table-cat-dot"></span>${escapeHtml(categoryLabel(item.category))}</span>
    </td>
    <td class="cell-location"><span class="table-path" title="${escapeHtml(item.path)}">${escapeHtml(parentPath(item.path))}</span></td>
    <td class="cell-modified">${escapeHtml(relativeTime(item.modified))}</td>
    <td class="cell-size">${formatBytes(item.size)}</td>
    <td class="cell-actions">
      <span class="row-actions">
        <button type="button" class="row-action" data-action="reveal-item" data-id="${item.id}" aria-label="${escapeHtml(t('Reveal {name} in Explorer', { name: item.name }))}" title="${escapeHtml(t('Reveal in Explorer'))}">
          ${icon('external-link', { size: 14 })}
        </button>
        <button type="button" class="row-action danger" data-action="delete-item" data-id="${item.id}" aria-label="${escapeHtml(t('Move {name} to Recycle Bin', { name: item.name }))}" title="${escapeHtml(t('Move to Recycle Bin'))}">
          ${icon('trash', { size: 14 })}
        </button>
      </span>
    </td>
  </tr>`;
}

function skeletonRows(): string {
  return Array.from({ length: 12 }, (_, index) => `<tr class="skeleton-row" aria-hidden="true">
    <td class="cell-check"><span class="skeleton skeleton-check"></span></td>
    <td class="cell-name"><span class="sk-row"><span class="skeleton skeleton-icon"></span><span class="skeleton skeleton-name" style="width:${120 + ((index * 43) % 180)}px"></span></span></td>
    <td class="cell-category"><span class="skeleton skeleton-cat"></span></td>
    <td class="cell-location"><span class="skeleton skeleton-loc" style="width:${110 + ((index * 27) % 120)}px"></span></td>
    <td class="cell-modified"><span class="skeleton skeleton-mod"></span></td>
    <td class="cell-size"><span class="skeleton skeleton-size"></span></td>
    <td class="cell-actions"></td>
  </tr>`).join('');
}

export function renderFilesResults(): string {
  if (state.filesLoading && !state.filesLoaded) {
    return `<div class="table-scroll" aria-busy="true">
      <table class="files-table" aria-label="${escapeHtml(t('Largest files'))}">
        ${tableHead()}
        <tbody>${skeletonRows()}</tbody>
      </table>
    </div>`;
  }

  if (state.files.length === 0) {
    const hasFilter = Boolean(state.filesQuery.trim()) || state.filesCategory !== 'all';
    return `<div class="files-empty">
      <span class="files-empty-icon">${icon(hasFilter ? 'search' : 'file', { size: 22 })}</span>
      <h2>${escapeHtml(t(hasFilter ? 'No files match this view' : 'No files indexed yet'))}</h2>
      <p>${escapeHtml(t(hasFilter ? 'Try a different name, path or category filter.' : 'Run a scan and the largest files will appear here.'))}</p>
      ${hasFilter ? `<button type="button" class="btn btn-secondary btn-sm" data-action="files-clear">${icon('x', { size: 13 })}<span>${escapeHtml(t('Clear filters'))}</span></button>` : ''}
    </div>`;
  }

  return `<div class="table-scroll" aria-busy="${state.filesLoading}">
    <table class="files-table" aria-label="${escapeHtml(t('Largest files'))}">
      ${tableHead()}
      <tbody>
        ${state.files.map((item, index) => fileTableRow(item, index)).join('')}
      </tbody>
    </table>
  </div>`;
}

function tableHead(): string {
  return `<thead>
    <tr>
      <th class="cell-check" scope="col"><span class="sr-only">${escapeHtml(t('Select'))}</span></th>
      <th class="cell-name" scope="col">${escapeHtml(t('Name'))}</th>
      <th class="cell-category" scope="col">${escapeHtml(t('Category'))}</th>
      <th class="cell-location" scope="col">${escapeHtml(t('Location'))}</th>
      <th class="cell-modified" scope="col">${escapeHtml(t('Modified'))}</th>
      <th class="cell-size" scope="col">${escapeHtml(t('Size'))}</th>
      <th class="cell-actions" scope="col"><span class="sr-only">${escapeHtml(t('Actions'))}</span></th>
    </tr>
  </thead>`;
}

function resultSummary(): string {
  if (state.filesLoading && !state.filesLoaded) return t('Loading files…');
  const total = state.files.reduce((sum, file) => sum + file.size, 0);
  const count = state.files.length;
  return `${formatCount(count)} ${t(count === 1 ? 'file' : 'files')} · ${formatBytes(total)}`;
}

function categoryOptions(): string {
  return [
    `<option value="all"${state.filesCategory === 'all' ? ' selected' : ''}>${escapeHtml(t('All categories'))}</option>`,
    ...CATEGORY_ORDER.map(
      (category) =>
        `<option value="${category}"${state.filesCategory === category ? ' selected' : ''}>${escapeHtml(categoryLabel(category))}</option>`,
    ),
  ].join('');
}

function sortOptions(): string {
  const options: { value: SortKey; label: string }[] = [
    { value: 'size', label: t('Sort: Size') },
    { value: 'name', label: t('Sort: Name') },
    { value: 'modified', label: t('Sort: Modified') },
  ];
  return options
    .map(
      (option) =>
        `<option value="${option.value}"${state.filesSort === option.value ? ' selected' : ''}>${option.label}</option>`,
    )
    .join('');
}

export function renderFiles(): string {
  const overview = state.overview;
  const selected = selection.last;
  const root = overview?.summary.root ?? t('No folder scanned');
  const totalFiles = overview ? formatCount(overview.summary.files) : '0';
  const totalBytes = overview ? formatBytes(overview.summary.totalBytes) : '—';

  return `<section class="view view-files" aria-label="${escapeHtml(t('Files'))}">
    <div class="page-head files-head">
      <div>
        <div class="eyebrow">${escapeHtml(t('All scan results'))}</div>
        <h1 class="page-title">${escapeHtml(t('Files'))}</h1>
        <p class="page-subtitle" title="${escapeHtml(root)}">${escapeHtml(root)}</p>
      </div>
      <div class="page-meta">${totalFiles} ${escapeHtml(t('files'))} · ${totalBytes} ${escapeHtml(t('indexed'))}</div>
    </div>

    <div class="files-toolbar">
      <label class="search-field" for="files-search">
        ${icon('search', { size: 15, class: 'search-icon' })}
        <input id="files-search" type="search" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(t('Search file names...'))}" value="${escapeHtml(state.filesQuery)}" aria-label="${escapeHtml(t('Search file names'))}" />
        <button type="button" class="search-clear${state.filesQuery ? '' : ' is-hidden'}" data-action="files-clear-search" aria-label="${escapeHtml(t('Clear search'))}">${icon('x', { size: 12 })}</button>
        <kbd class="search-kbd">Ctrl F</kbd>
      </label>
      <div class="select-wrap">
        <select id="files-category" aria-label="${escapeHtml(t('Filter by category'))}">${categoryOptions()}</select>
        ${icon('chevron-down', { size: 13, class: 'select-chevron' })}
      </div>
      <div class="select-wrap">
        <select id="files-sort" aria-label="${escapeHtml(t('Sort files'))}">${sortOptions()}</select>
        ${icon('chevron-down', { size: 13, class: 'select-chevron' })}
      </div>
      <div class="result-count" id="files-count" aria-live="polite">${resultSummary()}</div>
    </div>

    <div class="files-grid">
      <div class="table-shell" id="files-results">${renderFilesResults()}</div>
      <div class="details-slot files-details" id="files-details">
        ${renderDetailsPanel({ item: selected, overview, groups: state.groups, variant: 'files' })}
      </div>
    </div>
  </section>`;
}

export function updateFilesCount(): void {
  const count = document.getElementById('files-count');
  if (count) count.textContent = resultSummary();
}

export function isEmptyCategory(category: Category): boolean {
  return !state.overview?.categories.some((entry) => entry.category === category);
}
