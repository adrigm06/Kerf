import { groupMeta, isGameKind } from '../catalog';
import { escapeHtml, formatBytes, formatCount, formatPercent } from '../format';
import { icon } from '../icons';
import { state } from '../state';
import type { GroupItem, FolderFilter } from '../types';

const FILTER_LABELS: Record<FolderFilter, string> = {
  all: 'All',
  games: 'Games',
  projects: 'Projects',
  custom: 'Custom',
};

function filterGroups(groups: GroupItem[], filter: FolderFilter): GroupItem[] {
  if (filter === 'games') return groups.filter((group) => isGameKind(group.kind));
  if (filter === 'projects') return groups.filter((group) => group.kind === 'project');
  if (filter === 'custom') return groups.filter((group) => group.kind === 'custom');
  return groups;
}

function groupCard(group: GroupItem, maxSize: number): string {
  const meta = groupMeta(group.kind);
  const share = maxSize > 0 ? group.size / maxSize : 0;
  return `<article class="group-card" data-group-card="${group.id}" style="--kind:${meta.color}">
    <div class="group-top">
      <div class="kind-line">
        <span class="kind-dot"></span>
        <span>${escapeHtml(meta.label)}</span>
      </div>
      <span class="group-files">${formatCount(group.files)} ${group.files === 1 ? 'file' : 'files'}</span>
    </div>
    <h2 class="group-name">${escapeHtml(group.name)}</h2>
    <p class="group-path" title="${escapeHtml(group.path)}">${escapeHtml(group.path)}</p>
    <div class="group-size-row">
      <span class="group-size">${formatBytes(group.size)}</span>
      <span class="group-share-label">${formatPercent(share, 0)} of largest</span>
    </div>
    <div class="group-bar" role="img" aria-label="${formatPercent(share, 0)} relative size">
      <span style="width:${Math.max(2, share * 100).toFixed(1)}%"></span>
    </div>
    <div class="group-actions">
      <button type="button" class="btn btn-sm btn-secondary" data-action="open-group-map" data-id="${group.id}">
        ${icon('map', { size: 14 })}<span>Open map</span>
      </button>
      <button type="button" class="btn btn-sm btn-quiet" data-action="select-group" data-id="${group.id}">
        ${icon('plus', { size: 13 })}<span>Select</span>
      </button>
      <button type="button" class="icon-btn bordered group-reveal" data-action="reveal-item" data-id="${group.id}" aria-label="Reveal ${escapeHtml(group.name)} in Explorer" title="Reveal in Explorer">
        ${icon('external-link', { size: 14 })}
      </button>
    </div>
  </article>`;
}

function filterChip(filter: FolderFilter, groups: GroupItem[]): string {
  const count = filterGroups(groups, filter).length;
  const active = state.foldersFilter === filter;
  return `<button type="button" class="chip${active ? ' is-active' : ''}" data-action="folders-filter" data-filter="${filter}" aria-pressed="${active}">
    <span>${FILTER_LABELS[filter]}</span><span class="chip-count">${count}</span>
  </button>`;
}

function summaryCards(groups: GroupItem[]): string {
  const games = groups.filter((group) => isGameKind(group.kind));
  const projects = groups.filter((group) => group.kind === 'project');
  const custom = groups.filter((group) => group.kind === 'custom');
  const gamesBytes = games.reduce((sum, group) => sum + group.size, 0);
  const projectsBytes = projects.reduce((sum, group) => sum + group.size, 0);
  const customBytes = custom.reduce((sum, group) => sum + group.size, 0);
  return `<div class="folder-stats">
    <div class="stat-card">
      <span class="stat-label">Smart groups</span>
      <span class="stat-value">${groups.length}</span>
      <span class="stat-sub">${games.length} ${games.length === 1 ? 'game' : 'games'} · ${projects.length} ${projects.length === 1 ? 'project' : 'projects'}</span>
    </div>
    <div class="stat-card">
      <span class="stat-label">Games</span>
      <span class="stat-value">${formatBytes(gamesBytes)}</span>
      <span class="stat-sub">${games.length} installed ${games.length === 1 ? 'title' : 'titles'}</span>
    </div>
    <div class="stat-card">
      <span class="stat-label">Projects</span>
      <span class="stat-value">${formatBytes(projectsBytes)}</span>
      <span class="stat-sub">${projects.length} detected workspace${projects.length === 1 ? '' : 's'}</span>
    </div>
    <div class="stat-card">
      <span class="stat-label">Custom</span>
      <span class="stat-value">${custom.length}</span>
      <span class="stat-sub">${formatBytes(customBytes)} pinned by you</span>
    </div>
  </div>`;
}

function groupsEmpty(filtered: boolean): string {
  if (filtered) {
    return `<div class="groups-empty">
      <span class="empty-glyph">${icon('folder', { size: 22 })}</span>
      <h2>Nothing in this filter</h2>
      <p>Try another group type or show all detected folders.</p>
      <button type="button" class="btn btn-secondary btn-sm" data-action="folders-filter" data-filter="all">Show all groups</button>
    </div>`;
  }
  return `<div class="groups-empty">
    <span class="empty-glyph">${icon('folder-plus', { size: 22 })}</span>
    <h2>No smart groups yet</h2>
    <p>Mark a project, game library or any folder as a group. It becomes one tile in the map and one card here.</p>
    <button type="button" class="btn btn-secondary btn-sm" data-action="add-custom-group">${icon('folder-plus', { size: 13 })}<span>Mark a folder as a group</span></button>
  </div>`;
}

export function renderFolders(): string {
  const groups = state.groups;
  const filtered = filterGroups(groups, state.foldersFilter);
  const maxSize = groups.reduce((max, group) => Math.max(max, group.size), 0);

  return `<section class="view view-folders" aria-label="Smart groups">
    <div class="page-head folders-head">
      <div>
        <div class="eyebrow">Smart groups</div>
        <h1 class="folders-title">Folders that behave like apps</h1>
        <p class="page-subtitle">Game libraries, development workspaces and folders you pin yourself — each one is a single element in the map.</p>
      </div>
      <button type="button" class="btn btn-secondary" data-action="add-custom-group">
        ${icon('folder-plus', { size: 14 })}<span>Mark a folder as a group</span>
      </button>
    </div>

    ${groups.length > 0 ? summaryCards(groups) : ''}

    <div class="groups-toolbar">
      <div class="chips" role="group" aria-label="Filter smart groups">
        ${(['all', 'games', 'projects', 'custom'] as FolderFilter[]).map((filter) => filterChip(filter, groups)).join('')}
      </div>
      <span class="groups-count">${filtered.length} of ${groups.length} ${groups.length === 1 ? 'group' : 'groups'}</span>
    </div>

    ${filtered.length > 0
      ? `<div class="groups-grid">${filtered.map((group) => groupCard(group, maxSize)).join('')}</div>`
      : groupsEmpty(groups.length > 0)}

    ${groups.length > 0 ? `<p class="groups-footnote">${icon('sparkles', { size: 13 })}<span>Groups are detected from Steam, Epic Games, GOG, EA, Ubisoft, Xbox, Battle.net and project markers such as <code>.git</code> or <code>Cargo.toml</code>.</span></p>` : ''}
  </section>`;
}
