//! Duplicate detection.
//!
//! Candidates come from a finished scan, so the filesystem is not walked again.
//! Files are grouped by size first, then by a cheap head/tail hash, and only the
//! survivors get a full BLAKE3 hash. Files with the same size and hash are
//! duplicates; hard links are collapsed because deleting them frees no space.

use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::UNIX_EPOCH;

use serde::Serialize;

use crate::model::{NodeId, Tree};

use rayon::prelude::*;

pub const DEFAULT_MIN_SIZE: u64 = 1 << 20;
const PARTIAL_BYTES: u64 = 64 * 1024;
const CHUNK_BYTES: usize = 1 << 20;
const MAX_GROUPS: usize = 5_000;

#[derive(Debug, Clone)]
pub struct Candidate {
    pub node: NodeId,
    pub path: PathBuf,
    pub size: u64,
    pub modified: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateFile {
    pub node: NodeId,
    pub path: String,
    pub size: u64,
    pub modified: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    pub size: u64,
    /// Bytes freed by keeping a single copy.
    pub wasted: u64,
    pub files: Vec<DuplicateFile>,
}

#[derive(Debug, Default)]
pub struct DedupProgress {
    pub files: AtomicU64,
    pub total_files: AtomicU64,
    pub bytes: AtomicU64,
    pub total_bytes: AtomicU64,
    pub groups: AtomicU64,
    pub errors: AtomicU64,
    pub cancel: AtomicBool,
}

impl DedupProgress {
    pub fn cancel(&self) {
        self.cancel.store(true, Ordering::SeqCst);
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancel.load(Ordering::SeqCst)
    }
}

/// Files at least `min_size` bytes that are worth hashing.
pub fn collect_candidates(
    tree: &Tree,
    min_size: u64,
    skip: &dyn Fn(&Path) -> bool,
) -> Vec<Candidate> {
    let mut candidates = Vec::new();
    for id in 0..tree.nodes().len() {
        let id = id as NodeId;
        let Some(node) = tree.node(id) else { continue };
        if node.deleted || node.is_dir() || node.size < min_size || node.size == 0 {
            continue;
        }
        let path = tree.path(id);
        if skip(&path) {
            continue;
        }
        candidates.push(Candidate {
            node: id,
            path,
            size: node.size,
            modified: node.modified.and_then(millis),
        });
    }
    candidates
}

/// Group equal files. Cancellation returns the groups found so far; the caller
/// decides whether to keep them.
pub fn find_duplicates(
    candidates: Vec<Candidate>,
    threads: usize,
    progress: &DedupProgress,
) -> Vec<DuplicateGroup> {
    progress
        .total_files
        .store(candidates.len() as u64, Ordering::Relaxed);
    progress.total_bytes.store(
        candidates.iter().map(|candidate| candidate.size).sum(),
        Ordering::Relaxed,
    );

    let mut by_size: HashMap<u64, Vec<Candidate>> = HashMap::new();
    for candidate in candidates {
        by_size.entry(candidate.size).or_default().push(candidate);
    }
    let buckets: Vec<Vec<Candidate>> = by_size
        .into_values()
        .filter(|bucket| bucket.len() > 1)
        .collect();
    if buckets.is_empty() {
        return Vec::new();
    }

    let threads = threads.clamp(1, 8);
    let mut groups = match rayon::ThreadPoolBuilder::new().num_threads(threads).build() {
        Ok(pool) => pool.install(|| {
            buckets
                .into_par_iter()
                .flat_map_iter(|bucket| process_bucket(bucket, progress))
                .collect::<Vec<DuplicateGroup>>()
        }),
        Err(_) => buckets
            .into_par_iter()
            .flat_map_iter(|bucket| process_bucket(bucket, progress))
            .collect::<Vec<DuplicateGroup>>(),
    };

    groups.sort_by(|a, b| b.wasted.cmp(&a.wasted).then_with(|| a.size.cmp(&b.size)));
    groups.truncate(MAX_GROUPS);
    progress
        .groups
        .store(groups.len() as u64, Ordering::Relaxed);
    groups
}

fn process_bucket(bucket: Vec<Candidate>, progress: &DedupProgress) -> Vec<DuplicateGroup> {
    if progress.is_cancelled() {
        return Vec::new();
    }

    // Hard links point at the same file: keeping one of the paths frees nothing.
    let mut seen = HashSet::new();
    let mut unique = Vec::new();
    for candidate in bucket {
        let repeated_link = match file_identity(&candidate.path) {
            Some(identity) => !seen.insert(identity),
            None => false,
        };
        if repeated_link {
            progress.files.fetch_add(1, Ordering::Relaxed);
            progress.bytes.fetch_add(candidate.size, Ordering::Relaxed);
        } else {
            unique.push(candidate);
        }
    }
    if unique.len() < 2 {
        return Vec::new();
    }

    let mut by_partial: HashMap<[u8; 32], Vec<Candidate>> = HashMap::new();
    for candidate in unique {
        if progress.is_cancelled() {
            return Vec::new();
        }
        let size = candidate.size;
        match partial_hash(&candidate.path, candidate.size) {
            Some(hash) => by_partial.entry(hash).or_default().push(candidate),
            None => {
                progress.errors.fetch_add(1, Ordering::Relaxed);
            }
        }
        progress.files.fetch_add(1, Ordering::Relaxed);
        progress.bytes.fetch_add(size, Ordering::Relaxed);
    }

    let mut groups = Vec::new();
    for (_, same_size) in by_partial {
        if same_size.len() < 2 {
            continue;
        }
        let size = same_size[0].size;
        let mut by_full: HashMap<[u8; 32], Vec<Candidate>> = HashMap::new();
        for candidate in same_size {
            if progress.is_cancelled() {
                return groups;
            }
            match full_hash(&candidate.path, size, progress) {
                Some(hash) => by_full.entry(hash).or_default().push(candidate),
                None => {
                    progress.errors.fetch_add(1, Ordering::Relaxed);
                }
            }
        }
        for (_, files) in by_full {
            if files.len() < 2 {
                continue;
            }
            let wasted = size.saturating_mul(files.len() as u64 - 1);
            groups.push(DuplicateGroup {
                size,
                wasted,
                files: files
                    .into_iter()
                    .map(|candidate| DuplicateFile {
                        node: candidate.node,
                        path: candidate.path.to_string_lossy().into_owned(),
                        size: candidate.size,
                        modified: candidate.modified,
                    })
                    .collect(),
            });
        }
    }
    groups
}

fn partial_hash(path: &Path, size: u64) -> Option<[u8; 32]> {
    let mut file = File::open(path).ok()?;
    if file.metadata().ok()?.len() != size {
        return None;
    }
    let mut buffer = vec![0u8; PARTIAL_BYTES as usize];
    let first = size.min(PARTIAL_BYTES) as usize;
    file.read_exact(&mut buffer[..first]).ok()?;
    let mut hasher = blake3::Hasher::new();
    hasher.update(&buffer[..first]);

    if size > PARTIAL_BYTES * 2 {
        file.seek(SeekFrom::Start(size - PARTIAL_BYTES)).ok()?;
        file.read_exact(&mut buffer).ok()?;
        hasher.update(&buffer);
    }
    Some(*hasher.finalize().as_bytes())
}

fn full_hash(path: &Path, size: u64, progress: &DedupProgress) -> Option<[u8; 32]> {
    let mut file = File::open(path).ok()?;
    if file.metadata().ok()?.len() != size {
        return None;
    }
    let mut hasher = blake3::Hasher::new();
    let mut buffer = vec![0u8; CHUNK_BYTES];
    let mut remaining = size;
    while remaining > 0 {
        if progress.is_cancelled() {
            return None;
        }
        let want = remaining.min(buffer.len() as u64) as usize;
        file.read_exact(&mut buffer[..want]).ok()?;
        hasher.update(&buffer[..want]);
        remaining -= want as u64;
    }
    if file.metadata().ok()?.len() != size {
        return None;
    }
    Some(*hasher.finalize().as_bytes())
}

fn millis(time: std::time::SystemTime) -> Option<u64> {
    time.duration_since(UNIX_EPOCH)
        .ok()
        .map(|duration| duration.as_millis() as u64)
}

#[cfg(windows)]
fn file_identity(path: &Path) -> Option<(u64, u64)> {
    use std::os::windows::io::AsRawHandle;

    use windows_sys::Win32::Storage::FileSystem::{
        GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
    };

    let file = File::open(path).ok()?;
    let mut info: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
    let ok = unsafe { GetFileInformationByHandle(file.as_raw_handle() as _, &mut info) };
    if ok == 0 {
        return None;
    }
    let index = (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow);
    Some((u64::from(info.dwVolumeSerialNumber), index))
}

#[cfg(not(windows))]
fn file_identity(_path: &Path) -> Option<(u64, u64)> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::category::Category;

    fn tree_with_files(dir: &Path, files: &[(&str, u64)]) -> Tree {
        let mut tree = Tree::new("root", dir.to_str().unwrap());
        for (name, size) in files {
            tree.push_file(0, name, *size, None, Category::Other)
                .unwrap();
        }
        tree.finalize();
        tree
    }

    fn write(dir: &Path, name: &str, bytes: &[u8]) {
        std::fs::write(dir.join(name), bytes).unwrap();
    }

    #[test]
    fn finds_identical_files_and_ignores_different_ones() {
        let dir = tempfile::tempdir().unwrap();
        let content = vec![7u8; 2048];
        write(dir.path(), "a.bin", &content);
        write(dir.path(), "b.bin", &content);
        write(dir.path(), "c.bin", &vec![8u8; 2048]);
        let tree = tree_with_files(
            dir.path(),
            &[("a.bin", 2048), ("b.bin", 2048), ("c.bin", 2048)],
        );
        let candidates = collect_candidates(&tree, 1, &|_| false);
        let progress = DedupProgress::default();
        let groups = find_duplicates(candidates, 2, &progress);
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].size, 2048);
        assert_eq!(groups[0].wasted, 2048);
        assert_eq!(groups[0].files.len(), 2);
    }

    #[test]
    fn ignores_files_below_the_minimum() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), "small.bin", b"same");
        write(dir.path(), "other.bin", b"same");
        let tree = tree_with_files(dir.path(), &[("small.bin", 4), ("other.bin", 4)]);
        let candidates = collect_candidates(&tree, 1 << 20, &|_| false);
        assert!(candidates.is_empty());
    }

    #[test]
    fn skips_files_rejected_by_the_caller() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), "a.bin", &[1u8; 512]);
        write(dir.path(), "b.bin", &[1u8; 512]);
        let tree = tree_with_files(dir.path(), &[("a.bin", 512), ("b.bin", 512)]);
        let candidates = collect_candidates(&tree, 1, &|path| {
            path.file_name().is_some_and(|name| name == "a.bin")
        });
        assert_eq!(candidates.len(), 1);
    }

    #[test]
    fn cancellation_stops_the_work() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), "a.bin", &[1u8; 1024]);
        write(dir.path(), "b.bin", &[1u8; 1024]);
        let tree = tree_with_files(dir.path(), &[("a.bin", 1024), ("b.bin", 1024)]);
        let candidates = collect_candidates(&tree, 1, &|_| false);
        let progress = DedupProgress::default();
        progress.cancel();
        let groups = find_duplicates(candidates, 1, &progress);
        assert!(groups.is_empty());
    }

    #[cfg(windows)]
    #[test]
    fn hard_links_are_not_reported_as_duplicates() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), "a.bin", &[3u8; 4096]);
        std::fs::hard_link(dir.path().join("a.bin"), dir.path().join("link.bin")).unwrap();
        let tree = tree_with_files(dir.path(), &[("a.bin", 4096), ("link.bin", 4096)]);
        let candidates = collect_candidates(&tree, 1, &|_| false);
        let progress = DedupProgress::default();
        let groups = find_duplicates(candidates, 1, &progress);
        assert!(groups.is_empty());
    }
}
