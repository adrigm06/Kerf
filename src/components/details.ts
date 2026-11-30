import { categoryColor, groupMeta, isPreviewableImage } from '../catalog';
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
import { activeAiProvider, state } from '../state';
import { selection } from '../store';
import type { GroupItem, GroupKind, Overview, SelectableItem } from '../types';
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
    ? 'Loading AI settings…'
    : !ai.enabled
      ? 'The AI assistant is off.'
      : !provider
        ? 'No AI provider configured.'
        : needsKey && !provider.hasKey
          ? `Add the API key for ${provider.name} in Settings.`
          : !provider.model
            ? `Select a model for ${provider.name} in Settings.`
            : `Uses ${provider.name}. Only file metadata is sent; contents are never read.`;
  return `<div class="ai-ask">
    <div class="ai-ask-head">
      <span class="ai-ask-icon">${icon('sparkles', { size: 14 })}</span>
      <span>Ask AI</span>
      <span class="ai-ask-ready${ready ? ' is-ready' : ''}">${ready ? 'Ready' : 'Setup needed'}</span>
    </div>
    <p class="ai-ask-note">${escapeHtml(reason)}</p>
    ${
      ready
        ? `<div class="ai-ask-actions">
            <button type="button" class="btn btn-sm btn-secondary" data-action="ai-explain" data-id="${item.id}">${icon('info', { size: 13 })}<span>Explain</span></button>
            <button type="button" class="btn btn-sm btn-secondary" data-action="ai-delete-advice" data-id="${item.id}">${icon('shield-check', { size: 13 })}<span>Can I delete it?</span></button>
          </div>
          <div class="ai-ask-form">
            <input class="text-input" name="ai-question" type="text" placeholder="Ask about this item…" aria-label="Ask the AI about ${escapeHtml(item.name)}" />
            <button type="button" class="btn btn-sm btn-primary" data-action="ai-custom" data-id="${item.id}">Ask</button>
          </div>`
        : `<button type="button" class="btn btn-sm btn-secondary full" data-action="open-settings">${icon('settings', { size: 13 })}<span>Configure AI</span></button>`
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
  const ext = item.kind === 'dir' ? 'Folder' : 'File';

  return `<div class="details-selected">
    <div class="details-eyebrow">
      <span>Selected item</span>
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
      <button type="button" class="mini-icon-btn" data-action="copy-path" data-id="${item.id}" aria-label="Copy full path" title="Copy full path">
        ${icon('copy', { size: 13 })}
      </button>
    </div>
    <div class="meta-grid">
      <div class="meta-cell">
        <span class="meta-label">Size</span>
        <span class="meta-value strong">${formatBytes(item.size)}</span>
      </div>
      <div class="meta-cell">
        <span class="meta-label">Modified</span>
        <span class="meta-value">${escapeHtml(relativeTime(item.modified ?? null))}</span>
      </div>
      <div class="meta-cell">
        <span class="meta-label">Category</span>
        <span class="meta-value" style="color:${categoryColor(item.category)}">${escapeHtml(item.category === 'appdata' ? 'App data' : item.category === 'aimodels' ? 'AI models' : item.category.charAt(0).toUpperCase() + item.category.slice(1))}</span>
      </div>
      <div class="meta-cell">
        <span class="meta-label">Location</span>
        <span class="meta-value" title="${escapeHtml(path)}">${escapeHtml(path.split('\\').slice(2, 4).join('\\') || path)}</span>
      </div>
    </div>
    <div class="details-actions">
      <button type="button" class="btn btn-sm btn-secondary grow" data-action="open-item" data-id="${item.id}">
        ${icon('external-link', { size: 14 })}<span>Open</span>
      </button>
      <button type="button" class="btn btn-sm btn-secondary grow ${isSelected ? 'is-pressed' : ''}" data-action="select-item" data-id="${item.id}" aria-pressed="${isSelected}">
        ${isSelected ? icon('check', { size: 14 }) : icon('plus', { size: 14 })}<span>${isSelected ? 'Selected' : 'Select'}</span>
      </button>
      <button type="button" class="icon-btn bordered" data-action="reveal-item" data-id="${item.id}" aria-label="Reveal ${escapeHtml(item.name)} in Explorer" title="Reveal in Explorer">
        ${icon('folder-open', { size: 14 })}
      </button>
      <button type="button" class="icon-btn bordered danger" data-action="delete-selection" aria-label="Move selected items to Recycle Bin" title="Move to Recycle Bin">
        ${icon('trash', { size: 14 })}
      </button>
    </div>
    ${aiAskMarkup(item)}
    ${item.kind === 'dir' ? `<button type="button" class="details-map-link" data-action="open-map-node" data-id="${item.id}">${icon('map', { size: 13 })}<span>Open in map</span></button>` : ''}
  </div>`;
}

function groupMarkup(group: GroupItem, maxSize: number): string {
  const meta = groupMeta(group.kind);
  const share = maxSize > 0 ? Math.min(1, group.size / maxSize) : 0;
  return `<section class="top-group">
    <div class="details-eyebrow">
      <span>Top smart group</span>
      ${kindBadge(group.kind, meta.label)}
    </div>
    <div class="top-group-name">${escapeHtml(group.name)}</div>
    <div class="top-group-path" title="${escapeHtml(group.path)}">${escapeHtml(group.path)}</div>
    <div class="top-group-size">${formatBytes(group.size)}</div>
    <div class="top-group-meta">${formatCount(group.files)} ${plural(group.files, 'file')} · ${formatPercent(share, 0)} of groups</div>
    <div class="share-track"><span style="width:${(share * 100).toFixed(1)}%;background:${meta.color}"></span></div>
    <button type="button" class="btn btn-sm btn-secondary full" data-action="open-group-map" data-id="${group.id}">
      ${icon('map', { size: 14 })}<span>Open map</span>${icon('arrow-right', { size: 13, class: 'push-right' })}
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
      <div class="details-eyebrow"><span>Storage health</span></div>
      <span class="status-pill"><span class="status-dot"></span>Good</span>
    </div>
    <div class="health-bar" role="img" aria-label="${formatPercent(usedShare)} of the disk is in use">
      <span class="health-bar-used" style="width:${(usedShare * 100).toFixed(1)}%"></span>
    </div>
    <div class="health-numbers">
      <span>${formatBytes(used)} used</span>
      <span>${formatBytes(overview.freeBytes ?? 0)} free</span>
    </div>
    <div class="health-rows">
      <div class="health-row">
        <span>Scanned coverage</span>
        <strong>${formatPercent(scanShare, 1)} of used</strong>
      </div>
      <div class="health-row">
        <span>Scan time</span>
        <strong>${formatDuration(overview.summary.elapsedMs)}</strong>
      </div>
      <div class="health-row">
        <span>Access errors</span>
        <strong>${formatCount(overview.summary.errors)}</strong>
      </div>
    </div>
    <p class="health-note">${icon('shield-check', { size: 13 })}<span>Deletions go to the Recycle Bin. The scan root is protected.</span></p>
  </section>`;
}

function overviewDefault(overview: Overview | null, groups: GroupItem[]): string {
  if (!overview) {
    return `<div class="details-empty"><div class="details-empty-icon">${icon('file', { size: 20 })}</div><h3>Nothing to preview</h3><p>Run a scan to populate this panel.</p></div>`;
  }
  const maxSize = groups.reduce((max, group) => Math.max(max, group.size), 0);
  const topGroup = groups[0] ?? overview.groups[0] ?? null;
  return `<div class="details-eyebrow"><span>Details</span></div>
    ${topGroup ? groupMarkup(topGroup, maxSize) : ''}
    ${healthMarkup(overview)}`;
}

function filesDefault(): string {
  return `<div class="details-eyebrow"><span>Preview</span></div>
    <div class="details-empty">
      <div class="details-empty-art">${icon('search', { size: 18 })}</div>
      <h3>No file selected</h3>
      <p>Choose a row to inspect its size, location and actions. You can select several files and remove them together.</p>
    </div>
    <div class="shortcut-card">
      <div class="shortcut-row"><span>Select a row</span><kbd>Click</kbd></div>
      <div class="shortcut-row"><span>Add to selection</span><kbd>Ctrl / ⌘</kbd></div>
      <div class="shortcut-row"><span>Select a range</span><kbd>Shift</kbd></div>
      <div class="shortcut-row"><span>Move to Recycle Bin</span><kbd>Del</kbd></div>
    </div>
    <p class="details-footnote">${icon('shield-check', { size: 13 })}<span>Recycle Bin only. The scan root can never be selected.</span></p>`;
}

export function renderDetailsPanel(options: DetailsOptions): string {
  const { item, overview, groups, variant } = options;
  const inner = item
    ? selectedItemMarkup(item)
    : variant === 'overview'
      ? overviewDefault(overview, groups)
      : filesDefault();
  return `<aside class="details-card" aria-label="Item details">${inner}</aside>`;
}

export function detailsItemFromId(id: number, candidates: SelectableItem[]): SelectableItem | null {
  return candidates.find((candidate) => candidate.id === id) ?? null;
}
