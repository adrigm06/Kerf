import { formatBytes, pathIsEqual, pathIsInside } from './format';
import type { SelectableItem } from './types';

type Listener = () => void;

/**
 * Selection is a set of roots. A folder selection always wins over its
 * descendants, and the scan root itself is never selectable.
 */
export class SelectionStore {
  private items = new Map<number, SelectableItem>();
  private lastSelectedId: number | null = null;
  private listeners = new Set<Listener>();
  private rootPath: string | null = null;
  private rootId: number | null = null;

  setRoot(rootPath: string | null, rootId: number | null = null): void {
    this.rootPath = rootPath;
    this.rootId = rootId;
    if (this.items.size > 0) this.clear(false);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  list(): SelectableItem[] {
    return [...this.items.values()];
  }

  has(id: number): boolean {
    return this.items.has(id);
  }

  get(id: number): SelectableItem | undefined {
    return this.items.get(id);
  }

  get last(): SelectableItem | null {
    if (this.lastSelectedId !== null) {
      const item = this.items.get(this.lastSelectedId);
      if (item) return item;
    }
    const values = [...this.items.values()];
    return values.length > 0 ? values[values.length - 1] : null;
  }

  get count(): number {
    return this.items.size;
  }

  get bytes(): number {
    let total = 0;
    for (const item of this.items.values()) total += item.size;
    return total;
  }

  get empty(): boolean {
    return this.items.size === 0;
  }

  isProtected(item: SelectableItem): boolean {
    if (this.rootId !== null && item.id === this.rootId) return true;
    if (this.rootPath && pathIsEqual(item.path, this.rootPath)) return true;
    return false;
  }

  /** True when the item can be added without violating root invariants. */
  canAdd(item: SelectableItem): boolean {
    if (this.isProtected(item)) return false;
    if (this.items.has(item.id)) return false;
    for (const selected of this.items.values()) {
      // A selected ancestor already covers this item. Adding a parent of an
      // existing selection is allowed: `add` replaces the descendants.
      if (pathIsInside(item.path, selected.path)) return false;
    }
    return true;
  }

  /** Selected ancestor that already covers this path, if any. */
  covering(item: SelectableItem): SelectableItem | null {
    for (const selected of this.items.values()) {
      if (selected.id !== item.id && pathIsInside(item.path, selected.path)) {
        return selected;
      }
    }
    return null;
  }

  add(item: SelectableItem): boolean {
    if (!this.canAdd(item)) return false;
    for (const [id, selected] of this.items) {
      if (pathIsInside(selected.path, item.path)) this.items.delete(id);
    }
    this.items.set(item.id, item);
    this.lastSelectedId = item.id;
    this.emit();
    return true;
  }

  remove(id: number): void {
    if (!this.items.delete(id)) return;
    if (this.lastSelectedId === id) {
      const values = [...this.items.values()];
      this.lastSelectedId = values.length ? values[values.length - 1].id : null;
    }
    this.emit();
  }

  toggle(item: SelectableItem): void {
    if (this.items.has(item.id)) this.remove(item.id);
    else this.add(item);
  }

  clear(emit = true): void {
    if (this.items.size === 0 && !emit) return;
    this.items.clear();
    this.lastSelectedId = null;
    if (emit) this.emit();
  }

  /** Add a contiguous range, skipping items already covered by a selected folder. */
  addRange(items: SelectableItem[], replace = true): void {
    if (replace) {
      this.items.clear();
      this.lastSelectedId = null;
    }
    for (const item of items) {
      if (this.canAdd(item)) {
        this.items.set(item.id, item);
        this.lastSelectedId = item.id;
      }
    }
    if (this.items.size === 0 && replace) return;
    this.emit();
  }

  summary(): { count: number; bytes: number; label: string } {
    return {
      count: this.count,
      bytes: this.bytes,
      label: formatBytes(this.bytes),
    };
  }
}

export const selection = new SelectionStore();
