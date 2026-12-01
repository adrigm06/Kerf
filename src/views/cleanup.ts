import { categoryColor, categoryLabel } from '../catalog';
import {
  escapeHtml,
  formatBytes,
  formatCount,
  formatPercent,
  parentPath,
  relativeTime,
} from '../format';
import { categoryIcon, icon } from '../icons';
import { t } from '../i18n';
import { state } from '../state';
import { selection } from '../store';
import type { CleanupSuggestion, Risk } from '../types';

const RISKS: { key: Risk | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'low', label: 'Low risk' },
  { key: 'medium', label: 'Medium risk' },
  { key: 'high', label: 'High risk' },
];

const RISK_LABEL: Record<Risk, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

function riskBadge(risk: Risk): string {
  return `<span class="risk-badge risk-${risk}"><span class="risk-dot"></span>${escapeHtml(t(RISK_LABEL[risk]))}</span>`;
}

function filtered(): CleanupSuggestion[] {
  return state.cleanupRisk === 'all'
    ? state.cleanup
    : state.cleanup.filter((item) => item.risk === state.cleanupRisk);
}

function summaryCards(): string {
  const total = state.cleanup.reduce((sum, item) => sum + item.size, 0);
  const low = state.cleanup
    .filter((item) => item.risk === 'low')
    .reduce((sum, item) => sum + item.size, 0);
  const admin = state.cleanup.filter((item) => item.requiresAdmin).length;
  return `<div class="cleanup-stats">
    <div class="stat-card">
      <span class="stat-label">${escapeHtml(t('Potential'))}</span>
      <span class="stat-value">${formatBytes(total)}</span>
      <span class="stat-sub">${state.cleanup.length} ${escapeHtml(t(state.cleanup.length === 1 ? 'suggestion' : 'suggestions'))}</span>
    </div>
    <div class="stat-card">
      <span class="stat-label">${escapeHtml(t('Low risk'))}</span>
      <span class="stat-value">${formatBytes(low)}</span>
      <span class="stat-sub">${escapeHtml(t('{pct} of suggestions', { pct: formatPercent(total > 0 ? low / total : 0, 0) }))}</span>
    </div>
    <div class="stat-card">
      <span class="stat-label">${escapeHtml(t('Needs admin'))}</span>
      <span class="stat-value">${formatCount(admin)}</span>
      <span class="stat-sub">${escapeHtml(t('Review before deleting'))}</span>
    </div>
  </div>`;
}

function row(item: CleanupSuggestion): string {
  const selectable = {
    id: item.id,
    name: item.name,
    path: item.path,
    size: item.size,
    category: item.category,
    kind: item.kind,
    modified: item.modified,
  };
  const covering = selection.covering(selectable);
  const selected = selection.has(item.id) || !!covering;
  const covered = !!covering && !selection.has(item.id);
  const label = covered
    ? t('Included in {name}', { name: t(covering.name) })
    : t('Select {name}', { name: t(item.name) });
  return `<div class="cleanup-row${selected ? ' is-selected' : ''}${covered ? ' is-covered' : ''}" data-cleanup-row="${item.id}" data-action="toggle-select" data-id="${item.id}">
    <button type="button" class="check${selected ? ' is-checked' : ''}" role="checkbox" aria-checked="${selected}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}" data-action="toggle-select" data-id="${item.id}">${icon('check', { size: 11 })}</button>
    <span class="cleanup-icon" style="--cat:${categoryColor(item.category)}">${categoryIcon(item.category, 16)}</span>
    <span class="cleanup-main">
      <span class="cleanup-title">
        <span class="cleanup-name" title="${escapeHtml(item.path)}">${escapeHtml(t(item.name))}</span>
        ${riskBadge(item.risk)}
        ${item.requiresAdmin ? `<span class="admin-badge">${icon('lock', { size: 10 })}<span>Admin</span></span>` : ''}
      </span>
      <span class="cleanup-desc">${escapeHtml(t(item.description))}</span>
      <span class="cleanup-path" title="${escapeHtml(item.path)}">${escapeHtml(parentPath(item.path))}</span>
    </span>
    <span class="cleanup-meta">
      <span class="cleanup-category">${escapeHtml(categoryLabel(item.category))}</span>
      <span class="cleanup-modified">${item.modified ? escapeHtml(relativeTime(item.modified)) : escapeHtml(t('unknown'))}</span>
    </span>
    <span class="cleanup-size">${formatBytes(item.size)}</span>
    <span class="cleanup-actions">
      <button type="button" class="row-action" data-action="open-map-node" data-id="${item.id}" aria-label="${escapeHtml(t('Open {name} in map', { name: t(item.name) }))}" title="${escapeHtml(t('Open in map'))}">${icon('map', { size: 14 })}</button>
      <button type="button" class="row-action" data-action="reveal-item" data-id="${item.id}" aria-label="${escapeHtml(t('Reveal {name}', { name: t(item.name) }))}" title="${escapeHtml(t('Reveal in Explorer'))}">${icon('external-link', { size: 14 })}</button>
    </span>
  </div>`;
}

function duplicatesCard(): string {
  return `<section class="dup-cta">
    <span class="dup-cta-icon">${icon('copy', { size: 18 })}</span>
    <div class="dup-cta-copy">
      <h2>${escapeHtml(t('Duplicate files'))}</h2>
      <p>${escapeHtml(t('Find identical copies of the same file. Kerf reads only files that share a size, so most of the disk is untouched.'))}</p>
    </div>
    <button type="button" class="btn btn-secondary" data-action="open-duplicates">
      ${icon('search', { size: 14 })}<span>${escapeHtml(t('Find duplicates'))}</span>
    </button>
  </section>`;
}

export function renderCleanup(): string {
  const items = filtered();
  const lowRisk = state.cleanup.filter((item) => item.risk === 'low');
  return `<section class="view view-cleanup" aria-label="${escapeHtml(t('Cleanup'))}">
    <div class="cleanup-head">
      <div>
        <div class="eyebrow">${escapeHtml(t('Cleanup'))}</div>
        <h1 class="page-title">${escapeHtml(t('Space you can probably get back'))}</h1>
        <p class="page-subtitle">${escapeHtml(t('Conservative suggestions from your snapshot. Nothing is selected automatically; review each item and use the same confirmation as any other deletion.'))}</p>
      </div>
      <button type="button" class="btn btn-secondary" data-action="select-low-risk" ${lowRisk.length === 0 ? 'disabled' : ''}>
        ${icon('shield-check', { size: 14 })}<span>${escapeHtml(t('Select all low risk'))}</span>
      </button>
    </div>

    ${duplicatesCard()}

    ${state.cleanup.length > 0 ? summaryCards() : ''}

    <div class="cleanup-toolbar">
      <div class="chips" role="group" aria-label="${escapeHtml(t('Filter cleanup suggestions by risk'))}">
        ${RISKS.map((risk) => {
          const count = risk.key === 'all' ? state.cleanup.length : state.cleanup.filter((item) => item.risk === risk.key).length;
          return `<button type="button" class="chip${state.cleanupRisk === risk.key ? ' is-active' : ''}" data-action="cleanup-filter" data-filter="${risk.key}" aria-pressed="${state.cleanupRisk === risk.key}">
            ${escapeHtml(t(risk.label))}<span class="chip-count">${count}</span>
          </button>`;
        }).join('')}
      </div>
      <span class="cleanup-count">${escapeHtml(t('{n} of {m} suggestions', { n: items.length, m: state.cleanup.length }))}</span>
    </div>

    ${
      state.cleanupLoading && state.cleanup.length === 0
        ? `<div class="cleanup-empty"><span class="skeleton skeleton-line"></span><span class="skeleton skeleton-line"></span></div>`
        : items.length === 0
          ? `<div class="cleanup-empty">
              <span class="empty-glyph">${icon('sparkles', { size: 22 })}</span>
              <h2>${escapeHtml(t('No cleanup candidates'))}</h2>
              <p>${escapeHtml(t('No old installers, temporary folders or stale development caches matched the current rules. You can edit the cleanup rules in Settings.'))}</p>
            </div>`
          : `<div class="cleanup-list">${items.map(row).join('')}</div>`
    }

    <p class="cleanup-note">${icon('info', { size: 12 })}<span>${escapeHtml(t('Suggestions are heuristics. Keep anything you still need; the dry-run switch in Settings previews a batch without touching disk.'))}</span></p>
  </section>`;
}
