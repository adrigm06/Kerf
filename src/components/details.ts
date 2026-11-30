import { categoryColor, categoryLabel, groupMeta, isPreviewableImage } from '../catalog';
import {
  escapeHtml,
  formatBytes,
  formatCount,
  formatPercent,
  formatDuration,
  parentPath,
  plural,
  relativeTime,
} from '../format';
import { icon } from '../icons';
import { t } from '../i18n';
import { activeAiProvider, state } from '../state';
import { selection } from '../store';
import type {
  DiskHealthReport,
  GroupItem,
  GroupKind,
  HealthStatus,
  Overview,
  SelectableItem,
} from '../types';
import { genericPreviewArt, imagePreview } from './art';
import { categoryBadge, kindBadge } from './badges';

interface DetailsOptions {
  item: SelectableItem | null;
  overview: Overview | null;
  groups: GroupItem[];
  variant: 'overview' | 'files';
}

function aiAskMarkup(item: SelectableItem): string {
  const ai = state.ai;
  const provider = activeAiProvider(ai);
  const needsKey = provider ? provider.auth !== 'none' : true;
  const ready = Boolean(
    ai?.enabled && provider && (!needsKey || provider.hasKey) && provider.model,
  );
  const reason = !ai
    ? t('Loading AI settings…')
    : !ai.enabled
      ? t('The AI assistant is off.')
      : !provider
        ? t('No AI provider configured.')
        : needsKey && !provider.hasKey
          ? t('Add the API key for {provider} in Settings.', { provider: provider.name })
          : !provider.model
            ? t('Select a model for {provider} in Settings.', { provider: provider.name })
            : t('Uses {provider}. Only file metadata is sent; contents are never read.', { provider: provider.name });
  return `<div class="ai-ask">
    <div class="ai-ask-head">
      <span class="ai-ask-icon">${icon('sparkles', { size: 14 })}</span>
      <span>${escapeHtml(t('Ask AI'))}</span>
      <span class="ai-ask-ready${ready ? ' is-ready' : ''}">${escapeHtml(t(ready ? 'Ready' : 'Setup needed'))}</span>
    </div>
    <p class="ai-ask-note">${escapeHtml(reason)}</p>
    ${
      ready
        ? `<div class="ai-ask-actions">
            <button type="button" class="btn btn-sm btn-secondary" data-action="ai-explain" data-id="${item.id}">${icon('info', { size: 13 })}<span>${escapeHtml(t('Explain'))}</span></button>
            <button type="button" class="btn btn-sm btn-secondary" data-action="ai-delete-advice" data-id="${item.id}">${icon('shield-check', { size: 13 })}<span>${escapeHtml(t('Can I delete it?'))}</span></button>
          </div>
          <div class="ai-ask-form">
            <input class="text-input" name="ai-question" type="text" placeholder="${escapeHtml(t('Ask about this item…'))}" aria-label="${escapeHtml(t('Ask the AI about {name}', { name: item.name }))}" />
            <button type="button" class="btn btn-sm btn-primary" data-action="ai-custom" data-id="${item.id}">${escapeHtml(t('Ask'))}</button>
          </div>`
        : `<button type="button" class="btn btn-sm btn-secondary full" data-action="open-settings">${icon('settings', { size: 13 })}<span>${escapeHtml(t('Configure AI'))}</span></button>`
    }
  </div>`;
}

function selectedItemMarkup(item: SelectableItem): string {
  const isSelected = selection.has(item.id);
  const isImage = isPreviewableImage(item.category, item.name);
  const preview = isImage ? imagePreview(item.name, item.category) : genericPreviewArt(item.category, item.name);
  const groupKind = (item.group as GroupKind | null) ?? null;
  const group = groupKind ? groupMeta(groupKind) : null;
  const groupClass = item.isGroup && group ? kindBadge(groupKind as GroupKind) : '';
  const path = item.path;
  const ext = item.kind === 'dir' ? t('Folder') : t('File');

  return `<div class="details-selected">
    <div class="details-eyebrow">
      <span>${escapeHtml(t('Selected item'))}</span>
      <span class="details-count">${escapeHtml(ext)}</span>
    </div>
    ${preview}
    <div class="details-title-row">
      <h3 class="details-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</h3>
    </div>
    <div class="details-subline">
      ${categoryBadge(item.category)}
      ${groupClass}
    </div>
    <div class="details-path-row">
      <span class="details-path" title="${escapeHtml(path)}">${escapeHtml(parentPath(path))}</span>
      <button type="button" class="mini-icon-btn" data-action="copy-path" data-id="${item.id}" aria-label="${escapeHtml(t('Copy full path'))}" title="${escapeHtml(t('Copy full path'))}">
        ${icon('copy', { size: 13 })}
      </button>
    </div>
    <div class="meta-grid">
      <div class="meta-cell">
        <span class="meta-label">${escapeHtml(t('Size'))}</span>
        <span class="meta-value strong">${formatBytes(item.size)}</span>
      </div>
      <div class="meta-cell">
        <span class="meta-label">${escapeHtml(t('Modified'))}</span>
        <span class="meta-value">${escapeHtml(relativeTime(item.modified ?? null))}</span>
      </div>
      <div class="meta-cell">
        <span class="meta-label">${escapeHtml(t('Category'))}</span>
        <span class="meta-value" style="color:${categoryColor(item.category)}">${escapeHtml(categoryLabel(item.category))}</span>
      </div>
      <div class="meta-cell">
        <span class="meta-label">${escapeHtml(t('Location'))}</span>
        <span class="meta-value" title="${escapeHtml(path)}">${escapeHtml(path.split('\\').slice(2, 4).join('\\') || path)}</span>
      </div>
    </div>
    <div class="details-actions">
      <button type="button" class="btn btn-sm btn-secondary grow" data-action="open-item" data-id="${item.id}">
        ${icon('external-link', { size: 14 })}<span>${escapeHtml(t('Open'))}</span>
      </button>
      <button type="button" class="btn btn-sm btn-secondary grow ${isSelected ? 'is-pressed' : ''}" data-action="select-item" data-id="${item.id}" aria-pressed="${isSelected}">
        ${isSelected ? icon('check', { size: 14 }) : icon('plus', { size: 14 })}<span>${escapeHtml(t(isSelected ? 'Selected' : 'Select'))}</span>
      </button>
      <button type="button" class="icon-btn bordered" data-action="reveal-item" data-id="${item.id}" aria-label="${escapeHtml(t('Reveal {name} in Explorer', { name: item.name }))}" title="${escapeHtml(t('Reveal in Explorer'))}">
        ${icon('folder-open', { size: 14 })}
      </button>
      <button type="button" class="icon-btn bordered danger" data-action="delete-selection" aria-label="${escapeHtml(t('Move selected items to Recycle Bin'))}" title="${escapeHtml(t('Move to Recycle Bin'))}">
        ${icon('trash', { size: 14 })}
      </button>
    </div>
    ${aiAskMarkup(item)}
    ${item.kind === 'dir' ? `<button type="button" class="details-map-link" data-action="open-map-node" data-id="${item.id}">${icon('map', { size: 13 })}<span>${escapeHtml(t('Open in map'))}</span></button>` : ''}
  </div>`;
}

function groupMarkup(group: GroupItem, maxSize: number): string {
  const meta = groupMeta(group.kind);
  const share = maxSize > 0 ? Math.min(1, group.size / maxSize) : 0;
  return `<section class="top-group">
    <div class="details-eyebrow">
      <span>${escapeHtml(t('Top smart group'))}</span>
      ${kindBadge(group.kind, meta.label)}
    </div>
    <div class="top-group-name">${escapeHtml(group.name)}</div>
    <div class="top-group-path" title="${escapeHtml(group.path)}">${escapeHtml(group.path)}</div>
    <div class="top-group-size">${formatBytes(group.size)}</div>
    <div class="top-group-meta">${formatCount(group.files)} ${escapeHtml(plural(group.files, t('file'), t('files')))} · ${escapeHtml(t('{pct} of groups', { pct: formatPercent(share, 0) }))}</div>
    <div class="share-track"><span style="width:${(share * 100).toFixed(1)}%;background:${meta.color}"></span></div>
    <button type="button" class="btn btn-sm btn-secondary full" data-action="open-group-map" data-id="${group.id}">
      ${icon('map', { size: 14 })}<span>${escapeHtml(t('Open map'))}</span>${icon('arrow-right', { size: 13, class: 'push-right' })}
    </button>
  </section>`;
}

const HEALTH_SEVERITY: Record<HealthStatus, number> = {
  unknown: 0,
  good: 1,
  caution: 2,
  bad: 3,
};

function healthStatusOf(report: DiskHealthReport | null): HealthStatus {
  let worst: HealthStatus = 'unknown';
  for (const disk of report?.disks ?? []) {
    if (disk.status === 'unknown') continue;
    if (worst === 'unknown' || HEALTH_SEVERITY[disk.status] > HEALTH_SEVERITY[worst]) {
      worst = disk.status;
    }
  }
  return worst;
}

function healthLabel(status: HealthStatus): string {
  if (status === 'good') return t('Good');
  if (status === 'caution') return t('Caution');
  if (status === 'bad') return t('Critical');
  return t('Unknown');
}

function diskHealthMarkup(): string {
  const report = state.diskHealth;
  const status = healthStatusOf(report);
  const disks = report?.disks ?? [];
  const disk = disks.length
    ? disks.reduce((worst, current) =>
        HEALTH_SEVERITY[current.status] > HEALTH_SEVERITY[worst.status] ? current : worst,
      )
    : undefined;
  const loading = state.diskHealthLoading && !state.diskHealthLoaded;

  if (loading) {
    return `<section class="disk-health is-loading" aria-busy="true">
      <div class="details-eyebrow"><span>${escapeHtml(t('Disk health'))}</span></div>
      <span class="skeleton skeleton-line"></span>
      <span class="skeleton skeleton-line short"></span>
    </section>`;
  }

  if (!disk) {
    const note = report?.note ?? state.diskHealthError ?? t('SMART data is not available for this device.');
    return `<section class="disk-health status-unknown">
      <div class="disk-health-head">
        <div class="details-eyebrow"><span>${escapeHtml(t('Disk health'))}</span></div>
        <span class="health-pill health-unknown"><span class="health-dot"></span>${escapeHtml(t('Unknown'))}</span>
      </div>
      <p class="disk-health-note">${escapeHtml(t(note))}</p>
      <button type="button" class="text-link" data-action="reload-health">${icon('rotate-cw', { size: 12 })}<span>${escapeHtml(t('Retry'))}</span></button>
    </section>`;
  }

  const temp = disk.temperatureC;
  const life = disk.lifePercent;
  const statusClass = status === 'good' ? 'health-good' : status === 'caution' ? 'health-caution' : status === 'bad' ? 'health-bad' : 'health-unknown';
  const metrics: string[] = [];
  if (temp !== null) {
    metrics.push(`<span class="health-metric"><span>${escapeHtml(t('Temperature'))}</span><strong>${escapeHtml(`${temp} °C`)}</strong></span>`);
  }
  if (disk.powerOnHours !== null) {
    metrics.push(`<span class="health-metric"><span>${escapeHtml(t('Power-on hours'))}</span><strong>${formatCount(disk.powerOnHours)} h</strong></span>`);
  }
  if (disk.powerCycles !== null) {
    metrics.push(`<span class="health-metric"><span>${escapeHtml(t('Power cycles'))}</span><strong>${formatCount(disk.powerCycles)}</strong></span>`);
  }
  if (disk.mediaErrors !== null) {
    metrics.push(`<span class="health-metric"><span>${escapeHtml(t('Media errors'))}</span><strong>${formatCount(disk.mediaErrors)}</strong></span>`);
  }
  if (disk.dataWrittenBytes !== null) {
    metrics.push(`<span class="health-metric"><span>${escapeHtml(t('Written'))}</span><strong>${formatBytes(disk.dataWrittenBytes)}</strong></span>`);
  }
  const note = disk.note ?? report?.note ?? null;

  return `<section class="disk-health status-${status}">
    <div class="disk-health-head">
      <div class="details-eyebrow"><span>${escapeHtml(t('Disk health'))}</span></div>
      <span class="health-pill ${statusClass}"><span class="health-dot"></span>${escapeHtml(healthLabel(status))}</span>
    </div>
    <div class="disk-health-model" title="${escapeHtml(disk.model)}">${escapeHtml(disk.model || t('Unknown drive'))}</div>
    <div class="disk-health-sub">
      <span class="bus-pill">${escapeHtml(t(disk.bus || 'Unknown'))}</span>
      ${disk.firmware ? `<span>${escapeHtml(disk.firmware)}</span>` : ''}
    </div>
    ${
      life !== null
        ? `<div class="health-life">
            <div class="health-life-label"><span>${escapeHtml(t('Life remaining'))}</span><strong>${life}%</strong></div>
            <div class="health-life-track" role="img" aria-label="${escapeHtml(t('{pct} life remaining', { pct: `${life}%` }))}">
              <span style="width:${Math.max(0, Math.min(100, life))}%"></span>
            </div>
          </div>`
        : ''
    }
    <div class="health-metrics">${metrics.join('')}</div>
    ${note ? `<p class="disk-health-note">${icon('info', { size: 12 })}<span>${escapeHtml(t(note))}</span></p>` : ''}
    <button type="button" class="text-link disk-health-link" data-action="open-health">
      <span>${escapeHtml(t('View SMART details'))}</span>${icon('arrow-right', { size: 12 })}
    </button>
  </section>`;
}

function healthMarkup(overview: Overview): string {
  const total = overview.diskTotalBytes ?? 0;
  const used = Math.max(0, total - (overview.freeBytes ?? 0));
  const usedShare = total > 0 ? used / total : 0;
  const scanned = overview.summary.totalBytes;
  const scanShare = used > 0 ? scanned / used : 0;
  return `<section class="health">
    <div class="health-head">
      <div class="details-eyebrow"><span>${escapeHtml(t('Storage usage'))}</span></div>
    </div>
    <div class="health-bar" role="img" aria-label="${escapeHtml(t('{pct} of the disk is used', { pct: formatPercent(usedShare) }))}">
      <span class="health-bar-used" style="width:${(usedShare * 100).toFixed(1)}%"></span>
    </div>
    <div class="health-numbers">
      <span>${escapeHtml(t('{size} used', { size: formatBytes(used) }))}</span>
      <span>${escapeHtml(t('{size} free', { size: formatBytes(overview.freeBytes ?? 0) }))}</span>
    </div>
    <div class="health-rows">
      <div class="health-row">
        <span>${escapeHtml(t('Scanned coverage'))}</span>
        <strong>${escapeHtml(t('{pct} of used', { pct: formatPercent(scanShare, 1) }))}</strong>
      </div>
      <div class="health-row">
        <span>${escapeHtml(t('Scan time'))}</span>
        <strong>${formatDuration(overview.summary.elapsedMs)}</strong>
      </div>
      <div class="health-row">
        <span>${escapeHtml(t('Access errors'))}</span>
        <strong>${formatCount(overview.summary.errors)}</strong>
      </div>
    </div>
    <p class="health-note">${icon('shield-check', { size: 13 })}<span>${escapeHtml(t('Deletions go to the Recycle Bin. The scan root is protected.'))}</span></p>
  </section>`;
}

function overviewDefault(overview: Overview | null, groups: GroupItem[]): string {
  if (!overview) {
    return `<div class="details-empty"><div class="details-empty-icon">${icon('file', { size: 20 })}</div><h3>${escapeHtml(t('Nothing to preview'))}</h3><p>${escapeHtml(t('Run a scan to populate this panel.'))}</p></div>`;
  }
  const maxSize = groups.reduce((max, group) => Math.max(max, group.size), 0);
  const topGroup = groups[0] ?? overview.groups[0] ?? null;
  return `<div class="details-eyebrow"><span>${escapeHtml(t('Details'))}</span></div>
    ${diskHealthMarkup()}
    ${topGroup ? groupMarkup(topGroup, maxSize) : ''}
    ${healthMarkup(overview)}`;
}

function filesDefault(): string {
  return `<div class="details-eyebrow"><span>${escapeHtml(t('Preview'))}</span></div>
    <div class="details-empty">
      <div class="details-empty-art">${icon('search', { size: 18 })}</div>
      <h3>${escapeHtml(t('No file selected'))}</h3>
      <p>${escapeHtml(t('Choose a row to inspect its size, location and actions. You can select several files and remove them together.'))}</p>
    </div>
    <div class="shortcut-card">
      <div class="shortcut-row"><span>${escapeHtml(t('Select a row'))}</span><kbd>${escapeHtml(t('Click'))}</kbd></div>
      <div class="shortcut-row"><span>${escapeHtml(t('Add to selection'))}</span><kbd>Ctrl / ⌘</kbd></div>
      <div class="shortcut-row"><span>${escapeHtml(t('Select a range'))}</span><kbd>Shift</kbd></div>
      <div class="shortcut-row"><span>${escapeHtml(t('Move to Recycle Bin'))}</span><kbd>Del</kbd></div>
    </div>
    <p class="details-footnote">${icon('shield-check', { size: 13 })}<span>${escapeHtml(t('Recycle Bin only. The scan root can never be selected.'))}</span></p>`;
}

export function renderDetailsPanel(options: DetailsOptions): string {
  const { item, overview, groups, variant } = options;
  const inner = item
    ? selectedItemMarkup(item)
    : variant === 'overview'
      ? overviewDefault(overview, groups)
      : filesDefault();
  return `<aside class="details-card" aria-label="${escapeHtml(t('Item details'))}">${inner}</aside>`;
}

export function detailsItemFromId(id: number, candidates: SelectableItem[]): SelectableItem | null {
  return candidates.find((candidate) => candidate.id === id) ?? null;
}
