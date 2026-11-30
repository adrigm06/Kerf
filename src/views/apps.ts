import { categoryColor, categoryLabel } from '../catalog';
import { escapeHtml, formatBytes, formatCount, formatPercent } from '../format';
import { icon } from '../icons';
import { state } from '../state';
import type { AppItem } from '../types';

function filtered(): AppItem[] {
  const query = state.appsQuery.trim().toLowerCase();
  if (!query) return state.apps;
  return state.apps.filter((app) =>
    [app.name, app.publisher, app.version, app.installLocation ?? '']
      .some((value) => value.toLowerCase().includes(query)),
  );
}

function stats(): string {
  const known = state.apps.reduce((sum, app) => sum + (app.size || app.estimatedSize), 0);
  const matched = state.apps.filter((app) => app.size > 0).length;
  return `<div class="app-stats">
    <div class="stat-card">
      <span class="stat-label">Installed apps</span>
      <span class="stat-value">${formatCount(state.apps.length)}</span>
      <span class="stat-sub">${formatCount(matched)} matched to the scan</span>
    </div>
    <div class="stat-card">
      <span class="stat-label">Known footprint</span>
      <span class="stat-value">${formatBytes(known)}</span>
      <span class="stat-sub">${formatPercent(state.apps.length > 0 ? matched / state.apps.length : 0, 0)} of entries measured</span>
    </div>
    <div class="stat-card">
      <span class="stat-label">Publishers</span>
      <span class="stat-value">${formatCount(new Set(state.apps.map((app) => app.publisher).filter(Boolean)).size)}</span>
      <span class="stat-sub">From the uninstall registry</span>
    </div>
  </div>`;
}

function row(app: AppItem): string {
  const size = app.size || app.estimatedSize;
  const estimated = app.size === 0 && app.estimatedSize > 0;
  return `<div class="app-row">
    <span class="app-icon" style="--cat:${categoryColor(app.category)}">${icon('app-window', { size: 17 })}</span>
    <span class="app-main">
      <span class="app-title">
        <span class="app-name" title="${escapeHtml(app.name)}">${escapeHtml(app.name)}</span>
        ${app.version ? `<span class="app-version">v${escapeHtml(app.version)}</span>` : ''}
      </span>
      <span class="app-publisher">${escapeHtml(app.publisher || 'Unknown publisher')}</span>
      <span class="app-path" title="${escapeHtml(app.installLocation ?? '')}">${escapeHtml(app.installLocation ?? 'Install location not published')}</span>
    </span>
    <span class="app-meta">
      <span class="app-category">${escapeHtml(categoryLabel(app.category))}</span>
      <span class="app-date">${app.installDate ? `Installed ${escapeHtml(app.installDate)}` : 'Install date unknown'}</span>
    </span>
    <span class="app-size">
      ${formatBytes(size)}
      ${estimated ? '<span class="estimated">est.</span>' : ''}
    </span>
    <span class="app-actions">
      ${
        app.id !== null
          ? `<button type="button" class="row-action" data-action="open-app-folder" data-id="${app.id}" aria-label="Open ${escapeHtml(app.name)} folder" title="Open folder">${icon('folder-open', { size: 14 })}</button>`
          : ''
      }
      ${
        app.uninstallString
          ? `<button type="button" class="btn btn-sm btn-quiet-danger" data-action="uninstall-app" data-name="${escapeHtml(app.name)}" data-version="${escapeHtml(app.version)}">${icon('trash', { size: 13 })}<span>Uninstall</span></button>`
          : ''
      }
    </span>
  </div>`;
}

function resultsHtml(): string {
  const items = filtered();
  if (state.appsLoading && state.apps.length === 0) {
    return `<div class="apps-empty"><span class="skeleton skeleton-line"></span><span class="skeleton skeleton-line"></span></div>`;
  }
  if (items.length === 0) {
    return `<div class="apps-empty">
      <span class="empty-glyph">${icon('app-window', { size: 22 })}</span>
      <h2>${state.appsQuery ? 'No matching apps' : 'No installed apps found'}</h2>
      <p>${state.appsQuery ? 'Try a different name, publisher or path.' : 'The uninstall registry is empty or unreadable on this machine.'}</p>
    </div>`;
  }
  return `<div class="apps-list">${items.map(row).join('')}</div>`;
}

export function renderAppsResults(): string {
  return resultsHtml();
}

export function appsCountText(): string {
  return `${filtered().length} of ${state.apps.length} apps`;
}

export function renderApps(): string {
  return `<section class="view view-apps" aria-label="Installed apps">
    <div class="apps-head">
      <div>
        <div class="eyebrow">Applications</div>
        <h1 class="page-title">Installed apps</h1>
        <p class="page-subtitle">Read from the Windows uninstall registry and matched to your snapshot. Uninstall only runs the vendor command after confirmation.</p>
      </div>
      <label class="search-field apps-search">
        ${icon('search', { size: 15, class: 'search-icon' })}
        <input id="apps-search" type="search" autocomplete="off" spellcheck="false" placeholder="Search apps or publishers..." value="${escapeHtml(state.appsQuery)}" aria-label="Search installed apps" />
      </label>
    </div>

    ${state.apps.length > 0 ? stats() : ''}

    <div class="apps-toolbar">
      <span class="apps-count" id="apps-count">${appsCountText()}</span>
      <span class="apps-note">${icon('info', { size: 12 })}<span>Registry sizes are estimates; matched sizes come from the scan.</span></span>
    </div>

    <div id="apps-results">${renderAppsResults()}</div>
  </section>`;
}
