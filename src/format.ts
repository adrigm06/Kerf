const GB = 1_000_000_000;
const MB = 1_000_000;
const KB = 1_000;

const countFormatter = new Intl.NumberFormat('en-US');

export function formatCount(value: number): string {
  return countFormatter.format(Math.round(value));
}

export interface ByteOptions {
  /** Maximum fraction digits. Defaults to 1 for GB/TB, 0 for MB and below. */
  digits?: number;
  /** Force this many fraction digits. */
  fixed?: boolean;
}

export function formatBytes(bytes: number, options: ByteOptions = {}): string {
  const value = Math.max(0, bytes);
  let unit = 'B';
  let scaled = value;

  if (value >= 1_000_000_000_000) {
    unit = 'TB';
    scaled = value / 1_000_000_000_000;
  } else if (value >= GB) {
    unit = 'GB';
    scaled = value / GB;
  } else if (value >= MB) {
    unit = 'MB';
    scaled = value / MB;
  } else if (value >= KB) {
    unit = 'KB';
    scaled = value / KB;
  }

  const autoDigits = unit === 'GB' || unit === 'TB' ? (scaled >= 100 ? 0 : 1) : 0;
  const digits = options.digits ?? autoDigits;
  const formatted = scaled.toFixed(options.fixed ? digits : digits);
  const trimmed = options.fixed ? formatted : formatted.replace(/\.0+$/, '');
  return `${trimmed} ${unit}`;
}

export function formatCompactBytes(bytes: number): string {
  if (bytes >= GB) {
    const value = bytes / GB;
    return `${value >= 100 ? value.toFixed(0) : value.toFixed(1).replace(/\.0$/, '')} GB`;
  }
  if (bytes >= MB) return `${Math.round(bytes / MB)} MB`;
  return formatBytes(bytes);
}

export function formatPercent(fraction: number, digits = 1): string {
  const pct = Math.max(0, Math.min(1, fraction)) * 100;
  return `${pct.toFixed(digits).replace(/\.0$/, '')}%`;
}

export function relativeTime(timestamp: number | null | undefined): string {
  if (!timestamp) return '—';
  const now = Date.now();
  const diff = now - timestamp;
  if (diff < 0) return 'just now';

  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (diff < 2 * minute) return 'just now';
  if (diff < hour) {
    const mins = Math.floor(diff / minute);
    return `${mins} min ago`;
  }
  if (diff < day) {
    const hours = Math.floor(diff / hour);
    return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  }
  const days = Math.floor(diff / day);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 14) return 'last week';
  if (days < 31) return `${Math.floor(days / 7)} weeks ago`;
  if (days < 365) {
    const months = Math.floor(days / 30);
    return months === 1 ? 'last month' : `${months} months ago`;
  }
  const years = Math.floor(days / 365);
  return years === 1 ? 'last year' : `${years} years ago`;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `${minutes} min ${rest.toString().padStart(2, '0')} s`;
}

export function middleTruncate(value: string, maxLength = 72): string {
  if (value.length <= maxLength) return value;
  const keep = Math.max(6, Math.floor((maxLength - 1) / 2));
  const head = value.slice(0, keep);
  const tail = value.slice(-keep);
  return `${head}…${tail}`;
}

export function parentPath(path: string): string {
  const index = path.lastIndexOf('\\');
  if (index <= 2) return path.slice(0, index + 1) || path;
  return path.slice(0, index);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function plural(count: number, singular: string, pluralForm?: string): string {
  return count === 1 ? singular : (pluralForm ?? `${singular}s`);
}

export function bytesShare(bytes: number, total: number): number {
  return total > 0 ? Math.max(0, Math.min(1, bytes / total)) : 0;
}

export function fileExtension(name: string): string {
  const index = name.lastIndexOf('.');
  if (index < 0 || index === name.length - 1) return '';
  return name.slice(index + 1).toLowerCase();
}

/** Short label used inside the treemap for category segments. */
export function shortCategoryBytes(bytes: number): string {
  if (bytes >= GB) {
    const value = bytes / GB;
    return `${value >= 100 ? value.toFixed(0) : value.toFixed(1).replace(/\.0$/, '')} GB`;
  }
  return formatBytes(bytes);
}

export function rootNameFromPath(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  if (/^[A-Za-z]:$/.test(trimmed)) return trimmed.toUpperCase();
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

export function pathIsInside(child: string, parent: string): boolean {
  const a = child.toLowerCase().replace(/[\\/]+$/, '');
  const b = parent.toLowerCase().replace(/[\\/]+$/, '');
  if (a === b) return false;
  return a.startsWith(`${b}\\`) || a.startsWith(`${b}/`);
}

export function pathIsEqual(a: string, b: string): boolean {
  return a.toLowerCase().replace(/[\\/]+$/, '') === b.toLowerCase().replace(/[\\/]+$/, '');
}
