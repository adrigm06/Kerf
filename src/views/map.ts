import * as api from '../api';
import {
  CATEGORY_ORDER,
  categoryColor,
  categoryLabel,
  groupMeta,
  isPreviewableImage,
} from '../catalog';
import {
  escapeHtml,
  formatBytes,
  formatCount,
  formatPercent,
  middleTruncate,
  parentPath,
  pathIsEqual,
  relativeTime,
} from '../format';
import { icon } from '../icons';
import { t } from '../i18n';
import { selection } from '../store';
import { state } from '../state';
import type {
  Category,
  GroupKind,
  MapContainer,
  MapLabel,
  NodeInfo,
  SelectableItem,
  Tile,
  TreemapResult,
} from '../types';
import { categoryBadge, kindBadge } from '../components/badges';
import { genericPreviewArt, imagePreviewArt } from '../components/art';
import { showToast } from '../ui/toast';
import { hideTooltip, moveTooltip, showTooltip } from '../ui/tooltip';

export interface MapViewOptions {
  requestDelete: () => void;
}

interface RailData {
  id: number;
  name: string;
  path: string;
  size: number;
  category: Category;
  kind: 'file' | 'dir';
  group: GroupKind | null;
  isGroup: boolean;
  files: number;
  dirs: number;
  children: number;
  modified: number | null;
}

type HoverMode = 'hover' | 'selection' | 'focus';

const TYPE_LABEL: Record<'file' | 'dir', string> = {
  file: 'File',
  dir: 'Folder',
};

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const value = clean.length === 3 ? clean.split('').map((char) => char + char).join('') : clean;
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ];
}

function mixColor(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return `rgb(${r}, ${g}, ${bl})`;
}

function tileToSelectable(tile: Tile): SelectableItem {
  return {
    id: tile.id,
    name: tile.name,
    path: tile.path,
    size: tile.size,
    category: tile.category,
    kind: tile.kind,
    modified: null,
    group: tile.group ? 'custom' : null,
    isGroup: tile.group,
  };
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let result = text;
  while (result.length > 1) {
    result = result.slice(0, -1);
    if (ctx.measureText(`${result}…`).width <= maxWidth) return `${result}…`;
  }
  return '…';
}

function nodeToRail(node: NodeInfo): RailData {
  return {
    id: node.id,
    name: node.name,
    path: node.path,
    size: node.size,
    category: node.category,
    kind: node.kind,
    group: (node.group as GroupKind | null) ?? null,
    isGroup: node.isGroup,
    files: node.files,
    dirs: node.dirs,
    children: node.children,
    modified: node.modified,
  };
}

function tileToRail(tile: Tile): RailData {
  return {
    id: tile.id,
    name: tile.name,
    path: tile.path,
    size: tile.size,
    category: tile.category,
    kind: tile.kind,
    group: tile.group ? 'custom' : null,
    isGroup: tile.group,
    files: 0,
    dirs: 0,
    children: tile.hasChildren ? 1 : 0,
    modified: null,
  };
}

function railToSelectable(data: RailData): SelectableItem {
  return {
    id: data.id,
    name: data.name,
    path: data.path,
    size: data.size,
    category: data.category,
    kind: data.kind,
    modified: data.modified,
    group: data.group,
    isGroup: data.isGroup,
  };
}

export function renderMapShell(): string {
  return `<section class="view view-map" aria-label="${escapeHtml(t('Map'))}" id="map-view">
    <div class="map-toolbar">
      <button type="button" class="icon-btn bordered map-nav-btn" data-map-action="back" title="${escapeHtml(t('Back'))}" aria-label="${escapeHtml(t('Back'))}" disabled>${icon('arrow-left', { size: 15 })}</button>
      <button type="button" class="icon-btn bordered map-nav-btn" data-map-action="up" title="${escapeHtml(t('Up one level'))}" aria-label="${escapeHtml(t('Up one level'))}" disabled>${icon('arrow-up', { size: 15 })}</button>
      <nav class="breadcrumb" id="map-breadcrumb" aria-label="${escapeHtml(t('Treemap path'))}"></nav>
      <div class="map-spacer"></div>
      <div class="map-toggle" title="${escapeHtml(t('Collapse smart groups into one tile'))}">
        <span>${escapeHtml(t('Collapse groups'))}</span>
        <button type="button" class="switch is-on" role="switch" aria-checked="true" aria-label="${escapeHtml(t('Collapse smart groups'))}" data-map-action="toggle-grouping"><span class="switch-knob"></span></button>
      </div>
      <button type="button" class="icon-btn bordered map-rail-toggle" data-map-action="toggle-rail" aria-label="${escapeHtml(t('Toggle details'))}" aria-expanded="false" title="${escapeHtml(t('Details'))}">${icon('panel-right', { size: 15 })}</button>
      <button type="button" class="icon-btn bordered" data-map-action="export" aria-label="${escapeHtml(t('Export map as SVG'))}" title="${escapeHtml(t('Export SVG'))}">${icon('download', { size: 15 })}</button>
    </div>
    <div class="map-filters" id="map-filters" role="group" aria-label="${escapeHtml(t('Filter map by category'))}"></div>
    <div class="map-body">
      <div class="map-canvas-wrap" id="map-canvas-wrap">
        <canvas id="map-canvas" tabindex="0" aria-label="${escapeHtml(t('Storage treemap'))}" aria-describedby="map-instructions"></canvas>
        <span class="sr-only" id="map-instructions">${escapeHtml(t('Use arrow keys to move between tiles. Press Space to select, Enter to open a folder, Escape to clear the selection.'))}</span>
        <span class="sr-only" id="map-live" aria-live="polite"></span>
        <div class="map-loading" id="map-loading">
          <span class="map-loading-line"></span>
          <span>${escapeHtml(t('Laying out map…'))}</span>
        </div>
        <div class="map-empty" id="map-empty" hidden>
          <span class="map-empty-icon">${icon('map', { size: 22 })}</span>
          <h2>${escapeHtml(t('Nothing to draw here'))}</h2>
          <p>${escapeHtml(t('This folder has no visible children. Go up a level or run another scan.'))}</p>
        </div>
        <div class="map-hidden" id="map-hidden" hidden></div>
      </div>
      <aside class="map-rail" id="map-rail" aria-label="${escapeHtml(t('Map details'))}">
        <div class="rail-placeholder">
          ${icon('crosshair', { size: 18 })}
          <p>${escapeHtml(t('Hover or select a tile to inspect it.'))}</p>
        </div>
      </aside>
    </div>
  </section>`;
}

export class MapView {
  private root: HTMLElement;
  private wrap: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private rail: HTMLElement;
  private breadcrumb: HTMLElement;
  private filters: HTMLElement;
  private loading: HTMLElement;
  private empty: HTMLElement;
  private hiddenLabel: HTMLElement;
  private live: HTMLElement;
  private backButton: HTMLButtonElement;
  private upButton: HTMLButtonElement;
  private groupingButton: HTMLButtonElement;
  private railButton: HTMLButtonElement;
  private options: MapViewOptions;

  private result: TreemapResult | null = null;
  private width = 1;
  private height = 1;
  private dpr = 1;
  private grouping: boolean;
  private categoryFilter: Category | 'all' = 'all';
  private hoveredId: number | null = null;
  private keyboardId: number | null = null;
  private history: number[] = [];
  private rootId: number | null = null;
  private loadSeq = 0;
  private railSeq = 0;
  private breadcrumbSeq = 0;
  private drawRaf = 0;
  private resizeTimer = 0;
  private nodeCache = new Map<number, NodeInfo>();
  private railData: RailData | null = null;
  private railMode: HoverMode = 'focus';
  private railVisible = false;

  private readonly onResize = (): void => this.scheduleResize();
  private readonly onPointerMove = (event: PointerEvent): void => this.handlePointerMove(event);
  private readonly onPointerLeave = (): void => {
    this.hoveredId = null;
    this.keyboardId = null;
    hideTooltip();
    this.scheduleDraw();
    void this.updateRail();
  };
  private readonly onClick = (event: MouseEvent): void => this.handleClick(event);
  private readonly onDoubleClick = (event: MouseEvent): void => this.handleDoubleClick(event);
  private readonly onKeyDown = (event: KeyboardEvent): void => this.handleKeyDown(event);
  private readonly onClickDelegated = (event: MouseEvent): void => this.handleDelegatedClick(event);
  private readonly resizeObserver: ResizeObserver;
  private readonly unsubscribe: () => void;

  constructor(options: MapViewOptions) {
    this.options = options;
    const root = document.getElementById('map-view');
    const wrap = document.getElementById('map-canvas-wrap');
    const canvas = document.getElementById('map-canvas') as HTMLCanvasElement | null;
    const rail = document.getElementById('map-rail');
    const breadcrumb = document.getElementById('map-breadcrumb');
    const filters = document.getElementById('map-filters');
    const loading = document.getElementById('map-loading');
    const empty = document.getElementById('map-empty');
    const hiddenLabel = document.getElementById('map-hidden');
    const live = document.getElementById('map-live');
    const backButton = document.querySelector<HTMLButtonElement>('[data-map-action="back"]');
    const upButton = document.querySelector<HTMLButtonElement>('[data-map-action="up"]');
    const groupingButton = document.querySelector<HTMLButtonElement>('[data-map-action="toggle-grouping"]');
    const railButton = document.querySelector<HTMLButtonElement>('[data-map-action="toggle-rail"]');
    const context = canvas?.getContext('2d');

    if (
      !root ||
      !wrap ||
      !canvas ||
      !rail ||
      !breadcrumb ||
      !filters ||
      !loading ||
      !empty ||
      !hiddenLabel ||
      !live ||
      !backButton ||
      !upButton ||
      !groupingButton ||
      !railButton ||
      !context
    ) {
      throw new Error('Map DOM not ready');
    }

    this.root = root;
    this.wrap = wrap;
    this.canvas = canvas;
    this.ctx = context;
    this.rail = rail;
    this.breadcrumb = breadcrumb;
    this.filters = filters;
    this.loading = loading;
    this.empty = empty;
    this.hiddenLabel = hiddenLabel;
    this.live = live;
    this.backButton = backButton;
    this.upButton = upButton;
    this.groupingButton = groupingButton;
    this.railButton = railButton;
    this.grouping = state.settings.grouping;

    this.resizeObserver = new ResizeObserver(() => this.scheduleResize());
    this.unsubscribe = selection.subscribe(() => {
      this.scheduleDraw();
      void this.updateRail();
    });
  }

  mount(): void {
    this.groupingButton.setAttribute('aria-checked', String(this.grouping));
    this.groupingButton.classList.toggle('is-on', this.grouping);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerleave', this.onPointerLeave);
    this.canvas.addEventListener('click', this.onClick);
    this.canvas.addEventListener('dblclick', this.onDoubleClick);
    this.canvas.addEventListener('keydown', this.onKeyDown);
    this.root.addEventListener('click', this.onClickDelegated);
    this.resizeObserver.observe(this.wrap);
    window.addEventListener('resize', this.onResize);

    this.measure();
    this.syncCanvasSize();
    this.loading.classList.remove('is-hidden');
    window.requestAnimationFrame(() => {
      this.measure();
      this.syncCanvasSize();
      void this.loadFocus(state.mapFocus ?? 0, { replace: true });
    });
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    this.unsubscribe();
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
    this.canvas.removeEventListener('click', this.onClick);
    this.canvas.removeEventListener('dblclick', this.onDoubleClick);
    this.canvas.removeEventListener('keydown', this.onKeyDown);
    this.root.removeEventListener('click', this.onClickDelegated);
    window.removeEventListener('resize', this.onResize);
    if (this.resizeTimer) window.clearTimeout(this.resizeTimer);
    if (this.drawRaf) window.cancelAnimationFrame(this.drawRaf);
    hideTooltip();
  }

  refresh(): void {
    const focus = state.mapFocus ?? this.result?.focus.id ?? 0;
    void this.loadFocus(focus, { force: true, replace: true });
  }

  get focusId(): number | null {
    return this.result?.focus.id ?? null;
  }

  up(): void {
    void this.goUp();
  }

  selectAllVisible(limit = 100): void {
    if (!this.result) return;
    selection.clear();
    for (const tile of this.result.tiles.slice(0, limit)) {
      selection.add(tileToSelectable(tile));
    }
  }

  private measure(): void {
    this.width = Math.max(1, Math.floor(this.wrap.clientWidth));
    this.height = Math.max(1, Math.floor(this.wrap.clientHeight));
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
  }

  private syncCanvasSize(): void {
    const bitmapWidth = Math.max(1, Math.round(this.width * this.dpr));
    const bitmapHeight = Math.max(1, Math.round(this.height * this.dpr));
    if (this.canvas.width !== bitmapWidth || this.canvas.height !== bitmapHeight) {
      this.canvas.width = bitmapWidth;
      this.canvas.height = bitmapHeight;
    }
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.scheduleDraw();
  }

  private scheduleResize(): void {
    if (this.resizeTimer) window.clearTimeout(this.resizeTimer);
    this.resizeTimer = window.setTimeout(() => {
      const previousW = this.width;
      const previousH = this.height;
      this.measure();
      if (this.width === previousW && this.height === previousH) return;
      this.syncCanvasSize();
      if (this.result) void this.loadFocus(this.result.focus.id, { preserve: true });
    }, 120);
  }

  private async loadFocus(
    focusId: number,
    options: { replace?: boolean; preserve?: boolean; force?: boolean; historyMode?: 'push' | 'none' } = {},
  ): Promise<void> {
    const current = this.result?.focus.id ?? null;
    if (focusId === current && !options.force) return;
    this.measure();
    this.syncCanvasSize();
    const seq = ++this.loadSeq;
    if (!options.preserve) this.loading.classList.remove('is-hidden');
    this.empty.hidden = true;
    hideTooltip();
    this.hoveredId = null;
    this.keyboardId = null;

    try {
      const result = await api.getTreemap({
        focus: focusId,
        width: this.width,
        height: this.height,
        grouping: this.grouping,
      });
      if (seq !== this.loadSeq) return;
      if (!result) {
        this.result = null;
        this.empty.hidden = false;
        this.loading.classList.add('is-hidden');
        this.scheduleDraw();
        return;
      }

      this.result = result;
      this.nodeCache.set(result.focus.id, result.focus);
      if (result.focus.parent === null && !result.focus.isGroup) this.rootId = result.focus.id;
      state.mapFocus = result.focus.id;
      this.categoryFilter = 'all';
      if (this.history.length === 0 || options.replace) this.history = [result.focus.id];
      else if (options.historyMode === 'push' && this.history[this.history.length - 1] !== result.focus.id) {
        this.history.push(result.focus.id);
      } else if (this.history[this.history.length - 1] !== result.focus.id) {
        this.history.push(result.focus.id);
      }
      if (this.history.length === 1) this.history = [result.focus.id];

      this.loading.classList.add('is-hidden');
      this.empty.hidden = result.tiles.length > 0;
      this.renderToolbarState();
      void this.renderBreadcrumb(result.focus);
      this.renderCategoryFilters();
      this.renderHidden(result);
      this.railMode = 'focus';
      this.railData = nodeToRail(result.focus);
      this.renderRail();
      this.scheduleDraw();
    } catch (error) {
      if (seq !== this.loadSeq) return;
      this.loading.classList.add('is-hidden');
      this.empty.hidden = false;
      showToast({ kind: 'error', title: t('Could not load this folder'), message: api.errorMessage(error) });
    }
  }

  private async goTo(focusId: number, options: { history: 'push' | 'none'; force?: boolean } = { history: 'push' }): Promise<void> {
    if (!this.result) return;
    if (focusId === this.result.focus.id) return;
    await this.loadFocus(focusId, {
      force: options.force,
      historyMode: options.history === 'push' ? 'push' : 'none',
    });
  }

  private renderToolbarState(): void {
    if (!this.result) return;
    const focus = this.result.focus;
    const isGroup = focus.isGroup;
    const focusIsRoot =
      (this.rootId !== null && focus.id === this.rootId) ||
      (focus.parent === null && !isGroup && state.overview !== null && pathIsEqual(focus.path, state.overview.summary.root));
    if (focus.parent === null && !isGroup) this.rootId = focus.id;

    this.backButton.disabled = this.history.length <= 1;
    this.upButton.disabled = focusIsRoot;
    this.groupingButton.classList.toggle('is-on', this.grouping);
    this.groupingButton.setAttribute('aria-checked', String(this.grouping));
  }

  private async renderBreadcrumb(focus: NodeInfo): Promise<void> {
    const seq = ++this.breadcrumbSeq;
    const crumbs: { id: number; name: string; current: boolean }[] = [];
    const rootName = state.overview?.summary.rootName ?? t('Scan root');
    const isRoot = focus.parent === null && !focus.isGroup;
    const focusIsRoot =
      (this.rootId !== null && focus.id === this.rootId) ||
      (isRoot && state.overview !== null && pathIsEqual(focus.path, state.overview.summary.root));

    if (focusIsRoot) {
      crumbs.push({ id: focus.id, name: rootName, current: true });
    } else {
      crumbs.push({ id: this.rootId ?? 0, name: rootName, current: false });
      const chain: NodeInfo[] = [focus];
      let cursor: NodeInfo | null = focus;
      let guard = 0;
      while (cursor.parent !== null && guard < 12) {
        if (cursor.parent === null) break;
        const parentId: number = cursor.parent;
        cursor = this.nodeCache.get(parentId) ?? (await api.getNode(parentId));
        if (seq !== this.breadcrumbSeq) return;
        if (!cursor) break;
        this.nodeCache.set(cursor.id, cursor);
        chain.push(cursor);
        guard += 1;
      }
      chain.reverse();
      chain.forEach((node, index) => {
        if (index === 0 && node.parent === null && !node.isGroup) return;
        crumbs.push({
          id: node.id,
          name: node.name,
          current: index === chain.length - 1,
        });
      });
      const last = crumbs[crumbs.length - 1];
      if (last) last.current = true;
    }

    const visible = crumbs.length > 5 ? [crumbs[0], { id: -1, name: '…', current: false }, ...crumbs.slice(-3)] : crumbs;
    this.breadcrumb.innerHTML = visible
      .map((crumb, index) => {
        if (crumb.current) {
          return `<span class="crumb is-current" aria-current="page" title="${escapeHtml(crumb.name)}">${escapeHtml(crumb.name)}</span>`;
        }
        if (crumb.id === -1) return `<span class="crumb-sep">${icon('chevron-right', { size: 11 })}</span>`;
        return `<span class="crumb-wrap"><button type="button" class="crumb" data-map-focus="${crumb.id}" title="${escapeHtml(crumb.name)}">${escapeHtml(crumb.name)}</button>${index < visible.length - 1 ? `<span class="crumb-sep">${icon('chevron-right', { size: 11 })}</span>` : ''}</span>`;
      })
      .join('');
  }

  private renderCategoryFilters(): void {
    if (!this.result) {
      this.filters.innerHTML = '';
      return;
    }
    const present = new Set<Category>(this.result.tiles.map((tile) => tile.category));
    if (this.result.focus.category) present.add(this.result.focus.category);
    const ordered = CATEGORY_ORDER.filter((category) => present.has(category));
    const allButton = `<button type="button" class="map-filter${this.categoryFilter === 'all' ? ' is-active' : ''}" data-map-category="all" aria-pressed="${this.categoryFilter === 'all'}">
      <span class="map-filter-all"></span><span>${escapeHtml(t('All'))}</span>
    </button>`;
    const categoryButtons = ordered
      .map(
        (category) => `<button type="button" class="map-filter${this.categoryFilter === category ? ' is-active' : ''}" data-map-category="${category}" aria-pressed="${this.categoryFilter === category}" style="--cat:${categoryColor(category)}">
          <span class="map-filter-dot"></span><span>${escapeHtml(categoryLabel(category))}</span>
        </button>`,
      )
      .join('');
    this.filters.innerHTML = allButton + categoryButtons;
  }

  private renderHidden(result: TreemapResult): void {
    if (result.hiddenBytes > 0 || result.hiddenNodes > 0) {
      this.hiddenLabel.hidden = false;
      this.hiddenLabel.innerHTML = `${icon('eye', { size: 12 })}<span>${escapeHtml(t(result.hiddenNodes === 1 ? 'hidden: {size} in {n} item' : 'hidden: {size} in {n} items', { size: formatBytes(result.hiddenBytes), n: formatCount(result.hiddenNodes) }))}</span>`;
    } else {
      this.hiddenLabel.hidden = true;
    }
  }

  private handleDelegatedClick(event: MouseEvent): void {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const railAction = target.closest<HTMLElement>('[data-map-rail-action]');
    if (railAction) {
      event.stopPropagation();
      this.handleRailAction(railAction.dataset.mapRailAction ?? '', this.railData);
      return;
    }
    const mapAction = target.closest<HTMLElement>('[data-map-action]');
    if (mapAction) {
      const action = mapAction.dataset.mapAction;
      if (action === 'back') void this.goBack();
      else if (action === 'up') void this.goUp();
      else if (action === 'toggle-grouping') void this.toggleGrouping();
      else if (action === 'export') void this.exportSvg();
      else if (action === 'toggle-rail') this.toggleRail();
      return;
    }
    const category = target.closest<HTMLElement>('[data-map-category]');
    if (category) {
      const value = category.dataset.mapCategory ?? 'all';
      this.categoryFilter = value === 'all' ? 'all' : (value as Category);
      this.renderCategoryFilters();
      this.scheduleDraw();
      return;
    }
    const crumb = target.closest<HTMLElement>('[data-map-focus]');
    if (crumb) {
      const id = Number(crumb.dataset.mapFocus);
      if (Number.isFinite(id)) void this.goTo(id, { history: 'push' });
    }
  }

  private async goBack(): Promise<void> {
    if (this.history.length <= 1) return;
    const current = this.history.pop();
    const previous = this.history[this.history.length - 1];
    if (previous === undefined) {
      if (current !== undefined) this.history.push(current);
      return;
    }
    await this.loadFocus(previous, { force: true });
  }

  private async goUp(): Promise<void> {
    if (!this.result) return;
    const focus = this.result.focus;
    const isGroup = focus.isGroup;
    const focusIsRoot =
      (this.rootId !== null && focus.id === this.rootId) ||
      (focus.parent === null && !isGroup && state.overview !== null && pathIsEqual(focus.path, state.overview.summary.root));
    if (focusIsRoot) return;
    const target = focus.parent ?? this.rootId ?? 0;
    const index = this.history.indexOf(target);
    if (index >= 0) this.history = this.history.slice(0, index + 1);
    else this.history.push(target);
    await this.loadFocus(target, { force: true });
  }

  private async toggleGrouping(): Promise<void> {
    this.grouping = !this.grouping;
    this.groupingButton.classList.toggle('is-on', this.grouping);
    this.groupingButton.setAttribute('aria-checked', String(this.grouping));
    if (this.result) await this.loadFocus(this.result.focus.id, { force: true, preserve: true, replace: true });
  }

  private toggleRail(): void {
    this.railVisible = !this.railVisible;
    this.rail.classList.toggle('is-open', this.railVisible);
    this.railButton.setAttribute('aria-expanded', String(this.railVisible));
  }

  private async exportSvg(): Promise<void> {
    if (!this.result) return;
    try {
      const svg = await api.exportSvg({
        focus: this.result.focus.id,
        width: this.width,
        height: this.height,
        grouping: this.grouping,
      });
      if (!svg) {
        showToast({ kind: 'error', title: t('Export failed'), message: t('The map could not be exported right now.') });
        return;
      }
      const blob = new Blob([svg], { type: 'image/svg+xml' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `disk-manager-${this.result.focus.name.replace(/[^\w-]+/g, '-') || 'map'}.svg`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      showToast({ kind: 'success', title: t('Map exported'), message: t('The current map was saved as a standalone SVG.') });
    } catch (error) {
      showToast({ kind: 'error', title: t('Export failed'), message: api.errorMessage(error) });
    }
  }

  private getTileAt(clientX: number, clientY: number): Tile | null {
    if (!this.result) return null;
    const rect = this.canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / Math.max(1, rect.width)) * this.width;
    const y = ((clientY - rect.top) / Math.max(1, rect.height)) * this.height;
    for (let index = this.result.tiles.length - 1; index >= 0; index -= 1) {
      const tile = this.result.tiles[index];
      if (!tile) continue;
      const [tx, ty, tw, th] = tile.rect;
      if (x >= tx && x <= tx + tw && y >= ty && y <= ty + th) return tile;
    }
    return null;
  }

  private handlePointerMove(event: PointerEvent): void {
    const tile = this.getTileAt(event.clientX, event.clientY);
    const nextId = tile?.id ?? null;
    const changed = nextId !== this.hoveredId;
    if (changed) {
      this.hoveredId = nextId;
      this.keyboardId = tile?.id ?? null;
      this.scheduleDraw();
      void this.updateRail();
    }
    if (tile) {
      if (changed) this.showTileTooltip(tile, event.clientX, event.clientY);
      else moveTooltip(event.clientX, event.clientY);
      this.canvas.style.cursor = 'pointer';
    } else {
      hideTooltip();
      this.canvas.style.cursor = 'default';
    }
  }

  private showTileTooltip(tile: Tile, clientX: number, clientY: number): void {
    const focusSize = this.result?.focus.size ?? 0;
    const share = focusSize > 0 ? tile.size / focusSize : 0;
    showTooltip(
      {
        title: middleTruncate(tile.name, 46),
        subtitle: middleTruncate(tile.path, 68),
        color: categoryColor(tile.category),
        rows: [
          { label: t('Size'), value: formatBytes(tile.size) },
          { label: t('Category'), value: categoryLabel(tile.category) },
          { label: t('Share'), value: formatPercent(share) },
        ],
        hint: t(tile.hasChildren ? 'Click to select · Double-click to open' : 'Click to select'),
      },
      clientX,
      clientY,
    );
  }

  private handleClick(event: MouseEvent): void {
    const tile = this.getTileAt(event.clientX, event.clientY);
    if (!tile) {
      if (!event.ctrlKey && !event.metaKey) selection.clear();
      return;
    }
    this.keyboardId = tile.id;
    const item = tileToSelectable(tile);
    if (event.ctrlKey || event.metaKey) {
      selection.toggle(item);
    } else {
      selection.clear();
      if (!selection.add(item)) {
        // A protected item or an ancestor conflict is intentionally a no-op.
      }
    }
    this.hoveredId = tile.id;
    this.scheduleDraw();
    void this.updateRail();
  }

  private handleDoubleClick(event: MouseEvent): void {
    const tile = this.getTileAt(event.clientX, event.clientY);
    if (!tile || !tile.hasChildren) return;
    void this.goTo(tile.id, { history: 'push' });
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (!this.result || this.result.tiles.length === 0) return;
    const key = event.key;
    if (key === 'ArrowRight' || key === 'ArrowLeft' || key === 'ArrowUp' || key === 'ArrowDown') {
      event.preventDefault();
      this.moveKeyboardFocus(key);
      return;
    }
    if (key === ' ' || key === 'Enter') {
      const tile = this.result.tiles.find((entry) => entry.id === this.keyboardId) ?? this.result.tiles[0];
      if (!tile) return;
      event.preventDefault();
      if (key === 'Enter' && tile.hasChildren) {
        void this.goTo(tile.id, { history: 'push' });
        return;
      }
      const item = tileToSelectable(tile);
      if (event.ctrlKey || event.metaKey) selection.toggle(item);
      else {
        selection.clear();
        selection.add(item);
      }
      this.hoveredId = tile.id;
      this.scheduleDraw();
      void this.updateRail();
      this.announce(tile);
    }
  }

  private moveKeyboardFocus(direction: 'ArrowRight' | 'ArrowLeft' | 'ArrowUp' | 'ArrowDown'): void {
    if (!this.result) return;
    const tiles = this.result.tiles;
    if (tiles.length === 0) return;
    const current = tiles.find((tile) => tile.id === this.keyboardId) ?? tiles[0];
    if (!current) return;
    const [cx, cy, cw, ch] = current.rect;
    const centerX = cx + cw / 2;
    const centerY = cy + ch / 2;
    let best: Tile | null = null;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const tile of tiles) {
      if (tile.id === current.id) continue;
      const [tx, ty, tw, th] = tile.rect;
      const x = tx + tw / 2;
      const y = ty + th / 2;
      const dx = x - centerX;
      const dy = y - centerY;
      let primary = 0;
      let perpendicular = 0;
      if (direction === 'ArrowRight') {
        primary = dx;
        perpendicular = Math.abs(dy);
      } else if (direction === 'ArrowLeft') {
        primary = -dx;
        perpendicular = Math.abs(dy);
      } else if (direction === 'ArrowDown') {
        primary = dy;
        perpendicular = Math.abs(dx);
      } else {
        primary = -dy;
        perpendicular = Math.abs(dx);
      }
      if (primary <= 1) continue;
      const score = primary + perpendicular * 2.4;
      if (score < bestScore) {
        bestScore = score;
        best = tile;
      }
    }
    if (!best) return;
    this.keyboardId = best.id;
    this.hoveredId = best.id;
    this.scheduleDraw();
    void this.updateRail();
    this.announce(best);
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = rect.width / this.width;
    const scaleY = rect.height / this.height;
    const [tx, ty, tw, th] = best.rect;
    this.showTileTooltip(
      best,
      rect.left + (tx + tw / 2) * scaleX,
      rect.top + (ty + th / 2) * scaleY,
    );
  }

  private announce(tile: Tile): void {
    this.live.textContent = `${tile.name}, ${formatBytes(tile.size)}, ${categoryLabel(tile.category)}.`;
  }

  private scheduleDraw(): void {
    if (this.drawRaf) return;
    this.drawRaf = window.requestAnimationFrame(() => {
      this.drawRaf = 0;
      this.draw();
    });
  }

  private draw(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.fillStyle = '#0A0B0E';
    ctx.fillRect(0, 0, this.width, this.height);

    if (!this.result) {
      ctx.restore();
      return;
    }

    const containers = this.result.containers;
    for (const container of containers) {
      this.drawContainerBackground(ctx, container);
    }

    for (const tile of this.result.tiles) {
      this.drawTile(ctx, tile);
    }

    for (const tile of this.result.tiles) {
      this.drawTileName(ctx, tile);
    }

    for (const container of containers) {
      this.drawContainerBorder(ctx, container);
    }

    const placedLabels: { x: number; y: number; w: number; h: number }[] = [];
    for (const label of this.result.labels) {
      this.drawContainerLabel(ctx, label, placedLabels);
    }

    const selectedIds = new Set(selection.list().map((item) => item.id));
    for (const tile of this.result.tiles) {
      if (selectedIds.has(tile.id)) this.drawTileOutline(ctx, tile, true);
      else if (tile.id === this.hoveredId) this.drawTileOutline(ctx, tile, false);
    }

    ctx.restore();
  }

  private drawTile(ctx: CanvasRenderingContext2D, tile: Tile): void {
    const [x, y, w, h] = tile.rect;
    if (w <= 0 || h <= 0) return;
    const dimmed = this.categoryFilter !== 'all' && tile.category !== this.categoryFilter;
    const color = categoryColor(tile.category);
    const shade = 0.18 + (tile.depth % 4) * 0.045;
    const fill = mixColor(color, '#0B0D11', shade);
    ctx.save();
    if (dimmed) ctx.globalAlpha = 0.18;
    roundRectPath(ctx, x, y, w, h, Math.min(2, w / 3, h / 3));
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.stroke();
    ctx.restore();
  }

  private drawTileName(ctx: CanvasRenderingContext2D, tile: Tile): void {
    if (tile.group) return;
    const [x, y, w, h] = tile.rect;
    if (w < 92 || h < 30) return;
    const dimmed = this.categoryFilter !== 'all' && tile.category !== this.categoryFilter;
    ctx.save();
    ctx.font = '500 10.5px "Inter Variable", Inter, sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.globalAlpha = dimmed ? 0.22 : 0.9;
    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 3;
    const label = truncateText(ctx, tile.name, w - 14);
    ctx.fillText(label, x + 7, y + h - 7);
    ctx.restore();
  }

  private drawContainerBackground(ctx: CanvasRenderingContext2D, container: MapContainer): void {
    const [x, y, w, h] = container.rect;
    ctx.save();
    roundRectPath(ctx, x, y, w, h, 2);
    ctx.fillStyle = 'rgba(255,255,255,0.022)';
    ctx.fill();
    ctx.restore();
  }

  private drawContainerBorder(ctx: CanvasRenderingContext2D, container: MapContainer): void {
    const [x, y, w, h] = container.rect;
    ctx.save();
    roundRectPath(ctx, x + 0.5, y + 0.5, Math.max(0, w - 1), Math.max(0, h - 1), 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  private drawContainerLabel(
    ctx: CanvasRenderingContext2D,
    label: MapLabel,
    placed: { x: number; y: number; w: number; h: number }[],
  ): void {
    const [x, y, w] = label.rect;
    if (w < 42) return;
    ctx.save();
    ctx.font = '500 10px "Inter Variable", Inter, sans-serif';
    ctx.textBaseline = 'middle';
    const text = truncateText(ctx, label.name, Math.min(w - 24, 150));
    const textWidth = ctx.measureText(text).width;
    const pillW = Math.min(w - 10, textWidth + 14);
    const pillH = 18;
    const pill = { x: x + 5, y: y + 5, w: pillW, h: pillH };
    const overlaps = placed.some(
      (p) =>
        !(
          pill.x + pill.w + 2 <= p.x ||
          p.x + p.w + 2 <= pill.x ||
          pill.y + pill.h + 2 <= p.y ||
          p.y + p.h + 2 <= pill.y
        ),
    );
    if (overlaps) {
      ctx.restore();
      return;
    }
    roundRectPath(ctx, pill.x, pill.y, pillW, pillH, 5);
    ctx.fillStyle = 'rgba(0,0,0,0.46)';
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.fillText(text, x + 12, y + 14.5);
    placed.push(pill);
    ctx.restore();
  }

  private drawTileOutline(ctx: CanvasRenderingContext2D, tile: Tile, selected: boolean): void {
    const [x, y, w, h] = tile.rect;
    if (w <= 0 || h <= 0) return;
    ctx.save();
    if (!selected) {
      roundRectPath(ctx, x, y, w, h, Math.min(2, w / 3, h / 3));
      ctx.clip();
      ctx.fillStyle = 'rgba(255,255,255,0.13)';
      ctx.fillRect(x, y, w, h);
    }
    roundRectPath(ctx, x + 1, y + 1, Math.max(1, w - 2), Math.max(1, h - 2), Math.min(2.5, w / 3, h / 3));
    ctx.strokeStyle = selected ? 'rgba(255,255,255,0.98)' : 'rgba(255,255,255,0.82)';
    ctx.lineWidth = selected ? 2 : 1.5;
    ctx.stroke();

    if (selected && w >= 28 && h >= 24) {
      const bx = x + w - 11;
      const by = y + 11;
      ctx.beginPath();
      ctx.arc(bx, by, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = '#F6F7F8';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(bx - 3.4, by);
      ctx.lineTo(bx - 1.1, by + 2.4);
      ctx.lineTo(bx + 3.6, by - 2.6);
      ctx.strokeStyle = '#0A0B0E';
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
    }

    if (tile.id === this.hoveredId && selected) {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();
  }

  private async getNodeInfo(id: number): Promise<NodeInfo | null> {
    const cached = this.nodeCache.get(id);
    if (cached) return cached;
    const node = await api.getNode(id);
    if (node) this.nodeCache.set(id, node);
    return node;
  }

  private async updateRail(): Promise<void> {
    const seq = ++this.railSeq;
    let data: RailData | null = null;
    let mode: HoverMode = 'focus';

    if (this.hoveredId !== null) {
      const tile = this.result?.tiles.find((entry) => entry.id === this.hoveredId);
      if (tile) {
        data = tileToRail(tile);
        mode = 'hover';
        const node = await this.getNodeInfo(tile.id);
        if (seq !== this.railSeq) return;
        if (node) data = nodeToRail(node);
      }
    }

    if (!data) {
      const last = selection.last;
      if (last) {
        mode = 'selection';
        data = {
          id: last.id,
          name: last.name,
          path: last.path,
          size: last.size,
          category: last.category,
          kind: last.kind,
          group: (last.group as GroupKind | null) ?? null,
          isGroup: Boolean(last.isGroup),
          files: last.kind === 'file' ? 1 : 0,
          dirs: 0,
          children: 0,
          modified: last.modified ?? null,
        };
        const node = await this.getNodeInfo(last.id);
        if (seq !== this.railSeq) return;
        if (node) data = nodeToRail(node);
      }
    }

    if (!data && this.result) {
      mode = 'focus';
      data = nodeToRail(this.result.focus);
    }

    if (!data) {
      this.rail.innerHTML = `<div class="rail-placeholder">${icon('crosshair', { size: 18 })}<p>${escapeHtml(t('Hover or select a tile to inspect it.'))}</p></div>`;
      this.railData = null;
      return;
    }

    this.railData = data;
    this.railMode = mode;
    this.renderRail();
  }

  private renderRail(): void {
    const data = this.railData;
    if (!data) return;
    const selected = selection.has(data.id);
    const focus = this.result?.focus;
    const share = focus && focus.size > 0 ? data.size / focus.size : 0;
    const group = data.group ? groupMeta(data.group) : null;
    const groupBadge = data.isGroup && data.group ? kindBadge(data.group) : '';
    const isProtected =
      (this.rootId !== null && data.id === this.rootId) ||
      (focus !== undefined && focus.id === data.id && focus.parent === null && !focus.isGroup);
    const isCurrentFocus = focus?.id === data.id;
    const canZoom = data.children > 0 && !isCurrentFocus && data.kind === 'dir';
    const modeLabel = this.railMode === 'hover' ? t('Hovered item') : this.railMode === 'selection' ? t('Selected item') : t('Current folder');
    const previewImage = isPreviewableImage(data.category, data.name);
    const preview = previewImage
      ? `<div class="rail-preview"><div class="preview-photo" style="--cat:${categoryColor(data.category)}">${imagePreviewArt(data.name)}</div></div>`
      : data.id === focus?.id && data.kind === 'dir'
        ? `<div class="rail-preview rail-preview-generic">${genericPreviewArt(data.category, data.name)}</div>`
        : '';

    this.rail.innerHTML = `
      <div class="rail-inner">
        <div class="details-eyebrow rail-eyebrow"><span>${escapeHtml(modeLabel)}</span>${data.isGroup ? groupBadge : `<span class="rail-share">${formatPercent(share, 0)}</span>`}</div>
        ${preview}
        <h2 class="rail-name" title="${escapeHtml(data.name)}">${escapeHtml(data.name)}</h2>
        <div class="details-subline">${categoryBadge(data.category)}${data.isGroup && group ? `<span class="group-inline" style="--kind:${group.color}"><span class="kind-dot"></span>${escapeHtml(group.label)}</span>` : ''}</div>
        <div class="details-path-row">
          <span class="details-path" title="${escapeHtml(data.path)}">${escapeHtml(parentPath(data.path))}</span>
          <button type="button" class="mini-icon-btn" data-map-rail-action="copy" aria-label="${escapeHtml(t('Copy full path'))}" title="${escapeHtml(t('Copy full path'))}">${icon('copy', { size: 13 })}</button>
        </div>
        <div class="rail-size">${formatBytes(data.size)}</div>
        <div class="rail-meta-grid">
          <div class="meta-cell"><span class="meta-label">${escapeHtml(t('Type'))}</span><span class="meta-value">${escapeHtml(data.isGroup ? t('Smart group') : t(TYPE_LABEL[data.kind]))}</span></div>
          <div class="meta-cell"><span class="meta-label">${escapeHtml(t('Children'))}</span><span class="meta-value">${data.children > 0 ? formatCount(data.children) : '—'}</span></div>
          <div class="meta-cell"><span class="meta-label">${escapeHtml(t('Files'))}</span><span class="meta-value">${data.files > 0 ? formatCount(data.files) : '—'}</span></div>
          <div class="meta-cell"><span class="meta-label">${escapeHtml(t('Share'))}</span><span class="meta-value">${formatPercent(share)}</span></div>
        </div>
        ${isProtected ? `<div class="rail-protected">${icon('lock', { size: 12 })}<span>${escapeHtml(t('Scan root · protected'))}</span></div>` : ''}
        <div class="rail-actions">
          ${canZoom ? `<button type="button" class="btn btn-sm btn-secondary rail-primary" data-map-rail-action="zoom">${icon('folder-open', { size: 14 })}<span>${escapeHtml(t('Open folder'))}</span></button>` : ''}
          ${!isProtected ? `<button type="button" class="btn btn-sm btn-quiet ${selected ? 'is-pressed' : ''}" data-map-rail-action="select" aria-pressed="${selected}">${selected ? icon('check', { size: 13 }) : icon('plus', { size: 13 })}<span>${escapeHtml(t(selected ? 'Selected' : 'Select'))}</span></button>` : ''}
        </div>
        <div class="rail-action-row">
          <button type="button" class="icon-btn bordered" data-map-rail-action="reveal" aria-label="${escapeHtml(t('Reveal in Explorer'))}" title="${escapeHtml(t('Reveal in Explorer'))}">${icon('folder-open', { size: 14 })}</button>
          ${!isProtected ? `<button type="button" class="icon-btn bordered danger" data-map-rail-action="delete" aria-label="${escapeHtml(t('Move to Recycle Bin'))}" title="${escapeHtml(t('Move to Recycle Bin'))}">${icon('trash', { size: 14 })}</button>` : ''}
          <button type="button" class="icon-btn bordered" data-map-rail-action="copy" aria-label="${escapeHtml(t('Copy path'))}" title="${escapeHtml(t('Copy path'))}">${icon('copy', { size: 14 })}</button>
          ${data.modified ? `<span class="rail-modified">${escapeHtml(relativeTime(data.modified))}</span>` : ''}
        </div>
      </div>
    `;
  }

  private handleRailAction(action: string, data: RailData | null): void {
    if (!data) return;
    if (action === 'zoom') {
      void this.goTo(data.id, { history: 'push' });
      return;
    }
    if (action === 'select') {
      const item = railToSelectable(data);
      selection.toggle(item);
      return;
    }
    if (action === 'reveal') {
      void api.revealItem(data.id).then(() => {
        if (api.isDemoMode()) {
          showToast({ title: t('Demo mode'), message: t('Would reveal {path} in Explorer.', { path: middleTruncate(data.path, 56) }) });
        }
      });
      return;
    }
    if (action === 'copy') {
      void navigator.clipboard?.writeText(data.path).then(() => {
        showToast({ kind: 'success', title: t('Path copied'), message: middleTruncate(data.path, 64) });
      });
      return;
    }
    if (action === 'delete') {
      if (!selection.has(data.id)) {
        selection.clear();
        selection.add(railToSelectable(data));
      }
      if (selection.count > 0) this.options.requestDelete();
    }
  }
}
