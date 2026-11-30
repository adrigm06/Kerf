//! Snapshot persistence.
//!
//! The last scan can be restored instantly instead of walking the filesystem
//! again. The tree is serialized with bincode and compressed with zstd; writes
//! are atomic (temporary file + rename).

use std::path::{Path, PathBuf};

use crate::model::Tree;

const SNAPSHOT_VERSION: u32 = 1;

/// Root directory for snapshots.
pub fn data_dir() -> PathBuf {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("APPDATA").map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from("."))
        .join("DiskManager")
}

/// Stable, filesystem-safe snapshot path for a scan root.
pub fn snapshot_path(root: &str) -> PathBuf {
    let normalized = root.to_ascii_lowercase();
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in normalized.bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    let safe: String = normalized
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .take(48)
        .collect();
    data_dir()
        .join("snapshots")
        .join(format!("{safe}-{hash:016x}.bin"))
}

/// Save a tree to its stable path.
pub fn save(tree: &Tree) -> Result<PathBuf, String> {
    let path = snapshot_path(tree.root_path());
    save_to(tree, &path)?;
    Ok(path)
}

/// Save a tree to an explicit path.
pub fn save_to(tree: &Tree, path: &Path) -> Result<(), String> {
    let saved_at_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let encoded = bincode::serialize(&(SNAPSHOT_VERSION, saved_at_ms, tree))
        .map_err(|e| e.to_string())?;
    let compressed = zstd::encode_all(encoded.as_slice(), 3).map_err(|e| e.to_string())?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let temp = path.with_extension("tmp");
    std::fs::write(&temp, compressed).map_err(|e| e.to_string())?;
    std::fs::rename(&temp, path).map_err(|e| e.to_string())?;
    Ok(())
}

/// Load a tree from an explicit path.
pub fn load_from(path: &Path) -> Result<Tree, String> {
    let compressed = std::fs::read(path).map_err(|e| e.to_string())?;
    let decoded = zstd::decode_all(compressed.as_slice()).map_err(|e| e.to_string())?;
    let (version, _saved_at_ms, tree): (u32, u64, Tree) =
        bincode::deserialize(&decoded).map_err(|e| e.to_string())?;
    if version != SNAPSHOT_VERSION {
        return Err(format!("snapshot version {version} is not supported"));
    }
    Ok(tree)
}

/// Load the snapshot for a root, if it exists and is valid.
pub fn load_for(root: &str) -> Option<Tree> {
    let path = snapshot_path(root);
    if !path.exists() {
        return None;
    }
    match load_from(&path) {
        Ok(tree) => Some(tree),
        Err(_) => {
            let _ = std::fs::remove_file(&path);
            None
        }
    }
}

/// Remove the snapshot for a root (used when a write fails).
pub fn invalidate(root: &str) {
    let path = snapshot_path(root);
    let _ = std::fs::remove_file(path);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::category::Category;

    fn tree() -> Tree {
        let mut tree = Tree::new("root", "C:\\root");
        let a = tree.push_dir(0, "a", "C:\\root\\a", None).unwrap();
        tree.push_file(a, "file.bin", 1234, None, Category::Other)
            .unwrap();
        tree.finalize();
        tree
    }

    #[test]
    fn snapshot_paths_are_stable_and_sanitized() {
        let a = snapshot_path("C:\\Users\\Adri");
        let b = snapshot_path("c:\\users\\adri");
        assert_eq!(a, b);
        assert!(a.to_string_lossy().ends_with(".bin"));
        assert!(!a.to_string_lossy().contains(' '));
    }

    #[test]
    fn roundtrip_keeps_the_tree() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("snapshot.bin");
        let source = tree();
        save_to(&source, &path).unwrap();
        let loaded = load_from(&path).unwrap();
        assert_eq!(loaded.total_bytes(), 1234);
        assert_eq!(loaded.total_files(), 1);
        assert_eq!(loaded.root_path(), "C:\\root");
        assert_eq!(loaded.node(loaded.root()).unwrap().children.len(), 1);
    }
}
