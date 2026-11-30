//! Parallel directory scanner.
//!
//! Breadth-first levels are scanned with Rayon. I/O happens in worker threads with
//! no shared mutation; the coordinator appends nodes to the arena and queues the next
//! level. This keeps ids stable, avoids lock contention and makes cancellation cheap.
//!
//! Reparse points (junctions, symlinks) are skipped: following them can loop forever
//! and double-count bytes.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use rayon::prelude::*;
use rayon::ThreadPoolBuilder;
use serde::Serialize;
use thiserror::Error;

use crate::category::{classify_file, context_for_dir, PathContext};
use crate::model::{NodeId, SizeMeasure, Tree, TreeError};
use crate::rules::CompiledRules;

#[derive(Debug, Clone)]
pub struct ScanOptions {
    /// 0 = automatic (half the logical CPUs, clamped to 1..=32).
    pub threads: usize,
    /// Below-normal thread priority plus a light sleep every few directories.
    pub gentle: bool,
    /// User category/group/protection rules, compiled once per scan.
    pub rules: Arc<CompiledRules>,
    /// Logical bytes or allocated/compressed bytes.
    pub measure: SizeMeasure,
    /// Count a hard-linked file once.
    pub dedupe_hardlinks: bool,
    /// Files at or above this size ask Windows for their allocated size.
    pub compressed_threshold: u64,
}

impl Default for ScanOptions {
    fn default() -> Self {
        Self {
            threads: 0,
            gentle: false,
            rules: Arc::new(CompiledRules::default()),
            measure: SizeMeasure::Logical,
            dedupe_hardlinks: true,
            compressed_threshold: 1024 * 1024,
        }
    }
}

#[derive(Debug, Error)]
pub enum ScanError {
    #[error("path does not exist: {0}")]
    NotFound(String),
    #[error("not a directory: {0}")]
    NotADirectory(String),
    #[error("cannot read the scan root: {0}")]
    RootUnreadable(String),
    #[error("scan cancelled")]
    Cancelled,
    #[error("tree error: {0}")]
    Tree(#[from] TreeError),
    #[error("worker pool error: {0}")]
    Pool(String),
}

#[derive(Debug)]
pub struct ScanProgress {
    pub files: AtomicU64,
    pub dirs: AtomicU64,
    pub bytes: AtomicU64,
    pub errors: AtomicU64,
    pub skipped: AtomicU64,
    pub current: Mutex<String>,
    pub cancel: AtomicBool,
    pub started: Instant,
}

impl Default for ScanProgress {
    fn default() -> Self {
        Self {
            files: AtomicU64::new(0),
            dirs: AtomicU64::new(0),
            bytes: AtomicU64::new(0),
            errors: AtomicU64::new(0),
            skipped: AtomicU64::new(0),
            current: Mutex::new(String::new()),
            cancel: AtomicBool::new(false),
            started: Instant::now(),
        }
    }
}

impl ScanProgress {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn cancel(&self) {
        self.cancel.store(true, Ordering::Relaxed);
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }

    pub fn snapshot(&self) -> ProgressSnapshot {
        ProgressSnapshot {
            files: self.files.load(Ordering::Relaxed),
            dirs: self.dirs.load(Ordering::Relaxed),
            bytes: self.bytes.load(Ordering::Relaxed),
            errors: self.errors.load(Ordering::Relaxed),
            skipped: self.skipped.load(Ordering::Relaxed),
            current_path: self
                .current
                .try_lock()
                .map(|p| p.clone())
                .unwrap_or_default(),
            elapsed_ms: self.started.elapsed().as_millis() as u64,
            cancelled: self.is_cancelled(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressSnapshot {
    pub files: u64,
    pub dirs: u64,
    pub bytes: u64,
    pub errors: u64,
    pub skipped: u64,
    pub current_path: String,
    pub elapsed_ms: u64,
    pub cancelled: bool,
}

struct EntryInfo {
    name: String,
    is_dir: bool,
    size: u64,
    modified: Option<SystemTime>,
}

struct DirScan {
    id: NodeId,
    path: PathBuf,
    context: PathContext,
    rule_category: Option<crate::category::Category>,
    entries: Vec<EntryInfo>,
}

struct ScanRuntime<'a> {
    opts: &'a ScanOptions,
    cluster: u64,
    hardlinks: &'a Mutex<HashSet<(u32, u64)>>,
}

/// Scan `root` into a finalized `Tree`.
pub fn scan(
    root: &Path,
    opts: &ScanOptions,
    progress: Arc<ScanProgress>,
) -> Result<Tree, ScanError> {
    let root = absolute(root)?;
    let meta =
        fs::metadata(&root).map_err(|e| ScanError::RootUnreadable(format!("{root:?}: {e}")))?;
    if !meta.is_dir() {
        return Err(ScanError::NotADirectory(
            root.to_string_lossy().into_owned(),
        ));
    }

    let root_name = root
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| {
            root.to_string_lossy()
                .trim_end_matches(['\\', '/'])
                .to_string()
        });
    let root_path = root.to_string_lossy().into_owned();
    let mut tree = Tree::new(&root_name, &root_path);
    let _ = meta.modified();

    let threads = resolve_threads(opts.threads);
    let pool = ThreadPoolBuilder::new()
        .num_threads(threads)
        .thread_name(|i| format!("disk-scan-{i}"))
        .start_handler(|_| lower_thread_priority())
        .build()
        .map_err(|e: rayon::ThreadPoolBuildError| ScanError::Pool(e.to_string()))?;

    #[cfg(windows)]
    let cluster = if opts.measure == SizeMeasure::Allocated {
        crate::scan_win::cluster_size(&root)
    } else {
        0
    };
    #[cfg(not(windows))]
    let cluster = 0u64;
    let hardlinks = Mutex::new(HashSet::new());
    let runtime = ScanRuntime {
        opts,
        cluster,
        hardlinks: &hardlinks,
    };

    let mut frontier: Vec<(NodeId, PathBuf)> = vec![(tree.root(), root.clone())];

    while !frontier.is_empty() {
        if progress.is_cancelled() {
            return Err(ScanError::Cancelled);
        }

        let results: Vec<DirScan> = pool.install(|| {
            frontier
                .par_iter()
                .map(|(id, path)| scan_dir(*id, path, &progress, &runtime))
                .collect()
        });

        let mut next: Vec<(NodeId, PathBuf)> = Vec::with_capacity(results.len());
        for result in results {
            let context = result.context;
            for entry in result.entries {
                if entry.is_dir {
                    let child_path = result.path.join(&entry.name);
                    let path_str = child_path.to_string_lossy().into_owned();
                    let id = tree.push_dir(result.id, &entry.name, &path_str, entry.modified)?;
                    next.push((id, child_path));
                } else {
                    let category = result
                        .rule_category
                        .or_else(|| opts.rules.category_for_file(&entry.name))
                        .unwrap_or_else(|| classify_file(&entry.name, context));
                    tree.push_file(result.id, &entry.name, entry.size, entry.modified, category)?;
                }
            }
        }
        frontier = next;
    }

    tree.finalize();
    tree.elapsed_ms = progress.started.elapsed().as_millis() as u64;
    tree.scanned_at = SystemTime::now();
    tree.measure = opts.measure;
    tree.errors = progress.errors.load(Ordering::Relaxed);
    tree.skipped = progress.skipped.load(Ordering::Relaxed);
    Ok(tree)
}

fn absolute(path: &Path) -> Result<PathBuf, ScanError> {
    if path.is_absolute() {
        Ok(path.to_path_buf())
    } else {
        std::env::current_dir()
            .map(|cwd| cwd.join(path))
            .map_err(|e| ScanError::RootUnreadable(e.to_string()))
    }
}

fn scan_dir(
    id: NodeId,
    path: &Path,
    progress: &ScanProgress,
    runtime: &ScanRuntime<'_>,
) -> DirScan {
    let lower = path.to_string_lossy().to_lowercase();
    let context = context_for_dir(&lower);
    let rule_category = runtime.opts.rules.category_for_dir(path);
    let entries = read_dir_entries(path, progress, runtime);

    progress.dirs.fetch_add(1, Ordering::Relaxed);
    if let Ok(mut current) = progress.current.try_lock() {
        current.clear();
        current.push_str(&path.to_string_lossy());
    }

    if runtime.opts.gentle {
        let n = progress.dirs.load(Ordering::Relaxed);
        if n.is_multiple_of(128) {
            std::thread::sleep(Duration::from_millis(1));
        }
    }

    DirScan {
        id,
        path: path.to_path_buf(),
        context,
        rule_category,
        entries,
    }
}

/// Windows fast path: one `FindFirstFileExW` call per directory, no metadata
/// syscall per file.
#[cfg(windows)]
fn read_dir_entries(
    path: &Path,
    progress: &ScanProgress,
    runtime: &ScanRuntime<'_>,
) -> Vec<EntryInfo> {
    match crate::scan_win::list_directory(path) {
        Ok(raw) => {
            let mut entries = Vec::with_capacity(raw.len());
            for item in raw {
                if progress.is_cancelled() {
                    break;
                }
                if item.is_reparse {
                    progress.skipped.fetch_add(1, Ordering::Relaxed);
                    continue;
                }
                if !item.is_dir {
                    let full_path = path.join(&item.name);
                    let mut size = match runtime.opts.measure {
                        SizeMeasure::Logical => item.size,
                        SizeMeasure::Allocated => {
                            if item.size == 0 {
                                0
                            } else if item.logical_size >= runtime.opts.compressed_threshold {
                                crate::scan_win::compressed_file_size(&full_path).unwrap_or_else(
                                    || {
                                        crate::scan_win::round_up(
                                            item.logical_size,
                                            runtime.cluster,
                                        )
                                    },
                                )
                            } else {
                                crate::scan_win::round_up(item.logical_size, runtime.cluster)
                            }
                        }
                    };
                    if runtime.opts.dedupe_hardlinks && item.logical_size >= 8 * 1024 * 1024 {
                        if let Some(identity) = crate::scan_win::file_identity(&full_path) {
                            if identity.links > 1 {
                                let mut seen = runtime
                                    .hardlinks
                                    .lock()
                                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                                if !seen.insert((identity.volume, identity.index)) {
                                    size = 0;
                                }
                            }
                        }
                    }
                    progress.files.fetch_add(1, Ordering::Relaxed);
                    progress.bytes.fetch_add(size, Ordering::Relaxed);
                    entries.push(EntryInfo {
                        name: item.name,
                        is_dir: false,
                        size,
                        modified: item.modified,
                    });
                } else {
                    entries.push(EntryInfo {
                        name: item.name,
                        is_dir: true,
                        size: 0,
                        modified: item.modified,
                    });
                }
            }
            entries
        }
        Err(_) => {
            progress.errors.fetch_add(1, Ordering::Relaxed);
            Vec::new()
        }
    }
}

#[cfg(not(windows))]
fn read_dir_entries(
    path: &Path,
    progress: &ScanProgress,
    runtime: &ScanRuntime<'_>,
) -> Vec<EntryInfo> {
    let mut entries = Vec::new();
    match fs::read_dir(path) {
        Ok(iter) => {
            for entry in iter {
                if progress.is_cancelled() {
                    break;
                }
                let entry = match entry {
                    Ok(e) => e,
                    Err(_) => {
                        progress.errors.fetch_add(1, Ordering::Relaxed);
                        continue;
                    }
                };
                let meta = match entry.metadata() {
                    Ok(m) => m,
                    Err(_) => {
                        progress.errors.fetch_add(1, Ordering::Relaxed);
                        continue;
                    }
                };
                if is_reparse_point(&meta) {
                    progress.skipped.fetch_add(1, Ordering::Relaxed);
                    continue;
                }
                let name = entry.file_name().to_string_lossy().into_owned();
                let is_dir = meta.is_dir();
                let size = if is_dir {
                    0
                } else if runtime.opts.measure == SizeMeasure::Allocated {
                    round_up_portable(meta.len(), 4096)
                } else {
                    meta.len()
                };
                let modified = meta.modified().ok();
                if !is_dir {
                    progress.files.fetch_add(1, Ordering::Relaxed);
                    progress.bytes.fetch_add(size, Ordering::Relaxed);
                }
                entries.push(EntryInfo {
                    name,
                    is_dir,
                    size,
                    modified,
                });
            }
        }
        Err(_) => {
            progress.errors.fetch_add(1, Ordering::Relaxed);
        }
    }
    entries
}

#[cfg(not(windows))]
fn round_up_portable(value: u64, cluster: u64) -> u64 {
    if value == 0 || cluster == 0 {
        return 0;
    }
    value.div_ceil(cluster).saturating_mul(cluster)
}

pub fn resolve_threads(requested: usize) -> usize {
    if requested > 0 {
        return requested.clamp(1, 32);
    }
    let logical = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);
    (logical / 2).clamp(1, 32)
}

#[cfg(windows)]
fn lower_thread_priority() {
    use windows::Win32::System::Threading::{
        GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL,
    };
    unsafe {
        let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    }
}

#[cfg(not(windows))]
fn lower_thread_priority() {}

#[cfg(not(windows))]
fn is_reparse_point(meta: &fs::Metadata) -> bool {
    meta.file_type().is_symlink()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::category::Category;
    use std::io::Write;

    fn fixture() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("docs")).unwrap();
        fs::create_dir_all(root.join("media")).unwrap();
        fs::write(root.join("docs/report.pdf"), vec![0u8; 1000]).unwrap();
        fs::write(root.join("docs/notes.txt"), vec![0u8; 500]).unwrap();
        fs::write(root.join("media/clip.mp4"), vec![0u8; 4000]).unwrap();
        let mut big = fs::File::create(root.join("archive.zip")).unwrap();
        big.write_all(&vec![0u8; 2500]).unwrap();
        dir
    }

    #[test]
    fn scans_and_aggregates() {
        let dir = fixture();
        let progress = Arc::new(ScanProgress::new());
        let tree = scan(dir.path(), &ScanOptions::default(), progress).unwrap();
        assert_eq!(tree.total_files(), 4);
        assert_eq!(tree.total_dirs(), 2);
        assert_eq!(tree.total_bytes(), 8000);
        assert_eq!(tree.errors, 0);
        let stats = tree.category_stats();
        let find = |c: Category| stats.iter().find(|s| s.category == c).unwrap().bytes;
        assert_eq!(find(Category::Documents), 1500);
        assert_eq!(find(Category::Video), 4000);
        assert_eq!(find(Category::Archives), 2500);
    }

    #[test]
    fn rejects_files_as_roots() {
        let dir = fixture();
        let file = dir.path().join("archive.zip");
        let err = scan(
            &file,
            &ScanOptions::default(),
            Arc::new(ScanProgress::new()),
        )
        .unwrap_err();
        assert!(matches!(err, ScanError::NotADirectory(_)));
    }

    #[test]
    fn thread_resolution_is_bounded() {
        assert_eq!(resolve_threads(1), 1);
        assert_eq!(resolve_threads(99), 32);
        assert!(resolve_threads(0) >= 1);
    }

    #[test]
    fn progress_snapshot_is_consistent() {
        let p = ScanProgress::new();
        p.files.fetch_add(10, Ordering::Relaxed);
        p.bytes.fetch_add(1234, Ordering::Relaxed);
        let snap = p.snapshot();
        assert_eq!(snap.files, 10);
        assert_eq!(snap.bytes, 1234);
        assert!(!snap.cancelled);
    }

    #[test]
    fn allocated_mode_rounds_to_clusters() {
        let dir = fixture();
        #[cfg(windows)]
        let cluster = crate::scan_win::cluster_size(dir.path());
        #[cfg(not(windows))]
        let cluster = 4096u64;
        let opts = ScanOptions {
            measure: SizeMeasure::Allocated,
            dedupe_hardlinks: false,
            ..ScanOptions::default()
        };
        let tree = scan(dir.path(), &opts, Arc::new(ScanProgress::new())).unwrap();
        assert_eq!(tree.measure, SizeMeasure::Allocated);
        assert_eq!(tree.total_bytes() % cluster, 0);
        assert!(tree.total_bytes() >= 8000);
    }

    #[test]
    fn hard_links_are_counted_once() {
        let dir = tempfile::tempdir().unwrap();
        let original = dir.path().join("original.bin");
        let file = fs::File::create(&original).unwrap();
        file.set_len(9 * 1024 * 1024).unwrap();
        drop(file);
        if fs::hard_link(&original, dir.path().join("duplicate.bin")).is_err() {
            return; // filesystem without hard-link support
        }
        let opts = ScanOptions {
            measure: SizeMeasure::Logical,
            dedupe_hardlinks: true,
            ..ScanOptions::default()
        };
        let tree = scan(dir.path(), &opts, Arc::new(ScanProgress::new())).unwrap();
        assert_eq!(tree.total_files(), 2);
        assert_eq!(tree.total_bytes(), 9 * 1024 * 1024);
    }
}
