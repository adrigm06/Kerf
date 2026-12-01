import { categoryLabel, CATEGORY_ORDER, groupMeta } from './catalog';
import {
  escapeHtml,
  formatBytes,
  pathIsInside,
  pathIsEqual,
  rootNameFromPath,
} from './format';
import type {
  AiAnswer,
  AiConfigInput,
  AiConfigPublic,
  AiModel,
  AiMode,
  AiProvider,
  AiProviderInput,
  AiTestResult,
  AiVerdict,
  Category,
  ChangeEntry,
  ChangeReport,
  CleanupSuggestion,
  DiskHealthReport,
  AppItem,
  DeleteMode,
  DeleteResult,
  DriveInfo,
  DuplicateGroup,
  DuplicateScan,
  DuplicateState,
  FileItem,
  GroupItem,
  GroupKind,
  MapContainer,
  MapLabel,
  NodeInfo,
  Overview,
  OverviewCategory,
  RulesInfo,
  ScanStatus,
  Settings,
  Tile,
  TreemapResult,
  UpdateInfo,
} from './types';

const GB = 1_000_000_000;
const MB = 1_000_000;
const DEMO_ROOT = 'C:\\Users\\adri';
const DISK_TOTAL = 603 * GB;
const INITIAL_FREE = 370 * GB;
const SCAN_FILES = 831_723;
const SCAN_DIRS = 18_422;
const SCAN_TARGET_BYTES = 233 * GB;
const DEMO_SCAN_DURATION_MS = 4200;

interface MockNode {
  id: number;
  parent: number | null;
  name: string;
  path: string;
  kind: 'file' | 'dir';
  category: Category;
  modified: number | null;
  children: number[];
  size: number;
  group: GroupKind | null;
  isGroup: boolean;
}

interface NamedFileSpec {
  name: string;
  gb: number;
  days?: number;
}

interface DirSpec {
  name: string;
  targetGB: number;
  category?: Category;
  files?: NamedFileSpec[];
  dirs?: DirSpec[];
  fillers?: number;
  prefix?: string;
  ext?: string;
  group?: GroupKind;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ScanRuntime {
  running: boolean;
  done: boolean;
  cancelled: boolean;
  error: string | null;
  root: string;
  startedAt: number;
  duration: number;
  finalFiles: number;
  finalBytes: number;
}

const ROOT_SPEC: {
  name: string;
  targetGB: number;
  category: Category;
  files?: NamedFileSpec[];
  dirs?: DirSpec[];
  fillers?: number;
  prefix?: string;
  ext?: string;
}[] = [
  {
    name: 'Videos',
    targetGB: 98.3,
    category: 'video',
    dirs: [
      {
        name: 'ScreenFlow',
        targetGB: 44.0,
        fillers: 5,
        prefix: 'session',
        ext: 'mov',
        files: [
          { name: 'decodo-2.mp4', gb: 18.4, days: 0 },
          { name: 'decodo.screenflow', gb: 10.6, days: 4 },
          { name: 'blackfriday.screenflow', gb: 6.2, days: 0 },
          { name: 'strands-aws.screenflow', gb: 4.1, days: 0 },
          { name: 'decodo (copia 2026-11-22 22.48).screenflow', gb: 2.7, days: 3 },
        ],
      },
      {
        name: 'Recordings',
        targetGB: 32.0,
        fillers: 4,
        prefix: 'take',
        ext: 'scc',
        files: [
          { name: 'Recording-2026-11-13-115430.scc', gb: 15.2, days: 0 },
          { name: 'Recording-2026-11-08-093112.scc', gb: 8.4, days: 3 },
          { name: 'Recording-2026-11-02-174520.scc', gb: 5.1, days: 8 },
        ],
      },
      {
        name: 'Captures',
        targetGB: 12.0,
        fillers: 4,
        prefix: 'capture',
        ext: 'mp4',
        files: [
          { name: 'webcam-2026-10-30.mp4', gb: 4.8, days: 5 },
          { name: 'gameplay-clip-01.mp4', gb: 3.6, days: 12 },
          { name: 'drone-sunset.mp4', gb: 2.2, days: 20 },
        ],
      },
      {
        name: 'Movies',
        targetGB: 10.3,
        fillers: 5,
        prefix: 'render',
        ext: 'mp4',
        files: [
          { name: 'trailer-4k.mp4', gb: 2.4, days: 30 },
          { name: 'family-trip-2025.mp4', gb: 1.8, days: 90 },
          { name: 'aerial-iceland-2025.mov', gb: 2.4, days: 120 },
        ],
      },
    ],
  },
  {
    name: 'Pictures',
    targetGB: 43.6,
    category: 'images',
    files: [{ name: 'Photos Library.photoslibrary', gb: 21.7, days: 0 }],
    dirs: [
      {
        name: 'Camera Roll',
        targetGB: 9.4,
        fillers: 20,
        prefix: 'IMG',
        ext: 'HEIC',
        files: [{ name: 'DSC_0842.HEIC', gb: 0.06, days: 2 }],
      },
      {
        name: 'Screenshots',
        targetGB: 6.1,
        fillers: 16,
        prefix: 'Screenshot',
        ext: 'png',
        files: [{ name: 'Screenshot 2026-11-28 142233.png', gb: 0.02, days: 1 }],
      },
      {
        name: 'Wallpapers',
        targetGB: 3.8,
        fillers: 9,
        prefix: 'wallpaper',
        ext: 'jpg',
        files: [{ name: 'monochrome-ridge.jpg', gb: 0.34, days: 14 }],
      },
      {
        name: 'Edited',
        targetGB: 2.6,
        fillers: 5,
        prefix: 'edit',
        ext: 'psd',
        files: [{ name: 'editorial-cover-final.psd', gb: 1.1, days: 6 }],
      },
    ],
  },
  {
    name: 'Development',
    targetGB: 28.4,
    category: 'development',
    dirs: [
      {
        name: 'strands-aws',
        targetGB: 12.4,
        group: 'project',
        dirs: [
          { name: 'node_modules', targetGB: 7.6, fillers: 8, prefix: 'module', ext: 'js' },
          { name: 'target', targetGB: 2.4, fillers: 5, prefix: 'chunk', ext: 'rlib' },
          { name: 'src', targetGB: 1.2, fillers: 5, prefix: 'component', ext: 'ts' },
          { name: 'assets', targetGB: 1.1, fillers: 3, prefix: 'asset', ext: 'png' },
          { name: '.git', targetGB: 0.1, fillers: 2, prefix: 'pack', ext: 'idx' },
        ],
      },
      { name: 'node_modules', targetGB: 6.1, fillers: 8, prefix: 'package', ext: 'js' },
      { name: 'rust-target', targetGB: 3.2, fillers: 5, prefix: 'build', ext: 'bin' },
      { name: 'projects-archive', targetGB: 3.8, fillers: 5, prefix: 'archive', ext: 'zst' },
      { name: 'venvs', targetGB: 2.9, fillers: 4, prefix: 'python', ext: 'pyc' },
    ],
  },
  {
    name: 'AppData',
    targetGB: 22.7,
    category: 'appdata',
    dirs: [
      { name: 'Local', targetGB: 10.8, fillers: 7, prefix: 'cache', ext: 'dat' },
      { name: 'Roaming', targetGB: 6.4, fillers: 5, prefix: 'state', ext: 'json' },
      { name: 'Temp', targetGB: 3.2, fillers: 5, prefix: 'tmp', ext: 'tmp' },
      { name: 'LocalLow', targetGB: 2.3, fillers: 3, prefix: 'session', ext: 'bin' },
    ],
  },
  {
    name: 'AI Models',
    targetGB: 14.1,
    category: 'aimodels',
    files: [{ name: 'Inking-2-Mini-UQ4_K_XL.gguf', gb: 5.6, days: 1 }],
    dirs: [
      {
        name: 'huggingface',
        targetGB: 7.0,
        fillers: 6,
        prefix: 'model',
        ext: 'safetensors',
        files: [{ name: 'blip2-flan-t5-xl.safetensors', gb: 2.1, days: 12 }],
      },
      { name: 'datasets', targetGB: 1.5, fillers: 3, prefix: 'dataset', ext: 'parquet' },
    ],
  },
  {
    name: 'Applications',
    targetGB: 13.5,
    category: 'applications',
    dirs: [
      { name: 'Programs', targetGB: 8.2, fillers: 7, prefix: 'resource', ext: 'pak' },
      { name: 'Caches', targetGB: 3.7, fillers: 5, prefix: 'cache', ext: 'bin' },
      { name: 'Installers', targetGB: 1.6, fillers: 3, prefix: 'installer', ext: 'exe' },
    ],
  },
  {
    name: 'Downloads',
    targetGB: 3.6,
    category: 'archives',
    files: [
      { name: 'Bootcamp-Windows-11.iso', gb: 1.6, days: 22 },
      { name: 'project-strands-aws.tar.zst', gb: 1.1, days: 7 },
      { name: 'old-backup.7z', gb: 0.9, days: 180 },
    ],
  },
  {
    name: 'Documents',
    targetGB: 3.3,
    category: 'documents',
    fillers: 7,
    prefix: 'note',
    ext: 'md',
    files: [
      { name: 'Q4-revenue-report.xlsx', gb: 0.42, days: 8 },
      { name: 'Thesis-final-v7.pdf', gb: 0.38, days: 46 },
      { name: 'portfolio.pdf', gb: 0.65, days: 112 },
      { name: 'budget-2027.xlsx', gb: 0.31, days: 4 },
    ],
  },
  {
    name: 'Misc',
    targetGB: 5.5,
    category: 'other',
    dirs: [
      { name: 'Backups', targetGB: 3.4, fillers: 4, prefix: 'backup', ext: 'zip' },
      { name: '.cache', targetGB: 2.1, fillers: 4, prefix: 'cache', ext: 'bin' },
    ],
  },
];

const GAME_SPECS: {
  name: string;
  kind: GroupKind;
  path: string;
  category: Category;
  sizeGB: number;
  files: number;
  children: DirSpec[];
}[] = [
  {
    name: 'Alan Wake 2',
    kind: 'epic',
    path: 'C:\\Program Files\\Epic Games\\AlanWake2',
    category: 'games',
    sizeGB: 86,
    files: 1024,
    children: [
      {
        name: 'data',
        targetGB: 52,
        dirs: [
          { name: 'shared', targetGB: 30.4, fillers: 7, prefix: 'pakchunk', ext: 'pak' },
          { name: 'movies', targetGB: 21.6, fillers: 4, prefix: 'cinematic', ext: 'bk2' },
        ],
      },
      { name: 'movies', targetGB: 18, fillers: 6, prefix: 'intro', ext: 'usm' },
      { name: 'audio', targetGB: 6.3, fillers: 6, prefix: 'ambient', ext: 'wem' },
      { name: 'dlc', targetGB: 5.0, fillers: 4, prefix: 'dlc', ext: 'pak' },
      { name: 'misc', targetGB: 4.7, fillers: 4, prefix: 'asset', ext: 'bin' },
    ],
  },
  {
    name: 'Cyberpunk 2077',
    kind: 'steam',
    path: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Cyberpunk 2077',
    category: 'games',
    sizeGB: 72,
    files: 1842,
    children: [
      { name: 'archive', targetGB: 34.1, fillers: 8, prefix: 'content', ext: 'archive' },
      {
        name: 'content',
        targetGB: 21.6,
        dirs: [
          { name: 'pak', targetGB: 16.8, fillers: 6, prefix: 'basegame', ext: 'archive' },
          { name: 'audio', targetGB: 3.2, fillers: 4, prefix: 'voice', ext: 'wem' },
          { name: 'config', targetGB: 1.6, fillers: 3, prefix: 'settings', ext: 'ini' },
        ],
      },
      { name: 'bin', targetGB: 2.2, fillers: 3, prefix: 'runtime', ext: 'dll' },
      { name: 'audio', targetGB: 10.8, fillers: 6, prefix: 'music', ext: 'wem' },
      { name: 'dlc', targetGB: 3.3, fillers: 4, prefix: 'phantom', ext: 'archive' },
    ],
  },
];

const CUSTOM_AI_PATH = 'D:\\AI\\models';

const DEFAULT_SETTINGS: Settings = {
  threads: 0,
  gentle: false,
  grouping: true,
  customGroups: [CUSTOM_AI_PATH],
  lastRoot: DEMO_ROOT,
  measure: 'logical',
  dedupeHardlinks: true,
  dryRun: false,
  protectedPaths: [],
  language: 'es',
  checkUpdates: true,
  lastUpdateCheck: null,
  dismissedVersion: null,
};

const FILLER_POOLS: Record<Category, { prefixes: string[]; extensions: string[] }> = {
  video: { prefixes: ['clip', 'session', 'take', 'render'], extensions: ['mp4', 'mov', 'mkv'] },
  audio: { prefixes: ['track', 'mix', 'stem'], extensions: ['wav', 'flac'] },
  images: { prefixes: ['IMG', 'DSC', 'photo', 'edit'], extensions: ['jpg', 'heic', 'png'] },
  documents: { prefixes: ['notes', 'report', 'draft', 'invoice'], extensions: ['pdf', 'docx', 'md'] },
  archives: { prefixes: ['backup', 'export', 'bundle'], extensions: ['zip', '7z', 'tar'] },
  development: { prefixes: ['module', 'bundle', 'chunk', 'cache'], extensions: ['js', 'ts', 'bin'] },
  applications: { prefixes: ['resource', 'package', 'update'], extensions: ['pak', 'dat', 'dll'] },
  games: { prefixes: ['pakchunk', 'asset', 'content'], extensions: ['pak', 'bin', 'bk2'] },
  appdata: { prefixes: ['cache', 'state', 'session'], extensions: ['dat', 'json', 'bin'] },
  aimodels: { prefixes: ['model', 'weights', 'adapter'], extensions: ['safetensors', 'bin', 'json'] },
  system: { prefixes: ['driver', 'log', 'component'], extensions: ['sys', 'log', 'dll'] },
  other: { prefixes: ['temp', 'dump', 'misc'], extensions: ['bin', 'tmp', 'dat'] },
};

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizeRoot(path: string): string {
  const trimmed = path.trim().replace(/[\\/]+$/, '');
  return trimmed || DEMO_ROOT;
}

function joinPath(parent: string, name: string): string {
  if (/[\\/]$/.test(parent)) return `${parent}${name}`;
  return `${parent}\\${name}`;
}

function modifiedStamp(days: number, rng: () => number): number {
  const now = Date.now();
  return now - days * 86_400_000 - Math.floor(rng() * 18 * 3_600_000);
}

class TreeBuilder {
  readonly nodes = new Map<number, MockNode>();
  private nextId: number;
  private rng: () => number;

  constructor(seed: number, startId = 1) {
    this.rng = mulberry32(seed);
    this.nextId = startId;
  }

  createRoot(path: string): number {
    const root: MockNode = {
      id: this.nextId++,
      parent: null,
      name: rootNameFromPath(path),
      path,
      kind: 'dir',
      category: 'other',
      modified: Date.now(),
      children: [],
      size: 0,
      group: null,
      isGroup: false,
    };
    this.nodes.set(root.id, root);
    return root.id;
  }

  createDir(parentId: number, name: string, category: Category, group: GroupKind | null = null): number {
    const parent = this.nodes.get(parentId);
    if (!parent) throw new Error(`missing parent ${parentId}`);
    const node: MockNode = {
      id: this.nextId++,
      parent: parentId,
      name,
      path: joinPath(parent.path, name),
      kind: 'dir',
      category,
      modified: modifiedStamp(this.rng() * 30, this.rng),
      children: [],
      size: 0,
      group,
      isGroup: group !== null,
    };
    this.nodes.set(node.id, node);
    parent.children.push(node.id);
    return node.id;
  }

  createFile(
    parentId: number,
    name: string,
    category: Category,
    size: number,
    daysAgo: number,
    group: GroupKind | null = null,
  ): number {
    const parent = this.nodes.get(parentId);
    if (!parent) throw new Error(`missing parent ${parentId}`);
    const node: MockNode = {
      id: this.nextId++,
      parent: parentId,
      name,
      path: joinPath(parent.path, name),
      kind: 'file',
      category,
      modified: modifiedStamp(daysAgo, this.rng),
      children: [],
      size,
      group,
      isGroup: false,
    };
    this.nodes.set(node.id, node);
    parent.children.push(node.id);
    return node.id;
  }

  directSize(dirId: number): number {
    const dir = this.nodes.get(dirId);
    if (!dir) return 0;
    let total = 0;
    for (const childId of dir.children) {
      const child = this.nodes.get(childId);
      if (child) total += child.kind === 'file' ? child.size : this.directSize(child.id);
    }
    return total;
  }

  recompute(dirId: number): number {
    const dir = this.nodes.get(dirId);
    if (!dir) return 0;
    let total = 0;
    for (const childId of dir.children) {
      const child = this.nodes.get(childId);
      if (!child) continue;
      if (child.kind === 'dir') this.recompute(child.id);
      total += child.size;
    }
    dir.size = total;
    return total;
  }

  private fillerName(dirName: string, index: number, prefix: string, ext: string): string {
    const safePrefix = prefix.replace(/[^\w.-]/g, '');
    const slug = dirName.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'file';
    return `${slug}-${safePrefix}-${String(index + 1).padStart(3, '0')}.${ext}`;
  }

  fillResidual(
    dirId: number,
    residual: number,
    category: Category,
    count: number,
    prefix?: string,
    ext?: string,
  ): void {
    if (residual <= 0.000001 * GB) return;
    const dir = this.nodes.get(dirId);
    if (!dir) return;
    const pool = FILLER_POOLS[category];
    const actualCount = Math.max(1, Math.min(count || 4, 24));
    const chosenPrefix = prefix ?? pool.prefixes[0] ?? 'file';
    const chosenExt = ext ?? pool.extensions[0] ?? 'bin';
    const weights: number[] = [];
    let weightTotal = 0;
    for (let i = 0; i < actualCount; i += 1) {
      const weight = 0.55 + this.rng() * 1.75;
      weights.push(weight);
      weightTotal += weight;
    }
    let allocated = 0;
    for (let i = 0; i < actualCount; i += 1) {
      const isLast = i === actualCount - 1;
      const size = isLast
        ? residual - allocated
        : Math.floor((residual * (weights[i] ?? 0)) / weightTotal);
      allocated += size;
      const name = this.fillerName(dir.name, i, chosenPrefix, chosenExt);
      this.createFile(dirId, name, category, Math.max(size, 1), Math.floor(this.rng() * 260));
    }
  }

  buildDirSpec(parentId: number, spec: DirSpec, inheritedCategory: Category): number {
    const category = spec.category ?? inheritedCategory;
    const dirId = this.createDir(parentId, spec.name, category, spec.group ?? null);
    const expected = spec.targetGB * GB;
    let used = 0;

    for (const file of spec.files ?? []) {
      const size = file.gb * GB;
      this.createFile(dirId, file.name, category, size, file.days ?? 1);
      used += size;
    }

    for (const child of spec.dirs ?? []) {
      const childId = this.buildDirSpec(dirId, child, category);
      used += this.directSize(childId);
    }

    const residual = expected - used;
    if (residual < -2 * MB) {
      // Keep the demo deterministic; a tiny over-allocation is clamped by the filler pass.
      const dir = this.nodes.get(dirId);
      if (dir) {
        dir.children = dir.children.filter((id) => {
          const child = this.nodes.get(id);
          return !(child?.kind === 'file' && child.name.includes('-'));
        });
      }
    }
    this.fillResidual(dirId, Math.max(0, residual), category, spec.fillers ?? 4, spec.prefix, spec.ext);
    this.recompute(dirId);
    return dirId;
  }

  propagateGroup(dirId: number, kind: GroupKind): void {
    const stack = [dirId];
    while (stack.length) {
      const id = stack.pop() ?? 0;
      const node = this.nodes.get(id);
      if (!node) continue;
      node.group = kind;
      for (const childId of node.children) stack.push(childId);
    }
  }

  allNodes(): MockNode[] {
    return [...this.nodes.values()];
  }

  adjustAggregates(): void {
    for (const node of this.nodes.values()) {
      if (node.kind === 'file') continue;
      node.size = 0;
    }
    const reverse = [...this.nodes.values()].sort((a, b) => b.id - a.id);
    for (const node of reverse) {
      if (node.kind !== 'dir') continue;
      let size = 0;
      for (const childId of node.children) {
        const child = this.nodes.get(childId);
        if (child) size += child.size;
      }
      node.size = size;
    }
  }
}

interface Dataset {
  rootId: number;
  rootPath: string;
  scannedAt: string;
  nodes: Map<number, MockNode>;
  groups: GroupItem[];
  groupKinds: Map<number, GroupKind>;
  groupFileCounts: Map<number, number>;
  freeBytes: number;
  diskTotal: number;
  deletedFiles: number;
  deletedDirs: number;
}

let dataset: Dataset | null = null;
let scanRuntime: ScanRuntime | null = null;
let demoDedup: { state: DuplicateState; minSize: number; groups: DuplicateGroup[] } = {
  state: 'idle',
  minSize: 1 << 20,
  groups: [],
};

function loadSettings(): Settings {
  const fallback: Settings = { ...DEFAULT_SETTINGS, customGroups: [...DEFAULT_SETTINGS.customGroups] };
  try {
    const raw = localStorage.getItem('kerf:demo-settings');
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      threads: typeof parsed.threads === 'number' ? parsed.threads : fallback.threads,
      gentle: typeof parsed.gentle === 'boolean' ? parsed.gentle : fallback.gentle,
      grouping: typeof parsed.grouping === 'boolean' ? parsed.grouping : fallback.grouping,
      customGroups: Array.isArray(parsed.customGroups)
        ? parsed.customGroups.filter((entry): entry is string => typeof entry === 'string')
        : fallback.customGroups,
      lastRoot: typeof parsed.lastRoot === 'string' ? parsed.lastRoot : fallback.lastRoot,
      measure: parsed.measure === 'allocated' ? 'allocated' : fallback.measure,
      dedupeHardlinks:
        typeof parsed.dedupeHardlinks === 'boolean'
          ? parsed.dedupeHardlinks
          : fallback.dedupeHardlinks,
      dryRun: typeof parsed.dryRun === 'boolean' ? parsed.dryRun : fallback.dryRun,
      protectedPaths: Array.isArray(parsed.protectedPaths)
        ? parsed.protectedPaths.filter((entry): entry is string => typeof entry === 'string')
        : fallback.protectedPaths,
      language: parsed.language === 'en' ? 'en' : fallback.language,
      checkUpdates:
        typeof parsed.checkUpdates === 'boolean' ? parsed.checkUpdates : fallback.checkUpdates,
      lastUpdateCheck:
        typeof parsed.lastUpdateCheck === 'string' ? parsed.lastUpdateCheck : fallback.lastUpdateCheck,
      dismissedVersion:
        typeof parsed.dismissedVersion === 'string'
          ? parsed.dismissedVersion
          : fallback.dismissedVersion,
    };
  } catch {
    return fallback;
  }
}

let settings = loadSettings();

const DEMO_AI_MODELS: AiModel[] = [
  { id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', provider: 'opencode', context: 128_000, free: false },
  { id: 'glm-5.3', name: 'GLM-5.3', provider: 'opencode', context: 200_000, free: false },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', provider: 'opencode', context: 200_000, free: false },
  { id: 'kimi-k3', name: 'Kimi K3', provider: 'opencode', context: 256_000, free: false },
];
const DEMO_LOCAL_MODELS: AiModel[] = [
  { id: 'qwen2.5-7b-instruct', name: 'Qwen2.5 7B Instruct', provider: 'lmstudio', context: 32_000, free: true },
  { id: 'llama-3.1-8b-instruct', name: 'Llama 3.1 8B Instruct', provider: 'lmstudio', context: 32_000, free: true },
];

let aiConfig: AiConfigPublic = {
  enabled: true,
  consent: true,
  redactPaths: true,
  activeProvider: 'opencode',
  providers: [
    {
      id: 'opencode', name: 'OpenCode', kind: 'open_code',
      baseUrl: 'https://opencode.ai/inference', auth: 'bearer',
      model: 'deepseek-v4.1-flash', modelPlan: 'opencode',
      models: [...DEMO_AI_MODELS], isLocal: false,
      hasKey: true, keyHint: 'oc_sk_…demo',
    },
    {
      id: 'lmstudio', name: 'LM Studio', kind: 'open_ai_compatible',
      baseUrl: 'http://localhost:1234/v1', auth: 'none',
      model: 'qwen2.5-7b-instruct', modelPlan: null,
      models: [...DEMO_LOCAL_MODELS], isLocal: true,
      hasKey: false, keyHint: null,
    },
  ],
};

function aiProviderSnapshot(provider: AiProvider): AiProvider {
  return { ...provider, models: provider.models.map((model) => ({ ...model })) };
}

function aiConfigSnapshot(): AiConfigPublic {
  return {
    enabled: aiConfig.enabled,
    consent: aiConfig.consent,
    redactPaths: aiConfig.redactPaths,
    activeProvider: aiConfig.activeProvider,
    providers: aiConfig.providers.map(aiProviderSnapshot),
  };
}

function findAiProvider(providerId: string): AiProvider | undefined {
  return aiConfig.providers.find((provider) => provider.id === providerId);
}

function activeAiProvider(): AiProvider | undefined {
  return findAiProvider(aiConfig.activeProvider) ?? aiConfig.providers[0];
}

function selectedAiProvider(providerId?: string | null): AiProvider | undefined {
  if (providerId) {
    const provider = findAiProvider(providerId);
    if (provider) return provider;
  }
  return activeAiProvider();
}

function generatedAiModels(provider: AiProvider): AiModel[] {
  const plan = provider.modelPlan ?? provider.id;
  return [
    {
      id: `${provider.id}-default`,
      name: `${provider.name} default`,
      provider: plan,
      context: 32_000,
      free: provider.isLocal,
    },
    {
      id: `${provider.id}-fast`,
      name: `${provider.name} fast`,
      provider: plan,
      context: 16_000,
      free: provider.isLocal,
    },
  ];
}

function persistSettings(): void {
  try {
    localStorage.setItem('kerf:demo-settings', JSON.stringify(settings));
  } catch {
    // Local storage can be blocked; demo state simply stays in memory.
  }
}

function findNodeByPath(nodes: Map<number, MockNode>, path: string): MockNode | null {
  for (const node of nodes.values()) {
    if (node.kind === 'dir' && pathIsEqual(node.path, path)) return node;
  }
  return null;
}

function createStandaloneGroup(
  builder: TreeBuilder,
  path: string,
  name: string,
  kind: GroupKind,
  category: Category,
  targetGB: number,
  _fileCount: number,
  specChildren?: DirSpec[],
): number {
  const parentId = builder.createRoot(path);
  const root = builder.nodes.get(parentId);
  if (!root) throw new Error('unreachable');
  root.name = name;
  root.kind = 'dir';
  root.category = category;
  root.isGroup = true;
  root.group = kind;
  for (const spec of specChildren ?? []) {
    builder.buildDirSpec(parentId, spec, category);
  }
  const remaining = targetGB * GB - builder.directSize(parentId);
  if (remaining > MB) {
    builder.fillResidual(parentId, remaining, category, 6, 'content', 'pak');
  }
  builder.recompute(parentId);
  builder.propagateGroup(parentId, kind);
  return parentId;
}

function customGroupSpecs(path: string): {
  name: string;
  kind: GroupKind;
  category: Category;
  sizeGB: number;
  files: number;
  children?: DirSpec[];
}[] {
  if (pathIsEqual(path, CUSTOM_AI_PATH)) {
    return [
      {
        name: 'AI Models',
        kind: 'custom',
        category: 'aimodels',
        sizeGB: 16.2,
        files: 96,
      },
    ];
  }
  const name = rootNameFromPath(path);
  return [
    {
      name: name || 'Custom group',
      kind: 'custom',
      category: 'other',
      sizeGB: 6.8,
      files: 214,
    },
  ];
}

function makeCustomGroupChildren(path: string): DirSpec[] {
  if (pathIsEqual(path, CUSTOM_AI_PATH)) {
    return [
      {
        name: 'diffusion',
        targetGB: 8.1,
        files: [
          { name: 'flux1-dev-fp8.safetensors', gb: 5.2, days: 9 },
          { name: 'sdxl-refiner.safetensors', gb: 2.4, days: 24 },
        ],
        fillers: 2,
        prefix: 'adapter',
        ext: 'safetensors',
      },
      {
        name: 'language',
        targetGB: 5.4,
        files: [{ name: 'Qwen3-30B-Instruct-Q4_K_M.gguf', gb: 4.8, days: 2 }],
        fillers: 2,
        prefix: 'quant',
        ext: 'gguf',
      },
      {
        name: 'audio',
        targetGB: 2.7,
        files: [{ name: 'whisper-large-v3.safetensors', gb: 2.1, days: 17 }],
        fillers: 1,
        prefix: 'vocoder',
        ext: 'bin',
      },
    ];
  }
  return [
    { name: 'content', targetGB: 4.1, fillers: 5, prefix: 'asset', ext: 'bin' },
    { name: 'cache', targetGB: 1.7, fillers: 3, prefix: 'cache', ext: 'dat' },
    { name: 'index', targetGB: 1.0, fillers: 2, prefix: 'index', ext: 'json' },
  ];
}

function buildDataset(rootPath: string): Dataset {
  const normalizedRoot = normalizeRoot(rootPath);
  const builder = new TreeBuilder(0x51d15c);
  const rootId = builder.createRoot(normalizedRoot);

  for (const categorySpec of ROOT_SPEC) {
    const topId = builder.createDir(rootId, categorySpec.name, categorySpec.category);
    let used = 0;
    for (const file of categorySpec.files ?? []) {
      const size = file.gb * GB;
      builder.createFile(topId, file.name, categorySpec.category, size, file.days ?? 1);
      used += size;
    }
    for (const child of categorySpec.dirs ?? []) {
      const id = builder.buildDirSpec(topId, child, categorySpec.category);
      used += builder.directSize(id);
      if (child.group) builder.propagateGroup(id, child.group);
    }
    builder.fillResidual(
      topId,
      categorySpec.targetGB * GB - used,
      categorySpec.category,
      categorySpec.fillers ?? 4,
      categorySpec.prefix,
      categorySpec.ext,
    );
    builder.recompute(topId);
    const top = builder.nodes.get(topId);
    if (top) {
      top.category = categorySpec.category;
    }
    builder.recompute(rootId);
  }

  builder.adjustAggregates();

  const groups: GroupItem[] = [];
  const groupKinds = new Map<number, GroupKind>();
  const groupFileCounts = new Map<number, number>();

  for (const game of GAME_SPECS) {
    const groupId = createStandaloneGroup(
      builder,
      game.path,
      game.name,
      game.kind,
      game.category,
      game.sizeGB,
      game.files,
      game.children,
    );
    const node = builder.nodes.get(groupId);
    if (!node) continue;
    groups.push({
      id: groupId,
      name: game.name,
      kind: game.kind,
      path: game.path,
      size: node.size,
      files: game.files,
      category: game.category,
    });
    groupKinds.set(groupId, game.kind);
    groupFileCounts.set(groupId, game.files);
  }

  // Project groups are already part of the scanned tree.
  for (const node of builder.nodes.values()) {
    if (!node.isGroup || node.group === 'project') {
      if (node.isGroup && node.group === 'project') {
        groups.push({
          id: node.id,
          name: node.name,
          kind: 'project',
          path: node.path,
          size: node.size,
          files: 21_483,
          category: node.category,
        });
        groupKinds.set(node.id, 'project');
        groupFileCounts.set(node.id, 21_483);
      }
    }
  }

  const ds: Dataset = {
    rootId,
    rootPath: normalizedRoot,
    scannedAt: new Date().toISOString(),
    nodes: builder.nodes,
    groups,
    groupKinds,
    groupFileCounts,
    freeBytes: INITIAL_FREE,
    diskTotal: DISK_TOTAL,
    deletedFiles: 0,
    deletedDirs: 0,
  };

  // Custom groups from settings. A path that exists in the scan is marked in place;
  // paths outside the scan become standalone demo groups.
  for (const customPath of settings.customGroups) {
    const existing = findNodeByPath(ds.nodes, customPath);
    if (existing) {
      existing.isGroup = true;
      existing.group = 'custom';
      const stack = [existing.id];
      while (stack.length) {
        const id = stack.pop() ?? 0;
        const node = ds.nodes.get(id);
        if (!node) continue;
        node.group = 'custom';
        for (const childId of node.children) stack.push(childId);
      }
      ds.groups.push({
        id: existing.id,
        name: existing.name,
        kind: 'custom',
        path: existing.path,
        size: existing.size,
        files: Math.max(1, leafCount(ds, existing.id)),
        category: existing.category,
      });
      ds.groupKinds.set(existing.id, 'custom');
      continue;
    }

    for (const spec of customGroupSpecs(customPath)) {
      const groupId = createStandaloneGroup(
        builder,
        customPath,
        spec.name,
        spec.kind,
        spec.category,
        spec.sizeGB,
        spec.files,
        makeCustomGroupChildren(customPath),
      );
      const node = ds.nodes.get(groupId);
      if (!node) continue;
      ds.groups.push({
        id: groupId,
        name: spec.name,
        kind: spec.kind,
        path: customPath,
        size: node.size,
        files: spec.files,
        category: spec.category,
      });
      ds.groupKinds.set(groupId, spec.kind);
      ds.groupFileCounts.set(groupId, spec.files);
    }
  }

  ds.groups.sort((a, b) => b.size - a.size);
  return ds;
}

function ensureDataset(): Dataset {
  if (!dataset) dataset = buildDataset(settings.lastRoot ?? DEMO_ROOT);
  return dataset;
}

function leafCount(ds: Dataset, nodeId: number): number {
  let count = 0;
  const stack = [nodeId];
  while (stack.length) {
    const id = stack.pop() ?? 0;
    const node = ds.nodes.get(id);
    if (!node) continue;
    if (node.kind === 'file') count += 1;
    for (const childId of node.children) stack.push(childId);
  }
  return count;
}

function collectLeaves(ds: Dataset, nodeId: number): MockNode[] {
  const result: MockNode[] = [];
  const stack = [nodeId];
  while (stack.length) {
    const id = stack.pop() ?? 0;
    const node = ds.nodes.get(id);
    if (!node) continue;
    if (node.kind === 'file') {
      result.push(node);
      continue;
    }
    for (const childId of node.children) stack.push(childId);
  }
  return result;
}

function nodeToFileItem(node: MockNode): FileItem {
  return {
    id: node.id,
    name: node.name,
    path: node.path,
    size: node.size,
    category: node.category,
    modified: node.modified,
    kind: node.kind,
    group: node.group,
  };
}

function groupKindForNode(ds: Dataset, nodeId: number): GroupKind | null {
  let current: MockNode | undefined = ds.nodes.get(nodeId);
  let guard = 0;
  while (current && guard < 64) {
    if (current.isGroup && current.group) return current.group;
    current = current.parent !== null ? ds.nodes.get(current.parent) : undefined;
    guard += 1;
  }
  return null;
}

function toNodeInfo(ds: Dataset, node: MockNode): NodeInfo {
  let files = 0;
  let dirs = 0;
  const stack = [node.id];
  while (stack.length) {
    const id = stack.pop() ?? 0;
    const current = ds.nodes.get(id);
    if (!current) continue;
    if (current.kind === 'file') files += 1;
    else {
      if (id !== node.id) dirs += 1;
      for (const childId of current.children) stack.push(childId);
    }
  }
  return {
    id: node.id,
    parent: node.parent,
    name: node.name,
    path: node.path,
    size: node.size,
    files: node.kind === 'file' ? 1 : files,
    dirs,
    category: node.category,
    modified: node.modified,
    kind: node.kind,
    group: groupKindForNode(ds, node.id),
    isGroup: node.isGroup,
    children: node.children.length,
  };
}

function computeCategories(ds: Dataset): OverviewCategory[] {
  const root = ds.nodes.get(ds.rootId);
  const leaves = collectLeaves(ds, ds.rootId);
  const total = root?.size ?? 0;
  const summaryFiles = Math.max(1, SCAN_FILES - ds.deletedFiles);
  const byCategory = new Map<Category, MockNode[]>();
  for (const leaf of leaves) {
    const list = byCategory.get(leaf.category) ?? [];
    list.push(leaf);
    byCategory.set(leaf.category, list);
  }

  const result: OverviewCategory[] = [];
  for (const [category, items] of byCategory) {
    const bytes = items.reduce((sum, item) => sum + item.size, 0);
    if (bytes <= 0) continue;
    const share = total > 0 ? bytes / total : 0;
    items.sort((a, b) => b.size - a.size);
    result.push({
      category,
      bytes,
      files: Math.round(share * summaryFiles),
      share,
      items: items.slice(0, 8).map(nodeToFileItem),
    });
  }

  result.sort((a, b) => b.bytes - a.bytes);
  return result;
}

function buildOverview(ds: Dataset): Overview {
  const root = ds.nodes.get(ds.rootId);
  const summaryFiles = Math.max(0, SCAN_FILES - ds.deletedFiles);
  const summaryDirs = Math.max(0, SCAN_DIRS - ds.deletedDirs);
  const leaves = collectLeaves(ds, ds.rootId).sort((a, b) => b.size - a.size);
  const categories = computeCategories(ds);
  const groups = ds.groups
    .filter((group) => ds.nodes.has(group.id))
    .map((group) => {
      const node = ds.nodes.get(group.id);
      return node ? { ...group, size: node.size } : group;
    })
    .sort((a, b) => b.size - a.size);

  return {
    summary: {
      root: ds.rootPath,
      rootName: rootNameFromPath(ds.rootPath),
      totalBytes: root?.size ?? 0,
      files: summaryFiles,
      dirs: summaryDirs,
      errors: 3,
      elapsedMs: 42_000,
      scannedAt: ds.scannedAt,
      measure: settings.measure,
    },
    categories,
    largest: leaves.slice(0, 12).map(nodeToFileItem),
    groups: groups.slice(0, 6),
    freeBytes: ds.freeBytes,
    diskTotalBytes: ds.diskTotal,
  };
}

function refreshGroups(ds: Dataset): void {
  const next: GroupItem[] = [];
  for (const group of ds.groups) {
    const node = ds.nodes.get(group.id);
    if (!node) continue;
    next.push({ ...group, size: node.size, category: node.category });
  }
  ds.groups = next.sort((a, b) => b.size - a.size);
}

function settleAggregates(ds: Dataset): void {
  const ordered = [...ds.nodes.values()].sort((a, b) => b.id - a.id);
  for (const node of ordered) {
    if (node.kind !== 'dir') continue;
    let size = 0;
    for (const childId of node.children) {
      const child = ds.nodes.get(childId);
      if (child) size += child.size;
    }
    node.size = size;
  }
  refreshGroups(ds);
}

function subtreeIds(ds: Dataset, rootId: number): number[] {
  const result: number[] = [];
  const stack = [rootId];
  while (stack.length) {
    const id = stack.pop() ?? 0;
    const node = ds.nodes.get(id);
    if (!node) continue;
    result.push(id);
    for (const childId of node.children) stack.push(childId);
  }
  return result;
}

function removeSubtree(ds: Dataset, rootId: number): void {
  const node = ds.nodes.get(rootId);
  if (!node) return;
  if (node.parent !== null) {
    const parent = ds.nodes.get(node.parent);
    if (parent) parent.children = parent.children.filter((id) => id !== rootId);
  }
  for (const id of subtreeIds(ds, rootId)) ds.nodes.delete(id);
  ds.groupKinds.delete(rootId);
  ds.groupFileCounts.delete(rootId);
  ds.groups = ds.groups.filter((group) => group.id !== rootId);
}

function currentStatus(): ScanStatus {
  if (scanRuntime?.running) {
    const elapsed = Math.min(scanRuntime.duration, performance.now() - scanRuntime.startedAt);
    const linear = elapsed / scanRuntime.duration;
    const eased = linear * linear * (3 - 2 * linear);
    const files = Math.floor(scanRuntime.finalFiles * eased);
    const bytes = Math.floor(scanRuntime.finalBytes * eased);
    return {
      running: true,
      done: false,
      cancelled: false,
      error: null,
      root: scanRuntime.root,
      files,
      dirs: Math.floor(SCAN_DIRS * eased),
      bytes,
      errors: Math.floor(eased * 3),
      currentPath: scanPathFor(eased),
      elapsedMs: Math.floor(42_000 * eased),
    };
  }
  if (scanRuntime?.cancelled) {
    return {
      running: false,
      done: false,
      cancelled: true,
      error: null,
      root: scanRuntime.root,
      files: 0,
      dirs: 0,
      bytes: 0,
      errors: 0,
      currentPath: '',
      elapsedMs: 0,
    };
  }
  const ds = dataset;
  if (!ds) {
    return {
      running: false,
      done: false,
      cancelled: false,
      error: null,
      root: null,
      files: 0,
      dirs: 0,
      bytes: 0,
      errors: 0,
      currentPath: '',
      elapsedMs: 0,
    };
  }
  const root = ds.nodes.get(ds.rootId);
  return {
    running: false,
    done: true,
    cancelled: false,
    error: null,
    root: ds.rootPath,
    files: Math.max(0, SCAN_FILES - ds.deletedFiles),
    dirs: Math.max(0, SCAN_DIRS - ds.deletedDirs),
    bytes: root?.size ?? 0,
    errors: 3,
    currentPath: '',
    elapsedMs: 42_000,
  };
}

const SCAN_PATHS = [
  'C:\\Users\\adri\\Videos\\ScreenFlow\\decodo-shoot-2026-11-22',
  'C:\\Users\\adri\\Pictures\\Photos Library.photoslibrary\\originals',
  'C:\\Users\\adri\\Development\\strands-aws\\node_modules',
  'C:\\Users\\adri\\AppData\\Local\\Microsoft\\Edge\\User Data\\Default\\Cache',
  'C:\\Users\\adri\\AI Models\\huggingface\\hub',
  'C:\\Users\\adri\\Documents',
  'C:\\Users\\adri\\Downloads',
  'C:\\Users\\adri\\AppData\\Temp',
];

function scanPathFor(progress: number): string {
  const index = Math.min(SCAN_PATHS.length - 1, Math.floor(progress * SCAN_PATHS.length));
  return SCAN_PATHS[index] ?? DEMO_ROOT;
}

function finishScan(): void {
  if (!scanRuntime) return;
  const root = scanRuntime.root;
  scanRuntime.running = false;
  scanRuntime.done = true;
  dataset = buildDataset(root);
  settings = { ...settings, lastRoot: root };
  persistSettings();
}

/* ------------------------------------------------------------------ */
/* Public mock API                                                     */
/* ------------------------------------------------------------------ */

export function isDemoReady(): boolean {
  return dataset !== null;
}

export async function listDrives(): Promise<DriveInfo[]> {
  const free = dataset?.freeBytes ?? INITIAL_FREE;
  return [
    { mount: 'C:\\', label: 'Windows', total: DISK_TOTAL, free, removable: false },
    { mount: 'D:\\', label: 'Data', total: 931 * GB, free: 806 * GB, removable: false },
    { mount: 'E:\\', label: 'Media', total: 1853 * GB, free: 744 * GB, removable: false },
    { mount: 'F:\\', label: 'Backup', total: 399 * GB, free: 33 * GB, removable: false },
  ];
}

export async function getSettings(): Promise<Settings> {
  return { ...settings, customGroups: [...settings.customGroups] };
}

export async function getRulesInfo(): Promise<RulesInfo> {
  return {
    path: '%APPDATA%\\Kerf\\rules',
    errors: [],
    categories: 0,
    groups: 0,
    protected: 6,
    cleanup: 11,
  };
}

export async function openRulesFolder(): Promise<void> {
  // Demo mode: there is no filesystem to open.
}

export async function checkUpdate(_force: boolean): Promise<UpdateInfo | null> {
  // The browser demo never contacts GitHub.
  return null;
}

export async function openReleasePage(): Promise<void> {
  // Demo mode: there is no browser tab to own.
}

export async function addProtectedPath(path: string): Promise<Settings> {
  const normalized = path.trim();
  if (
    normalized &&
    !settings.protectedPaths.some((entry) => entry.toLowerCase() === normalized.toLowerCase())
  ) {
    settings = { ...settings, protectedPaths: [...settings.protectedPaths, normalized] };
    persistSettings();
  }
  return { ...settings, customGroups: [...settings.customGroups], protectedPaths: [...settings.protectedPaths] };
}

export async function removeProtectedPath(path: string): Promise<Settings> {
  settings = {
    ...settings,
    protectedPaths: settings.protectedPaths.filter(
      (entry) => entry.toLowerCase() !== path.toLowerCase(),
    ),
  };
  persistSettings();
  return { ...settings, customGroups: [...settings.customGroups], protectedPaths: [...settings.protectedPaths] };
}

export async function openActionsLog(): Promise<void> {
  // Demo mode: no actions log file.
}

export async function saveSettings(next: Settings): Promise<Settings> {
  settings = {
    threads: Math.max(0, Math.min(32, Math.round(next.threads))),
    gentle: Boolean(next.gentle),
    grouping: Boolean(next.grouping),
    customGroups: [...new Set(next.customGroups.map((entry) => entry.trim()).filter(Boolean))],
    lastRoot: next.lastRoot,
    measure: next.measure === 'allocated' ? 'allocated' : 'logical',
    dedupeHardlinks: Boolean(next.dedupeHardlinks),
    dryRun: Boolean(next.dryRun),
    protectedPaths: [...new Set(next.protectedPaths.map((entry) => entry.trim()).filter(Boolean))],
    language: next.language === 'en' ? 'en' : 'es',
    checkUpdates: Boolean(next.checkUpdates),
    lastUpdateCheck: next.lastUpdateCheck,
    dismissedVersion: next.dismissedVersion,
  };
  persistSettings();
  return { ...settings, customGroups: [...settings.customGroups] };
}

export async function pickFolder(): Promise<string | null> {
  return 'D:\\Projects\\atlas-ui';
}

export async function startScan(path: string): Promise<ScanStatus> {
  scanRuntime = {
    running: true,
    done: false,
    cancelled: false,
    error: null,
    root: normalizeRoot(path),
    startedAt: performance.now(),
    duration: DEMO_SCAN_DURATION_MS,
    finalFiles: SCAN_FILES,
    finalBytes: SCAN_TARGET_BYTES,
  };
  return currentStatus();
}

export async function getScanStatus(): Promise<ScanStatus> {
  if (scanRuntime?.running) {
    const elapsed = performance.now() - scanRuntime.startedAt;
    if (elapsed >= scanRuntime.duration) finishScan();
  }
  return currentStatus();
}

export async function cancelScan(): Promise<void> {
  if (scanRuntime?.running) {
    scanRuntime.running = false;
    scanRuntime.cancelled = true;
  }
}

export async function getOverview(): Promise<Overview | null> {
  const ds = ensureDatasetIfSeeded();
  if (!ds) return null;
  return buildOverview(ds);
}

export async function getChanges(): Promise<ChangeReport> {
  const ds = ensureDatasetIfSeeded();
  if (!ds) {
    return {
      available: false,
      reason: 'no_scan',
      previousScannedAt: null,
      currentScannedAt: 0,
      changes: null,
    };
  }
  const now = Date.now();
  const dirs = ds.groups
    .map((group) => ds.nodes.get(group.id))
    .filter((node): node is MockNode => !!node)
    .slice(0, 3);
  const dirDeltas = [4_200_000_000, -1_800_000_000, 760_000_000];
  const topDirs: ChangeEntry[] = dirs.map((node, index) => {
    const delta = dirDeltas[index] ?? 0;
    return {
      name: node.name,
      path: node.path,
      isDir: true,
      delta,
      kind: delta >= 0 ? 'grew' : 'shrunk',
      node: node.id,
      fileCount: 0,
    };
  });
  const leaves = collectLeaves(ds, ds.rootId)
    .sort((a, b) => b.size - a.size)
    .slice(0, 3);
  const fileDeltas = [1_250_000_000, -640_000_000, 310_000_000];
  const topFiles: ChangeEntry[] = leaves.map((node, index) => {
    const delta = fileDeltas[index] ?? 0;
    return {
      name: node.name,
      path: node.path,
      isDir: false,
      delta,
      kind: delta >= 0 ? 'grew' : 'shrunk',
      node: node.id,
      fileCount: 1,
    };
  });
  const positive = [...topDirs, ...topFiles]
    .filter((entry) => entry.delta > 0)
    .reduce((sum, entry) => sum + entry.delta, 0);
  const negative = [...topDirs, ...topFiles]
    .filter((entry) => entry.delta < 0)
    .reduce((sum, entry) => sum + Math.abs(entry.delta), 0);
  const categories = computeCategories(ds)
    .slice(0, 4)
    .map((category, index) => ({
      category: category.category,
      delta: [2_800_000_000, -1_400_000_000, 4_200_000_000, -320_000_000][index] ?? 0,
    }))
    .filter((entry) => entry.delta !== 0);

  return {
    available: true,
    reason: null,
    previousScannedAt: now - 6 * 24 * 60 * 60 * 1000,
    currentScannedAt: now,
    changes: {
      addedBytes: positive,
      removedBytes: negative,
      netBytes: positive - negative,
      addedFiles: 124,
      removedFiles: 48,
      changedFiles: 312,
      oldTotalBytes: (ds.nodes.get(ds.rootId)?.size ?? 0) - (positive - negative),
      newTotalBytes: ds.nodes.get(ds.rootId)?.size ?? 0,
      oldFiles: SCAN_FILES + 48,
      newFiles: SCAN_FILES - 124,
      categories,
      topDirs,
      topFiles,
      truncated: false,
    },
  };
}

export async function getChangesAt(node: number): Promise<ChangeEntry[]> {
  const ds = ensureDatasetIfSeeded();
  const current = ds?.nodes.get(node);
  if (!ds || !current || current.kind !== 'dir') return [];
  return current.children
    .map((childId) => ds.nodes.get(childId))
    .filter((child): child is MockNode => !!child)
    .slice(0, 8)
    .map((child, index) => {
      const delta = Math.round(child.size * (index % 2 === 0 ? 0.05 : -0.03));
      return {
        name: child.name,
        path: child.path,
        isDir: child.kind === 'dir',
        delta,
        kind: delta >= 0 ? 'grew' : 'shrunk',
        node: child.id,
        fileCount: 0,
      } satisfies ChangeEntry;
    });
}

export async function startDuplicateScan(minSize: number): Promise<DuplicateScan> {
  const ds = ensureDatasetIfSeeded();
  const leaves = ds
    ? collectLeaves(ds, ds.rootId)
        .filter((node) => node.size >= minSize)
        .sort((a, b) => b.size - a.size)
    : [];
  const groups: DuplicateGroup[] = [];
  for (let index = 0; index + 1 < leaves.length && groups.length < 3; index += 2) {
    const a = leaves[index];
    const b = leaves[index + 1];
    if (!a || !b) break;
    const size = Math.min(a.size, b.size);
    groups.push({
      size,
      wasted: size,
      files: [
        { node: a.id, path: a.path, size, modified: a.modified },
        { node: b.id, path: b.path, size, modified: b.modified },
      ],
    });
  }
  demoDedup = { state: 'done', minSize, groups };
  return getDuplicateScan();
}

export async function getDuplicateScan(): Promise<DuplicateScan> {
  const groups = demoDedup.groups;
  const bytes = groups.reduce((sum, group) => sum + group.size * group.files.length, 0);
  return {
    state: demoDedup.state,
    running: demoDedup.state === 'running',
    minSize: demoDedup.minSize,
    progress: {
      files: groups.length * 2,
      totalFiles: groups.length * 2,
      bytes,
      totalBytes: bytes,
      groups: groups.length,
      errors: 0,
    },
    error: null,
    elapsedMs: 1200,
  };
}

export async function getDuplicateGroups(): Promise<DuplicateGroup[]> {
  return demoDedup.groups;
}

export async function cancelDuplicateScan(): Promise<void> {
  if (demoDedup.state === 'running') demoDedup = { ...demoDedup, state: 'cancelled' };
}

function ensureDatasetIfSeeded(): Dataset | null {
  return dataset;
}

export function seedDemoData(path = DEMO_ROOT): void {
  dataset = buildDataset(path);
  settings = { ...settings, lastRoot: path };
  scanRuntime = {
    running: false,
    done: true,
    cancelled: false,
    error: null,
    root: normalizeRoot(path),
    startedAt: 0,
    duration: DEMO_SCAN_DURATION_MS,
    finalFiles: SCAN_FILES,
    finalBytes: SCAN_TARGET_BYTES,
  };
}

export async function getLargestFiles(options: {
  limit: number;
  category?: Category | 'all' | null;
  query?: string | null;
}): Promise<FileItem[]> {
  const ds = ensureDataset();
  const query = (options.query ?? '').trim().toLowerCase();
  const category = options.category && options.category !== 'all' ? options.category : null;
  let leaves = collectLeaves(ds, ds.rootId);
  if (category) leaves = leaves.filter((node) => node.category === category);
  if (query) {
    leaves = leaves.filter(
      (node) =>
        node.name.toLowerCase().includes(query) || node.path.toLowerCase().includes(query),
    );
  }
  leaves.sort((a, b) => b.size - a.size);
  return leaves.slice(0, Math.max(1, options.limit)).map(nodeToFileItem);
}

export async function getGroups(kind?: GroupKind): Promise<GroupItem[]> {
  const ds = ensureDataset();
  const filtered = kind ? ds.groups.filter((group) => group.kind === kind) : ds.groups;
  return [...filtered].sort((a, b) => b.size - a.size);
}

export async function getCleanup(): Promise<CleanupSuggestion[]> {
  const ds = ensureDataset();
  const nodes = [...ds.nodes.values()];
  const dir = (name: string): MockNode | undefined =>
    nodes
      .filter((node) => node.kind === 'dir' && node.name.toLowerCase() === name)
      .sort((a, b) => b.size - a.size)[0];
  const file = (predicate: (node: MockNode) => boolean): MockNode | undefined =>
    nodes
      .filter((node) => node.kind === 'file' && predicate(node))
      .sort((a, b) => b.size - a.size)[0];

  const out: CleanupSuggestion[] = [];
  const add = (
    node: MockNode | undefined,
    description: string,
    risk: CleanupSuggestion['risk'],
    requiresAdmin = false,
  ): void => {
    if (!node || node.size === 0 || out.some((entry) => entry.id === node.id)) return;
    out.push({
      id: node.id,
      name: node.name,
      path: node.path,
      size: node.size,
      category: node.category,
      kind: node.kind,
      risk,
      description,
      requiresAdmin,
      modified: node.modified,
    });
  };

  add(
    dir('node_modules'),
    'Node.js dependencies with no recent activity. Reinstall with npm install.',
    'medium',
  );
  add(
    dir('rust-target') ?? dir('target'),
    'Rust build artifacts. Rebuild with cargo build.',
    'medium',
  );
  add(
    dir('temp'),
    'Temporary files left by applications and installers.',
    'low',
  );
  add(
    file((node) => node.name.toLowerCase().endsWith('.mp4') && node.size > 5 * GB),
    'Large screen recording. Review it before removing.',
    'high',
  );
  add(
    file((node) => node.name.toLowerCase().endsWith('.gguf')),
    'AI model weights. Re-download only if you still need this model.',
    'medium',
  );

  return out.sort((a, b) => b.size - a.size);
}

export async function getDiskHealth(): Promise<DiskHealthReport> {
  const attribute = (
    id: string,
    name: string,
    raw: number,
    unit: 'count' | 'percent' | 'celsius' | 'hours' | 'bytes' | 'bitfield' | 'minutes' = 'count',
    status: 'good' | 'caution' | 'bad' | 'unknown' = 'good',
    value: number | null = null,
    threshold: number | null = null,
  ) => ({ id, name, value, worst: null, threshold, raw, unit, status });

  return {
    volume: 'C:\\',
    note: null,
    disks: [
      {
        diskNumber: 3,
        model: 'Samsung SSD 990 PRO 1TB',
        firmware: '4B2QJXD7',
        serial: 'S6Z1NJ0T512345A',
        bus: 'NVMe',
        protocol: 'nvme',
        status: 'good',
        temperatureC: 38,
        temperatureMaxC: 46,
        lifePercent: 98,
        powerOnHours: 3412,
        powerCycles: 1204,
        unsafeShutdowns: 12,
        mediaErrors: 0,
        errorLogEntries: 4,
        dataReadBytes: 18_400 * GB,
        dataWrittenBytes: 12_700 * GB,
        availableSpare: 100,
        spareThreshold: 10,
        percentageUsed: 2,
        criticalWarning: 0,
        attributes: [
          attribute('0x00', 'Critical warning', 0, 'bitfield'),
          attribute('0x01', 'Composite temperature', 38, 'celsius'),
          attribute('0x03', 'Available spare', 100, 'percent', 'good', 100, 10),
          attribute('0x05', 'Percentage used', 2, 'percent'),
          attribute('0xA0', 'Media and data integrity errors', 0, 'count'),
          attribute('0x80', 'Power-on hours', 3412, 'hours'),
          attribute('0x70', 'Power cycles', 1204, 'count'),
          attribute('0x90', 'Unsafe shutdowns', 12, 'count'),
          attribute('0x20', 'Data units read', 18_400 * GB, 'bytes'),
          attribute('0x30', 'Data units written', 12_700 * GB, 'bytes'),
          attribute('0xB0', 'Error information log entries', 4, 'count', 'unknown'),
        ],
        note: null,
      },
    ],
  };
}

export async function getApps(): Promise<AppItem[]> {
  return [
    {
      id: null,
      name: 'Blender',
      version: '5.2.2',
      publisher: 'Blender Foundation',
      installLocation: 'C:\\Program Files\\Blender Foundation\\Blender 5.2',
      uninstallString: 'C:\\Program Files\\Blender Foundation\\Blender 5.2\\uninstall.exe',
      installDate: '2025-09-14',
      estimatedSize: 0,
      size: 3.4 * GB,
      category: 'applications',
    },
    {
      id: null,
      name: 'Steam',
      version: '2.10',
      publisher: 'Valve Corporation',
      installLocation: 'C:\\Program Files (x86)\\Steam',
      uninstallString: 'C:\\Program Files (x86)\\Steam\\uninstall.exe',
      installDate: '2024-01-03',
      estimatedSize: 0,
      size: 1.1 * GB,
      category: 'applications',
    },
    {
      id: null,
      name: 'Visual Studio Code',
      version: '1.96.0',
      publisher: 'Microsoft Corporation',
      installLocation: 'C:\\Users\\adri\\AppData\\Local\\Programs\\Microsoft VS Code',
      uninstallString: 'C:\\Users\\adri\\AppData\\Local\\Programs\\Microsoft VS Code\\unins000.exe',
      installDate: '2025-11-21',
      estimatedSize: 0,
      size: 612 * MB,
      category: 'applications',
    },
    {
      id: null,
      name: 'Discord',
      version: '1.0.9182',
      publisher: 'Discord Inc.',
      installLocation: 'C:\\Users\\adri\\AppData\\Local\\Discord',
      uninstallString: 'C:\\Users\\adri\\AppData\\Local\\Discord\\Update.exe --uninstall',
      installDate: '2024-06-10',
      estimatedSize: 0,
      size: 486 * MB,
      category: 'applications',
    },
  ];
}

export async function uninstallApp(_name: string, _version: string): Promise<void> {
  // Demo mode: never launch a real uninstaller.
}

export async function getNode(id: number): Promise<NodeInfo | null> {
  if (!dataset) return null;
  const node = dataset.nodes.get(id);
  if (!node) return null;
  return toNodeInfo(dataset, node);
}

export async function getTreemap(options: {
  focus: number;
  width: number;
  height: number;
  grouping: boolean;
}): Promise<TreemapResult | null> {
  const ds = ensureDataset();
  const width = Math.max(1, Math.floor(options.width));
  const height = Math.max(1, Math.floor(options.height));
  let focus = ds.nodes.get(options.focus) ?? ds.nodes.get(ds.rootId);
  if (!focus) return null;
  if (focus.kind === 'file' && focus.parent !== null) {
    focus = ds.nodes.get(focus.parent) ?? focus;
  }
  if (focus.kind !== 'dir') return null;

  const tiles: Tile[] = [];
  const containers: MapContainer[] = [];
  const labels: MapLabel[] = [];
  let hiddenBytes = 0;
  let hiddenNodes = 0;
  const minArea = 26;
  const maxTiles = 240;

  const addHidden = (nodeId: number): void => {
    for (const id of subtreeIds(ds, nodeId)) {
      const node = ds.nodes.get(id);
      if (!node) continue;
      hiddenNodes += 1;
      if (node.kind === 'file') hiddenBytes += node.size;
    }
  };

  const makeTile = (node: MockNode, rect: Rect, depth: number): Tile => ({
    id: node.id,
    name: node.name,
    path: node.path,
    size: node.size,
    category: node.category,
    kind: node.kind,
    group: node.isGroup,
    rect: [rect.x, rect.y, Math.max(0, rect.w), Math.max(0, rect.h)],
    depth,
    hasChildren: node.children.length > 0,
  });

  const layoutChildren = (parentId: number, rect: Rect, depth: number): void => {
    if (depth > 8 || rect.w < 4 || rect.h < 4) return;
    const parent = ds.nodes.get(parentId);
    if (!parent) return;
    const children = parent.children
      .map((id) => ds.nodes.get(id))
      .filter((node): node is MockNode => Boolean(node) && node!.size > 0)
      .sort((a, b) => b.size - a.size);
    if (children.length === 0) return;

    const rects = squarify(
      children.map((child) => child.size),
      rect.x,
      rect.y,
      rect.w,
      rect.h,
    );

    children.forEach((child, index) => {
      const base = rects[index];
      if (!base) return;
      const inner = insetRect(base, 1);
      if (inner.w < 2 || inner.h < 2 || inner.w * inner.h < minArea) {
        addHidden(child.id);
        return;
      }

      if (child.kind === 'dir') {
        const collapsedGroup = child.isGroup && options.grouping;
        const canExpand = child.children.length > 0 && !collapsedGroup && depth < 8;
        if (!canExpand) {
          if (tiles.length >= maxTiles) {
            addHidden(child.id);
            return;
          }
          tiles.push(makeTile(child, inner, depth));
          return;
        }

        containers.push({
          id: child.id,
          rect: [inner.x, inner.y, inner.w, inner.h],
          depth,
        });
        if (inner.w >= 54 && inner.h >= 22) {
          labels.push({
            id: child.id,
            name: child.name,
            rect: [inner.x, inner.y, inner.w, inner.h],
            depth,
          });
        }
        const pad = 2;
        layoutChildren(
          child.id,
          {
            x: inner.x + pad,
            y: inner.y + pad,
            w: Math.max(0, inner.w - pad * 2),
            h: Math.max(0, inner.h - pad * 2),
          },
          depth + 1,
        );
        return;
      }

      if (tiles.length >= maxTiles) {
        addHidden(child.id);
        return;
      }
      tiles.push(makeTile(child, inner, depth));
    });
  };

  layoutChildren(focus.id, { x: 0, y: 0, w: width, h: height }, 1);

  return {
    focus: toNodeInfo(ds, focus),
    tiles,
    labels,
    containers,
    hiddenBytes,
    hiddenNodes,
    totalTiles: tiles.length,
  };
}

export async function deleteItems(
  ids: number[],
  _mode: DeleteMode = 'trash',
  dryRun = false,
): Promise<DeleteResult> {
  const ds = ensureDataset();
  const failures: DeleteResult['failures'] = [];
  const requested = [...new Set(ids)]
    .map((id) => ds.nodes.get(id))
    .filter((node): node is MockNode => Boolean(node));

  // Deduplicate overlapping roots.
  const sorted = requested.sort((a, b) => a.path.length - b.path.length);
  const roots: MockNode[] = [];
  for (const node of sorted) {
    if (node.id === ds.rootId) {
      failures.push({ id: node.id, path: node.path, error: 'The scan root is protected.' });
      continue;
    }
    if (roots.some((root) => pathIsInside(node.path, root.path) || pathIsEqual(root.path, node.path))) {
      continue;
    }
    roots.push(node);
  }

  let freed = 0;
  const deleted: number[] = [];
  if (dryRun) {
    for (const root of roots) freed += root.size;
    return { freed, deleted, failures, dryRun: true };
  }
  for (const root of roots) {
    const size = root.size;
    const leafTotal = leafCount(ds, root.id);
    let dirTotal = 0;
    for (const id of subtreeIds(ds, root.id)) {
      const node = ds.nodes.get(id);
      if (node?.kind === 'dir') dirTotal += 1;
    }
    freed += size;
    ds.deletedFiles += leafTotal;
    ds.deletedDirs += Math.max(0, dirTotal - 1);
    removeSubtree(ds, root.id);
    deleted.push(root.id);
  }

  if (deleted.length > 0) {
    ds.freeBytes += freed;
    settleAggregates(ds);
    // Keep group metadata consistent when descendants were removed.
    for (const group of ds.groups) {
      const node = ds.nodes.get(group.id);
      if (!node) continue;
      const remaining = leafCount(ds, group.id);
      if (group.kind !== 'custom' && remaining === 0) continue;
      if (group.files > remaining && (group.kind === 'project' || group.kind === 'custom')) {
        group.files = Math.max(remaining, 1);
      }
    }
  }

  return { freed, deleted, failures, dryRun: false };
}

export async function revealItem(_id: number): Promise<void> {
  // No native Explorer integration in the browser demo.
}

export async function openItem(_id: number): Promise<void> {
  // No native shell integration in the browser demo.
}

export async function addCustomGroup(path: string): Promise<GroupItem[]> {
  const ds = ensureDataset();
  const trimmed = path.trim();
  if (!trimmed) return ds.groups;
  if (ds.groups.some((group) => pathIsEqual(group.path, trimmed))) return ds.groups;

  const existing = findNodeByPath(ds.nodes, trimmed);
  if (existing) {
    existing.isGroup = true;
    existing.group = 'custom';
    const stack = [existing.id];
    while (stack.length) {
      const id = stack.pop() ?? 0;
      const node = ds.nodes.get(id);
      if (!node) continue;
      node.group = 'custom';
      for (const childId of node.children) stack.push(childId);
    }
    ds.groups.push({
      id: existing.id,
      name: existing.name,
      kind: 'custom',
      path: existing.path,
      size: existing.size,
      files: Math.max(1, leafCount(ds, existing.id)),
      category: existing.category,
    });
    ds.groupKinds.set(existing.id, 'custom');
  } else {
    const spec = customGroupSpecs(trimmed)[0];
    if (!spec) return ds.groups;
    const startId = Math.max(0, ...[...ds.nodes.keys()]) + 1;
    const builder = new TreeBuilder(trimmed.length * 97 + 13, startId);
    const groupId = createStandaloneGroup(
      builder,
      trimmed,
      spec.name,
      'custom',
      spec.category,
      spec.sizeGB,
      spec.files,
      makeCustomGroupChildren(trimmed),
    );
    for (const [id, node] of builder.nodes) ds.nodes.set(id, node);
    const groupNode = ds.nodes.get(groupId);
    if (groupNode) {
      ds.groups.push({
        id: groupId,
        name: spec.name,
        kind: 'custom',
        path: trimmed,
        size: groupNode.size,
        files: spec.files,
        category: spec.category,
      });
      ds.groupKinds.set(groupId, 'custom');
    }
  }

  settings = { ...settings, customGroups: [...new Set([...settings.customGroups, trimmed])] };
  persistSettings();
  ds.groups.sort((a, b) => b.size - a.size);
  return getGroups();
}

export async function removeCustomGroup(path: string): Promise<GroupItem[]> {
  const ds = ensureDataset();
  const group = ds.groups.find((entry) => pathIsEqual(entry.path, path));
  if (group) {
    const node = ds.nodes.get(group.id);
    if (node?.parent === null && !node.path.toLowerCase().startsWith('c:\\users\\adri')) {
      removeSubtree(ds, group.id);
      settleAggregates(ds);
    } else {
      ds.groups = ds.groups.filter((entry) => entry.id !== group.id);
      ds.groupKinds.delete(group.id);
      if (node) {
        node.isGroup = false;
        node.group = null;
        const stack = [node.id];
        while (stack.length) {
          const id = stack.pop() ?? 0;
          const current = ds.nodes.get(id);
          if (!current) continue;
          current.group = null;
          for (const childId of current.children) stack.push(childId);
        }
      }
    }
  }
  settings = {
    ...settings,
    customGroups: settings.customGroups.filter((entry) => !pathIsEqual(entry, path)),
  };
  persistSettings();
  return getGroups();
}

/* ------------------------------------------------------------------ */
/* AI assistant (demo)                                                 */
/* ------------------------------------------------------------------ */

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function aiLocalRisk(node: NodeInfo | null): AiVerdict {
  if (!node) return 'unknown';
  const haystack = `${node.name} ${node.path}`.toLowerCase();
  if (
    /(^|[\\/])(temp|tmp|cache|caches|crashdumps)([\\/]|$)/.test(haystack) ||
    /\.(tmp|temp|cache)$/.test(haystack)
  ) {
    return 'safe';
  }
  if (node.category === 'system') return 'risky';
  return 'caution';
}

function aiPurpose(node: NodeInfo): string {
  switch (node.category) {
    case 'games':
      return `${node.name} holds a game installation with its packed assets.`;
    case 'appdata':
      return `${node.name} stores application state and cache data.`;
    case 'aimodels':
      return `${node.name} contains local AI model weights used for inference.`;
    case 'development':
      return `${node.name} contains project sources, dependencies, or build output.`;
    case 'documents':
      return `${node.name} contains documents and reports.`;
    case 'video':
      return `${node.name} contains recorded or exported video.`;
    case 'audio':
      return `${node.name} contains audio recordings or mixes.`;
    case 'images':
      return `${node.name} contains photos or edited images.`;
    case 'archives':
      return `${node.name} contains archives or installers.`;
    case 'applications':
      return `${node.name} contains installed application files.`;
    case 'system':
      return `${node.name} is part of the operating system or driver data.`;
    case 'other':
      return `${node.name} contains miscellaneous files.`;
  }
  return `${node.name} contains files from the current scan.`;
}

const AI_RISK_NOTE: Record<AiVerdict, string> = {
  safe: 'This data is temporary or regenerable, so removing it is low risk.',
  caution: 'It may still be in use, so review it before deleting anything.',
  risky: 'It belongs to the system or an active runtime and should stay in place.',
  unknown: 'There is not enough local context to judge it safely.',
};

function aiSuggestedAction(mode: AiMode, verdict: AiVerdict): string {
  if (mode !== 'delete_advice') return 'Keep it. Revisit this item when you need more space.';
  switch (verdict) {
    case 'safe':
      return 'Safe to delete. This data is recreated when the app needs it again.';
    case 'caution':
      return 'Back it up or move it to another drive before deleting.';
    case 'risky':
      return 'Do not delete it.';
    default:
      return 'Inspect the contents manually before deleting.';
  }
}

function aiAnswerFor(
  node: NodeInfo | null,
  question: string | null,
  mode: AiMode,
  providerName: string,
  providerModel: string | null,
): AiAnswer {
  const model = providerModel ?? DEMO_AI_MODELS[0]?.id ?? 'deepseek-v4.1-flash';

  if (!node) {
    return {
      verdict: 'unknown',
      confidence: 0.32,
      purpose: 'Unknown item',
      explanation:
        'The selected item is no longer part of the current scan, so there is nothing to analyse. Rescan the folder and try again.',
      evidence: ['Node id not present in the demo scan.'],
      suggestedAction: 'Rescan before taking any action.',
      model,
      providerName,
      cached: false,
      localRisk: 'unknown',
    };
  }

  const localRisk = aiLocalRisk(node);
  const label = categoryLabel(node.category);
  const purpose = aiPurpose(node);
  const modified = node.modified ? new Date(node.modified).toLocaleDateString() : 'unknown';
  const scope =
    node.kind === 'dir'
      ? `It is a folder of ${formatBytes(node.size)} across ${node.files.toLocaleString()} files`
      : `It is a single file of ${formatBytes(node.size)}`;
  const questionLine = question ? ` You asked: "${question}".` : '';
  const explanation =
    mode === 'explain'
      ? `${scope}, classified as ${label} and last modified ${modified}. ${AI_RISK_NOTE[localRisk]}${questionLine}`
      : `${scope}. ${AI_RISK_NOTE[localRisk]}${questionLine}`;
  const confidence = localRisk === 'safe' ? 0.91 : localRisk === 'risky' ? 0.87 : 0.79;

  return {
    verdict: localRisk,
    confidence,
    purpose,
    explanation,
    evidence: [
      `Path: ${node.path}`,
      `${node.kind === 'dir' ? 'Folder' : 'File'} size: ${formatBytes(node.size)}${
        node.kind === 'dir' ? ` (${node.files.toLocaleString()} files)` : ''
      }`,
      `Category: ${label}`,
      `Last modified: ${modified}`,
    ],
    suggestedAction: aiSuggestedAction(mode, localRisk),
    model,
    providerName,
    cached: false,
    localRisk,
  };
}

export async function getAiConfig(): Promise<AiConfigPublic> {
  return aiConfigSnapshot();
}

export async function saveAiConfig(input: AiConfigInput): Promise<AiConfigPublic> {
  aiConfig = {
    ...aiConfig,
    enabled: Boolean(input.enabled),
    consent: Boolean(input.consent),
    redactPaths: Boolean(input.redactPaths),
    activeProvider: input.activeProvider,
  };
  return aiConfigSnapshot();
}

export async function saveAiProvider(input: AiProviderInput): Promise<AiConfigPublic> {
  const requestedId = typeof input.id === 'string' ? input.id.trim() : '';
  const id = requestedId || `custom-${Date.now()}`;
  const existing = findAiProvider(id);
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const provider: AiProvider = {
    id,
    name: input.name,
    kind: input.kind,
    baseUrl: input.baseUrl,
    auth: input.auth,
    model: input.model ?? null,
    modelPlan: input.modelPlan ?? null,
    models: existing ? existing.models.map((model) => ({ ...model })) : [],
    isLocal: Boolean(input.isLocal),
    hasKey: apiKey ? true : (existing?.hasKey ?? false),
    keyHint: apiKey ? 'oc_sk_…demo' : (existing?.keyHint ?? null),
  };
  aiConfig = {
    ...aiConfig,
    providers: existing
      ? aiConfig.providers.map((entry) => (entry.id === id ? provider : entry))
      : [...aiConfig.providers, provider],
  };
  return aiConfigSnapshot();
}

export async function deleteAiProvider(providerId: string): Promise<AiConfigPublic> {
  if (aiConfig.providers.length <= 1) return aiConfigSnapshot();
  const providers = aiConfig.providers.filter((provider) => provider.id !== providerId);
  if (providers.length === aiConfig.providers.length) return aiConfigSnapshot();
  const activeProvider =
    aiConfig.activeProvider === providerId
      ? (providers[0]?.id ?? aiConfig.activeProvider)
      : aiConfig.activeProvider;
  aiConfig = { ...aiConfig, providers, activeProvider };
  return aiConfigSnapshot();
}

export async function clearAiKey(providerId: string): Promise<AiConfigPublic> {
  const providers = aiConfig.providers.map((provider) =>
    provider.id === providerId
      ? { ...provider, hasKey: false, keyHint: null, model: null, models: [] }
      : provider,
  );
  aiConfig = {
    ...aiConfig,
    enabled: aiConfig.activeProvider === providerId ? false : aiConfig.enabled,
    providers,
  };
  return aiConfigSnapshot();
}

export async function listAiModels(providerId?: string | null): Promise<AiModel[]> {
  const provider = selectedAiProvider(providerId);
  if (!provider) return [];
  const models = provider.models.length > 0 ? provider.models : generatedAiModels(provider);
  return models.map((model) => ({ ...model }));
}

export async function testAiConnection(providerId?: string | null): Promise<AiTestResult> {
  const started = performance.now();
  await delay(450);
  const provider = selectedAiProvider(providerId);
  return {
    ok: true,
    providerName: provider?.name ?? 'OpenCode',
    model: provider?.model ?? DEMO_AI_MODELS[0]?.id ?? 'deepseek-v4.1-flash',
    latencyMs: Math.max(1, Math.round(performance.now() - started)),
    message: 'Connected',
  };
}

export async function askAi(options: {
  nodeId: number;
  question?: string | null;
  mode: AiMode;
}): Promise<AiAnswer> {
  await delay(500);
  const node = await getNode(options.nodeId);
  const question = options.question?.trim() || null;
  const provider = activeAiProvider();
  return aiAnswerFor(
    node,
    question,
    options.mode,
    provider?.name ?? 'OpenCode',
    provider?.model ?? null,
  );
}

export async function exportSvg(options: {
  focus: number;
  width: number;
  height: number;
  grouping: boolean;
}): Promise<string | null> {
  const result = await getTreemap(options);
  if (!result) return null;
  const width = Math.max(1, Math.floor(options.width));
  const height = Math.max(1, Math.floor(options.height));
  const rects = result.tiles
    .map((tile) => {
      const [x, y, w, h] = tile.rect;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${categoryColorForSvg(tile.category)}" fill-opacity="0.86" stroke="#08090B" stroke-width="1"/>`;
    })
    .join('\n');
  const labels = result.labels
    .map((label) => {
      const [x, y] = label.rect;
      return `<text x="${(x + 7).toFixed(1)}" y="${(y + 15).toFixed(1)}" fill="#ffffff" fill-opacity="0.78" font-family="Inter, sans-serif" font-size="11" font-weight="500">${escapeHtml(label.name)}</text>`;
    })
    .join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect width="${width}" height="${height}" fill="#08090B"/>
${rects}
${labels}
</svg>`;
}

function categoryColorForSvg(category: Category): string {
  const colors: Record<Category, string> = {
    video: '#D96BF0',
    audio: '#F06AA8',
    images: '#F2607A',
    documents: '#F2C94C',
    archives: '#A78BFA',
    development: '#4ADE80',
    applications: '#2DD4BF',
    games: '#F59E0B',
    appdata: '#60A5FA',
    aimodels: '#FB923C',
    system: '#64748B',
    other: '#6B7280',
  };
  return colors[category];
}

/* ------------------------------------------------------------------ */
/* Layout math                                                         */
/* ------------------------------------------------------------------ */

function insetRect(rect: Rect, amount: number): Rect {
  const w = rect.w - amount * 2;
  const h = rect.h - amount * 2;
  return {
    x: rect.x + amount,
    y: rect.y + amount,
    w: Math.max(0, w),
    h: Math.max(0, h),
  };
}

interface AreaItem {
  index: number;
  area: number;
}

function worstRatio(row: AreaItem[], side: number): number {
  if (row.length === 0 || side <= 0) return Number.POSITIVE_INFINITY;
  let sum = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = 0;
  for (const item of row) {
    sum += item.area;
    if (item.area < min) min = item.area;
    if (item.area > max) max = item.area;
  }
  if (sum <= 0 || min <= 0) return Number.POSITIVE_INFINITY;
  const side2 = side * side;
  const sum2 = sum * sum;
  return Math.max((side2 * max) / sum2, sum2 / (side2 * min));
}

function squarify(sizes: number[], x: number, y: number, w: number, h: number): Rect[] {
  const output: Rect[] = sizes.map(() => ({ x, y, w: 0, h: 0 }));
  const total = sizes.reduce((sum, size) => sum + Math.max(0, size), 0);
  if (total <= 0 || w <= 0 || h <= 0) return output;

  const items: AreaItem[] = sizes
    .map((size, index) => ({ index, area: (Math.max(0, size) / total) * w * h }))
    .filter((item) => item.area > 0)
    .sort((a, b) => b.area - a.area);

  if (items.length === 0) return output;

  let rx = x;
  let ry = y;
  let rw = w;
  let rh = h;
  let row: AreaItem[] = [];

  const flush = (): void => {
    if (row.length === 0) return;
    const rowArea = row.reduce((sum, item) => sum + item.area, 0);
    if (rw >= rh) {
      const stripW = rowArea / Math.max(rh, 0.0001);
      let cursorY = ry;
      for (const item of row) {
        const tileH = item.area / Math.max(stripW, 0.0001);
        output[item.index] = { x: rx, y: cursorY, w: stripW, h: tileH };
        cursorY += tileH;
      }
      rx += stripW;
      rw = Math.max(0, rw - stripW);
    } else {
      const stripH = rowArea / Math.max(rw, 0.0001);
      let cursorX = rx;
      for (const item of row) {
        const tileW = item.area / Math.max(stripH, 0.0001);
        output[item.index] = { x: cursorX, y: ry, w: tileW, h: stripH };
        cursorX += tileW;
      }
      ry += stripH;
      rh = Math.max(0, rh - stripH);
    }
    row = [];
  };

  for (const item of items) {
    if (row.length === 0) {
      row.push(item);
      continue;
    }
    const side = Math.min(rw, rh);
    const current = worstRatio(row, side);
    const next = worstRatio([...row, item], side);
    if (next <= current + 0.000001) row.push(item);
    else {
      flush();
      row.push(item);
    }
  }
  flush();

  return output;
}

/* ------------------------------------------------------------------ */
/* Test / debugging helpers (not part of the public API)               */
/* ------------------------------------------------------------------ */

export function __debugOverview(): { totalGB: number; categories: { label: string; gb: number }[] } | null {
  if (!dataset) return null;
  const overview = buildOverview(dataset);
  return {
    totalGB: overview.summary.totalBytes / GB,
    categories: overview.categories.map((category) => ({
      label: categoryLabel(category.category),
      gb: category.bytes / GB,
    })),
  };
}

export function __debugGroups(): { name: string; kind: GroupKind; size: string }[] {
  const ds = ensureDataset();
  return ds.groups.map((group) => ({
    name: group.name,
    kind: group.kind,
    size: formatBytes(group.size),
  }));
}

export function __debugGroupLabel(kind: GroupKind): string {
  return groupMeta(kind).label;
}

export const __categoryOrder = CATEGORY_ORDER;
export const __diskTotal = DISK_TOTAL;
