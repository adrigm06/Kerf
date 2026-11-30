import { categoryColor, categoryLabel, groupMeta } from '../catalog';
import type { Category, GroupKind } from '../types';
import { escapeHtml } from '../format';

export function categoryBadge(category: Category): string {
  return `<span class="category-badge" style="--cat:${categoryColor(category)}">${escapeHtml(categoryLabel(category))}</span>`;
}

export function kindBadge(kind: GroupKind, customLabel?: string): string {
  const meta = groupMeta(kind);
  return `<span class="kind-badge" style="--kind:${meta.color}">${escapeHtml(customLabel ?? meta.label)}</span>`;
}

export function kindDot(kind: GroupKind): string {
  const meta = groupMeta(kind);
  return `<span class="kind-dot" style="--kind:${meta.color}"></span>`;
}
