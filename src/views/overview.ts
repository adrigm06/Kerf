import { categoryColor, categoryLabel, isGameKind, groupMeta } from '../catalog';
import {
  escapeHtml,
  formatBytes,
  formatCount,
  formatPercent,
  parentPath,
  relativeTime,
} from '../format';
import { categoryIcon, icon } from '../icons';
import { locale, t } from '../i18n';
import { selection } from '../store';
import { state } from '../state';
import type { Category, FileItem, GroupItem, Overview, OverviewCategory } from '../types';
import { renderDetailsPanel } from '../components/details';
import { kindBadge } from '../components/badges';

function catBlocks(category: OverviewCategory): string {
  const remaining = Math.max(0, category.bytes - category.items.reduce((sum, item) => sum + item.size, 0));
  const block = (size: number, index: number, rest = false): string => {
    const share = category.bytes > 0 ? (size / category.bytes) * 1000 : 0;
    const brightness = rest ? 0.6 : 0.9 + (index % 3) * 0.04;
    return `<span class="cat-block${rest ? ' cat-block-rest' : ''}" style="flex-grow:${Math.max(share, 0.2).toFixed(2)};filter:brightness(${brightness.toFixed(2)})"></span>`;
  };
  return [
    ...category.items.map((item, index) => block(item.size, index)),
    ...(remaining > 0 ? [block(remaining, category.items.length, true)] : []),
  ].join('');
}

function categorySegment(category: OverviewCategory, total: number): string {
  const color = categoryColor(category.category);
  const active = state.overviewFilter === category.category;
  const dimmed = state.overviewFilter !== null && !active;
  const grow = total > 0 ? (category.bytes / total) * 1000 : 1;
  const showLabel = category.share >= 0.041;
  const label = categoryLabel(category.category);
  return `<button type="button"
    class="cat-seg${active ? ' is-filter' : ''}${dimmed ? ' is-dim' : ''}"
    style="--cat:${color};flex-grow:${grow.toFixed(3)}"
    data-action="filter-category"
    data-category="${category.category}"
    data-tip-category="${category.category}"
    aria-pressed="${active}"
    aria-label="${escapeHtml(t('{label}, {size}, {pct} of scanned bytes', { label, size: formatBytes(category.bytes), pct: formatPercent(category.share) }))}">
    <span class="cat-blocks" aria-hidden="true">${catBlocks(category)}</span>
    ${showLabel ? `<span class="cat-label"><span>${escapeHtml(label)}</span><span>${formatBytes(category.bytes)}</span></span>` : ''}
  </button>`;
}

function legendItem(category: OverviewCategory): string {
  const active = state.overviewFilter === category.category;
  const dimmed = state.overviewFilter !== null && !active;
  return `<button type="button"
    class="legend-item${active ? ' is-active' : ''}${dimmed ? ' is-dim' : ''}"
    style="--cat:${categoryColor(category.category)}"
    data-action="filter-category"
    data-category="${category.category}"
    data-tip-category="${category.category}"
    aria-pressed="${active}">
    <span class="legend-dot"></span>
    <span class="legend-name">${escapeHtml(categoryLabel(category.category))}</span>
    <span class="legend-size">${formatBytes(category.bytes)}</span>
    <span class="legend-pct">${formatPercent(category.share)}</span>
  </button>`;
}

function fileRow(item: FileItem, index: number): string {
  const selected = selection.has(item.id);
  const color = categoryColor(item.category);
  return `<div class="file-row${selected ? ' is-selected' : ''}" data-row-id="${item.id}" data-row-index="${index}" role="row" tabindex="0" aria-selected="${selected}" style="--cat:${color}">
    <button type="button" class="check${selected ? ' is-checked' : ''}" role="checkbox" aria-checked="${selected}" aria-label="${escapeHtml(t('Select {name}', { name: item.name }))}" data-action="toggle-select" data-id="${item.id}">
      ${icon('check', { size: 11 })}
    </button>
    <span class="file-icon">${categoryIcon(item.category, 16)}</span>
    <span class="file-main">
      <span class="file-name-line">
        <span class="file-name">${escapeHtml(item.name)}</span>
        <span class="file-cat">${escapeHtml(categoryLabel(item.category))}</span>
      </span>
      <span class="file-path">${escapeHtml(parentPath(item.path))}</span>
    </span>
    <span class="row-actions">
      <button type="button" class="row-action" data-action="reveal-item" data-id="${item.id}" aria-label="${escapeHtml(t('Reveal {name} in Explorer', { name: item.name }))}" title="${escapeHtml(t('Reveal in Explorer'))}">
        ${icon('external-link', { size: 14 })}
      </button>
      <button type="button" class="row-action danger" data-action="delete-item" data-id="${item.id}" aria-label="${escapeHtml(t('Move {name} to Recycle Bin', { name: item.name }))}" title="${escapeHtml(t('Move to Recycle Bin'))}">
        ${icon('trash', { size: 14 })}
      </button>
    </span>
    <span class="file-modified">${escapeHtml(relativeTime(item.modified))}</span>
    <span class="file-size">${formatBytes(item.size)}</span>
  </div>`;
}

function smartPreview(groups: GroupItem[]): GroupItem[] {
  const picks: GroupItem[] = [];
  const game = groups.find((group) => isGameKind(group.kind));
  const project = groups.find((group) => group.kind === 'project');
  const custom = groups.find((group) => group.kind === 'custom');
  if (game) picks.push(game);
  if (project) picks.push(project);
  if (custom) picks.push(custom);
  for (const group of groups) {
    if (picks.length >= 3) break;
    if (!picks.includes(group)) picks.push(group);
  }
  return picks.slice(0, 3);
}

function smartCard(group: GroupItem): string {
  const meta = groupMeta(group.kind);
  return `<button type="button" class="smart-card" data-action="open-group-map" data-id="${group.id}" style="--kind:${meta.color}">
    <span class="smart-card-main">
      ${kindBadge(group.kind)}
      <span class="smart-name">${escapeHtml(group.name)}</span>
    </span>
    <span class="smart-size">${formatBytes(group.size)}</span>
    ${icon('chevron-right', { size: 14, class: 'smart-chevron' })}
  </button>`;
}

function diskCard(overview: Overview): string {
  const total = overview.diskTotalBytes ?? Math.max(overview.summary.totalBytes, 1);
  const free = overview.freeBytes ?? Math.max(0, total - overview.summary.totalBytes);
  const used = Math.max(0, total - free);
  const share = total > 0 ? used / total : 0;
  const rootMount = overview.summary.root.match(/^[A-Za-z]:/)?.[0] ?? 'C:';
  return `<div class="disk-card">
    <div class="disk-head">
      <span class="disk-title">${icon('hard-drive', { size: 14 })}<span>${escapeHtml(t('Local disk {mount}', { mount: rootMount.toUpperCase() }))}</span></span>
      <span class="disk-percent">${escapeHtml(t('{pct} used', { pct: formatPercent(share, 0) }))}</span>
    </div>
    <div class="disk-main">
      <span class="disk-used">${formatBytes(used)}</span>
      <span class="disk-total">${escapeHtml(t('of {size}', { size: formatBytes(total) }))}</span>
    </div>
    <div class="disk-track" role="img" aria-label="${escapeHtml(t('{pct} of the disk is used', { pct: formatPercent(share, 0) }))}">
      <span style="width:${(share * 100).toFixed(2)}%"></span>
    </div>
    <div class="disk-foot">
      <span>${escapeHtml(t('{size} free', { size: formatBytes(free) }))}</span>
      <span class="disk-fs">NTFS</span>
    </div>
    <div class="disk-actions">
      <button type="button" class="btn btn-secondary disk-scan" data-action="scan-again">
        ${icon('rotate-cw', { size: 14 })}<span>${escapeHtml(t('Scan again'))}</span>
      </button>
      <button type="button" class="btn btn-quiet disk-change" data-action="scan-folder">
        ${icon('folder-open', { size: 14 })}<span>${escapeHtml(t('Choose folder'))}</span>
      </button>
    </div>
  </div>`;
}

function signedSize(bytes: number): string {
  if (bytes === 0) return '0 B';
  return `${bytes > 0 ? '+' : '−'}${formatBytes(Math.abs(bytes))}`;
}

function changesBand(): string {
  const report = state.changes;
  const changes = report?.changes;
  if (!report?.available || !changes) return '';
  const date = report.previousScannedAt
    ? new Date(report.previousScannedAt).toLocaleDateString(locale(), {
        day: 'numeric',
        month: 'short',
      })
    : '';
  const growing = changes.netBytes > 0;
  const same = changes.netBytes === 0;
  const chips = changes.topDirs
    .filter((entry) => entry.delta !== 0)
    .slice(0, 3)
    .map(
      (entry) => `<span class="changes-chip ${entry.delta > 0 ? 'is-up' : 'is-down'}">
        <span class="changes-chip-name">${escapeHtml(entry.name)}</span>
        <span class="changes-chip-delta">${signedSize(entry.delta)}</span>
      </span>`,
    )
    .join('');
  return `<section class="changes-band" aria-labelledby="changes-band-title">
    <div class="changes-copy">
      <div class="changes-label" id="changes-band-title">${escapeHtml(t('Since the last scan'))}</div>
      <div class="changes-net ${same ? '' : growing ? 'is-up' : 'is-down'}">
        <strong>${signedSize(changes.netBytes)}</strong>
        <span>${escapeHtml(t(same ? 'no change' : growing ? 'more than last time' : 'less than last time'))}</span>
      </div>
      <div class="changes-date">${escapeHtml(t('Compared with {date}', { date }))}</div>
    </div>
    ${chips ? `<div class="changes-chips">${chips}</div>` : '<div class="changes-chips"></div>'}
    <button type="button" class="text-link" data-action="open-changes">
      <span>${escapeHtml(t('See what changed'))}</span>${icon('arrow-right', { size: 13 })}
    </button>
  </section>`;
}

export function renderOverview(overview: Overview): string {
  const summary = overview.summary;
  const total = overview.categories.reduce((sum, category) => sum + category.bytes, 0);
  const categories = [...overview.categories].sort((a, b) => b.bytes - a.bytes);
  const totalLabel = formatBytes(summary.totalBytes);
  const [value, unit] = totalLabel.split(' ');
  const rootMount = summary.root.match(/^[A-Za-z]:\\?/)?.[0] ?? 'C:\\';
  const groups = state.groups.length > 0 ? state.groups : overview.groups;
  const preview = smartPreview(groups);
  const selected = selection.last;

  return `<section class="view view-overview" aria-label="${escapeHtml(t('Overview'))}">
    <div class="hero">
      <div class="hero-copy">
        <div class="eyebrow hero-eyebrow">
          <span class="eyebrow-mark"></span>
          <span>${escapeHtml(t('Scanned folder'))}</span>
          <span class="hero-root">${escapeHtml(summary.rootName)}</span>
        </div>
        <h1 class="hero-total" aria-label="${escapeHtml(t('{size} scanned', { size: totalLabel }))}">
          <span class="hero-number">${escapeHtml(value)}</span><span class="hero-unit">${escapeHtml(unit ?? 'GB')}</span>
        </h1>
        <div class="hero-meta">
          <span>${formatCount(summary.files)} ${escapeHtml(t(summary.files === 1 ? 'file' : 'files'))}</span>
          <span class="meta-sep" aria-hidden="true">·</span>
          <span>${formatBytes(summary.totalBytes)}</span>
          ${summary.measure === 'allocated' ? `<span class="measure-badge">${escapeHtml(t('on disk'))}</span>` : ''}
          <span class="meta-sep" aria-hidden="true">·</span>
          <span>${escapeHtml(t('scanned in {n}s', { n: Math.max(1, Math.round(summary.elapsedMs / 1000)) }))}</span>
          <span class="root-chip" title="${escapeHtml(summary.root)}">${icon('hard-drive', { size: 11 })}<span>${escapeHtml(rootMount)}</span></span>
        </div>
      </div>
      <div class="hero-side">${diskCard(overview)}</div>
    </div>

    <div class="category-block">
      <div class="cat-strip" role="group" aria-label="${escapeHtml(t('Scanned bytes by category'))}">
        ${categories.map((category) => categorySegment(category, total)).join('')}
      </div>
      <div class="legend" role="group" aria-label="${escapeHtml(t('Categories'))}">
        ${categories.map(legendItem).join('')}
        <button type="button" class="legend-clear" data-action="clear-category" ${state.overviewFilter ? '' : 'hidden'}>${icon('x', { size: 12 })}<span>${escapeHtml(t('Clear filter'))}</span></button>
      </div>
    </div>

    ${changesBand()}

    <div class="overview-grid">
      <div class="overview-left">
        <section class="largest" aria-labelledby="largest-title">
          <div class="section-head">
            <div class="section-heading">
              <h2 class="section-title" id="largest-title">${escapeHtml(t('Largest files'))}</h2>
              <span class="section-sub">${escapeHtml(t('Top {n} of {total} files', { n: overview.largest.length, total: formatCount(summary.files) }))}</span>
            </div>
            <button type="button" class="text-link" data-action="navigate" data-view="files">
              <span>${escapeHtml(t('View all'))}</span>${icon('arrow-right', { size: 13 })}
            </button>
          </div>
          <div class="file-list" role="table" aria-label="${escapeHtml(t('Largest files'))}">
            ${overview.largest.map((item, index) => fileRow(item, index)).join('')}
          </div>
        </section>

        ${preview.length > 0 ? `<section class="smart-section" aria-labelledby="smart-title">
          <div class="section-head compact">
            <div class="section-heading">
              <h2 class="section-title" id="smart-title">${escapeHtml(t('Smart groups'))}</h2>
              <span class="section-sub">${escapeHtml(t('Folders that behave like apps'))}</span>
            </div>
            <button type="button" class="text-link" data-action="navigate" data-view="folders">
              <span>${escapeHtml(t('View all'))}</span>${icon('arrow-right', { size: 13 })}
            </button>
          </div>
          <div class="smart-row">
            ${preview.map(smartCard).join('')}
          </div>
        </section>` : ''}
      </div>

      <div class="details-slot" id="overview-details">
        ${renderDetailsPanel({ item: selected, overview, groups, variant: 'overview' })}
      </div>
    </div>
  </section>`;
}

export interface CategoryTooltipModel {
  label: string;
  color: string;
  bytes: string;
  share: string;
  files: string;
  items: string;
}

export function categoryTooltip(category: Category): CategoryTooltipModel {
  const categoryStat = state.overview?.categories.find((entry) => entry.category === category);
  return {
    label: categoryLabel(category),
    color: categoryColor(category),
    bytes: formatBytes(categoryStat?.bytes ?? 0),
    share: formatPercent(categoryStat?.share ?? 0),
    files: formatCount(categoryStat?.files ?? 0),
    items: `${categoryStat?.items.length ?? 0} ${t(categoryStat?.items.length === 1 ? 'largest item' : 'largest items')}`,
  };
}
