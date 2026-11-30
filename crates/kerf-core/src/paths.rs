//! Application data directories.
//!
//! The app used to be called Disk Manager. [`migrate_legacy_dirs`] moves the
//! legacy `DiskManager` directories to `Kerf` in place once, so existing
//! settings, rules, snapshots and the actions log survive the rename. If the
//! move fails (for example because an old instance still holds a file open)
//! [`data_dir`] keeps reading the legacy directory and the migration is retried
//! on the next run.

use std::path::{Path, PathBuf};

/// Directory name used by the app.
pub const APP_DIR: &str = "Kerf";

/// Directory name used before the rename.
pub const LEGACY_APP_DIR: &str = "DiskManager";

fn env_base(var: &str) -> Option<PathBuf> {
    std::env::var_os(var).map(PathBuf::from)
}

/// Base directory for `APPDATA` or `LOCALAPPDATA`, falling back to the other
/// one so a stripped environment still resolves to a writable location.
pub fn base_dir(var: &str) -> PathBuf {
    let fallback = if var == "APPDATA" {
        "LOCALAPPDATA"
    } else {
        "APPDATA"
    };
    env_base(var)
        .or_else(|| env_base(fallback))
        .unwrap_or_else(|| PathBuf::from("."))
}

/// App data directory for `APPDATA` or `LOCALAPPDATA`, without creating it.
pub fn data_dir(var: &str) -> PathBuf {
    data_dir_in(&base_dir(var))
}

/// Migrates the legacy `DiskManager` directories to `Kerf` in place.
pub fn migrate_legacy_dirs() {
    for var in ["APPDATA", "LOCALAPPDATA"] {
        migrate_in(&base_dir(var));
    }
}

fn data_dir_in(base: &Path) -> PathBuf {
    let current = base.join(APP_DIR);
    if current.is_dir() {
        return current;
    }
    let legacy = base.join(LEGACY_APP_DIR);
    if legacy.is_dir() {
        return legacy;
    }
    current
}

fn migrate_in(base: &Path) {
    let current = base.join(APP_DIR);
    let legacy = base.join(LEGACY_APP_DIR);
    if !current.exists() && legacy.is_dir() {
        let _ = std::fs::rename(&legacy, &current);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_the_legacy_directory() {
        let dir = tempfile::tempdir().unwrap();
        let legacy = dir.path().join(LEGACY_APP_DIR);
        std::fs::create_dir_all(&legacy).unwrap();
        std::fs::write(legacy.join("settings.json"), b"{}").unwrap();

        migrate_in(dir.path());

        let current = dir.path().join(APP_DIR);
        assert!(current.join("settings.json").exists());
        assert!(!legacy.exists());
        assert_eq!(data_dir_in(dir.path()), current);
    }

    #[test]
    fn keeps_an_existing_directory_and_leaves_the_legacy_one_alone() {
        let dir = tempfile::tempdir().unwrap();
        let current = dir.path().join(APP_DIR);
        let legacy = dir.path().join(LEGACY_APP_DIR);
        std::fs::create_dir_all(&current).unwrap();
        std::fs::create_dir_all(&legacy).unwrap();

        migrate_in(dir.path());

        assert_eq!(data_dir_in(dir.path()), current);
        assert!(legacy.exists());
    }

    #[test]
    fn falls_back_to_the_legacy_directory_when_it_cannot_be_moved() {
        let dir = tempfile::tempdir().unwrap();
        let legacy = dir.path().join(LEGACY_APP_DIR);
        std::fs::create_dir_all(&legacy).unwrap();

        assert_eq!(data_dir_in(dir.path()), legacy);
    }

    #[test]
    fn returns_the_new_name_without_creating_it() {
        let dir = tempfile::tempdir().unwrap();

        assert_eq!(data_dir_in(dir.path()), dir.path().join(APP_DIR));
        assert!(!dir.path().join(APP_DIR).exists());
    }
}
