import { t } from './i18n';
import type { Category, GroupKind } from './types';

export interface CategoryMeta {
  label: string;
  shortLabel: string;
  color: string;
}

export const CATEGORIES: Record<Category, CategoryMeta> = {
  video: { label: 'Video', shortLabel: 'Video', color: '#D96BF0' },
  audio: { label: 'Audio', shortLabel: 'Audio', color: '#F06AA8' },
  images: { label: 'Images', shortLabel: 'Images', color: '#F2607A' },
  documents: { label: 'Documents', shortLabel: 'Docs', color: '#F2C94C' },
  archives: { label: 'Archives', shortLabel: 'Archives', color: '#A78BFA' },
  development: { label: 'Development', shortLabel: 'Dev', color: '#4ADE80' },
  applications: { label: 'Applications', shortLabel: 'Apps', color: '#2DD4BF' },
  games: { label: 'Games', shortLabel: 'Games', color: '#F59E0B' },
  appdata: { label: 'App data', shortLabel: 'App data', color: '#60A5FA' },
  aimodels: { label: 'AI models', shortLabel: 'AI models', color: '#FB923C' },
  system: { label: 'System', shortLabel: 'System', color: '#64748B' },
  other: { label: 'Other', shortLabel: 'Other', color: '#6B7280' },
};

export const CATEGORY_ORDER: Category[] = [
  'video',
  'images',
  'development',
  'appdata',
  'aimodels',
  'applications',
  'archives',
  'documents',
  'games',
  'audio',
  'system',
  'other',
];

export function categoryLabel(category: Category): string {
  return t(CATEGORIES[category]?.label ?? 'Other');
}

export function categoryColor(category: Category): string {
  return CATEGORIES[category]?.color ?? CATEGORIES.other.color;
}

export interface GroupMeta {
  label: string;
  color: string;
}

export const GROUP_KINDS: Record<GroupKind, GroupMeta> = {
  steam: { label: 'Steam', color: '#66C0F4' },
  epic: { label: 'Epic Games', color: '#B7BCC4' },
  gog: { label: 'GOG', color: '#A855F7' },
  ea: { label: 'EA', color: '#FF4747' },
  ubisoft: { label: 'Ubisoft', color: '#00A0E9' },
  xbox: { label: 'Xbox', color: '#52B043' },
  battlenet: { label: 'Battle.net', color: '#148EFF' },
  riot: { label: 'Riot', color: '#FF4655' },
  amazon: { label: 'Amazon', color: '#FF9900' },
  itch: { label: 'itch.io', color: '#FA5C5C' },
  project: { label: 'Project', color: '#4ADE80' },
  custom: { label: 'Custom', color: '#F59E0B' },
};

export const GAME_KINDS: GroupKind[] = [
  'steam',
  'epic',
  'gog',
  'ea',
  'ubisoft',
  'xbox',
  'battlenet',
  'riot',
  'amazon',
  'itch',
];

export function isGameKind(kind: GroupKind): boolean {
  return GAME_KINDS.includes(kind);
}

export function groupMeta(kind: GroupKind): GroupMeta {
  const meta = GROUP_KINDS[kind] ?? GROUP_KINDS.custom;
  return { ...meta, label: t(meta.label) };
}

/** True for the mime-ish categories that can use the demo photo preview. */
export function isPreviewableImage(category: Category, name: string): boolean {
  if (category !== 'images') return false;
  return /\.(heic|heif|jpe?g|png|webp|gif|bmp|tiff?|psd|dng|raw|photoslibrary)$/i.test(name);
}
