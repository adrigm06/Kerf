import { categoryColor } from '../catalog';
import type { Category } from '../types';
import { escapeHtml, fileExtension } from '../format';
import { categoryIcon } from '../icons';

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** A self-contained fake photo for the demo. No network requests. */
export function imagePreviewArt(name: string): string {
  const hash = hashString(name);
  const variant = hash % 3;
  const palettes = [
    {
      skyTop: '#5C4A39',
      skyBottom: '#0B0A09',
      glow: 'rgba(255, 201, 133, 0.7)',
      mid: '#221A14',
      near: '#0D0B09',
      sun: '#FFD9A0',
    },
    {
      skyTop: '#39434B',
      skyBottom: '#090B0D',
      glow: 'rgba(184, 215, 230, 0.55)',
      mid: '#151D23',
      near: '#0A0C0E',
      sun: '#E7F0F4',
    },
    {
      skyTop: '#4A3640',
      skyBottom: '#0A0809',
      glow: 'rgba(255, 171, 153, 0.55)',
      mid: '#1C1318',
      near: '#0B090A',
      sun: '#FFC8B8',
    },
  ];
  const palette = palettes[variant] ?? palettes[0];
  const sunX = 380 + (hash % 150);
  const sunY = 120 + ((hash >> 5) % 70);
  const uid = `pv${hash.toString(36)}`;

  return `<svg class="preview-svg" viewBox="0 0 640 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="${uid}-sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${palette.skyTop}"/>
        <stop offset="0.62" stop-color="#1A1511"/>
        <stop offset="1" stop-color="${palette.skyBottom}"/>
      </linearGradient>
      <radialGradient id="${uid}-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="${palette.glow}"/>
        <stop offset="1" stop-color="${palette.glow.replace(/[\d.]+\)$/, '0)')}"/>
      </radialGradient>
      <linearGradient id="${uid}-mid" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${palette.mid}"/>
        <stop offset="1" stop-color="${palette.near}"/>
      </linearGradient>
      <filter id="${uid}-blur"><feGaussianBlur stdDeviation="18"/></filter>
      <filter id="${uid}-grain">
        <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch"/>
        <feColorMatrix type="saturate" values="0"/>
        <feComponentTransfer><feFuncA type="linear" slope="0.16"/></feComponentTransfer>
      </filter>
      <linearGradient id="${uid}-vignette" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0.45" stop-color="rgba(0,0,0,0)"/>
        <stop offset="1" stop-color="rgba(0,0,0,0.5)"/>
      </linearGradient>
    </defs>
    <rect width="640" height="400" fill="url(#${uid}-sky)"/>
    <circle cx="${sunX}" cy="${sunY}" r="118" fill="url(#${uid}-glow)" filter="url(#${uid}-blur)"/>
    <circle cx="${sunX}" cy="${sunY}" r="39" fill="${palette.sun}" opacity="0.55"/>
    <path d="M0 292 C 92 246, 172 250, 264 282 S 438 330, 640 278 L640 400 L0 400Z" fill="url(#${uid}-mid)" opacity="0.88"/>
    <path d="M0 328 C 128 292, 238 316, 344 332 S 522 354, 640 326 L640 400 L0 400Z" fill="${palette.near}"/>
    <path d="M0 360 C 160 338, 300 360, 440 366 S 576 376, 640 364 L640 400 L0 400Z" fill="#070605"/>
    <g opacity="0.62" fill="#0A0908">
      <rect x="28" y="150" width="74" height="157" rx="2"/>
      <rect x="110" y="188" width="46" height="119" rx="2"/>
      <rect x="506" y="168" width="92" height="139" rx="2"/>
      <rect x="602" y="204" width="38" height="103" rx="2"/>
    </g>
    <g opacity="0.28" fill="${palette.sun}">
      <rect x="45" y="174" width="7" height="44"/>
      <rect x="65" y="174" width="7" height="44"/>
      <rect x="45" y="236" width="7" height="44"/>
      <rect x="65" y="236" width="7" height="44"/>
      <rect x="526" y="192" width="8" height="36"/>
      <rect x="550" y="192" width="8" height="36"/>
    </g>
    <rect width="640" height="400" fill="url(#${uid}-vignette)"/>
    <rect width="640" height="400" filter="url(#${uid}-grain)" opacity="0.55"/>
  </svg>`;
}

export function genericPreviewArt(category: Category, name: string): string {
  const color = categoryColor(category);
  const ext = fileExtension(name);
  return `<div class="preview-generic" style="--cat:${color}">
    <div class="preview-generic-glow"></div>
    <div class="preview-generic-grid"></div>
    <div class="preview-generic-icon">${categoryIcon(category, 46)}</div>
    ${ext ? `<span class="preview-generic-ext">${escapeHtml(ext.toUpperCase())}</span>` : ''}
  </div>`;
}

export function imagePreview(name: string, category: Category): string {
  return `<div class="preview-photo" style="--cat:${categoryColor(category)}">${imagePreviewArt(name)}<span class="preview-chip">${escapeHtml(name.split('.').pop()?.toUpperCase() ?? 'IMAGE')}</span></div>`;
}
