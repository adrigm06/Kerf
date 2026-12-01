//! Destructive actions, protection checks and the actions log.
//!
//! Every filesystem mutation in Kerf goes through this module. Recycle
//! Bin is the default; permanent deletion is opt-in and must be confirmed by the
//! UI. Paths in the protected list are refused before anything touches disk.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::model::NodeId;
use crate::rules::normalize_path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DeleteMode {
    Trash,
    Permanent,
}

impl DeleteMode {
    pub fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "trash" | "recycle" | "recycle-bin" => Some(DeleteMode::Trash),
            "permanent" | "delete" => Some(DeleteMode::Permanent),
            _ => None,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            DeleteMode::Trash => "Recycle Bin",
            DeleteMode::Permanent => "Permanent delete",
        }
    }
}

#[derive(Debug, Clone)]
pub struct ProtectedPaths {
    entries: Vec<String>,
}

impl Default for ProtectedPaths {
    fn default() -> Self {
        Self::new(&[])
    }
}

impl ProtectedPaths {
    pub fn new(raw: &[String]) -> Self {
        let mut entries: Vec<String> = raw
            .iter()
            .map(|entry| {
                let expanded = crate::rules::expand_env(entry);
                let trimmed = expanded
                    .trim()
                    .trim_end_matches('*')
                    .trim_end_matches(['\\', '/']);
                normalize_path(Path::new(trimmed))
            })
            .filter(|entry| !entry.is_empty())
            .collect();
        entries.sort();
        entries.dedup();
        Self { entries }
    }

    pub fn protect(&mut self, path: &Path) {
        let normalized = normalize_path(path);
        if !normalized.is_empty() && !self.entries.contains(&normalized) {
            self.entries.push(normalized);
        }
    }

    pub fn is_protected(&self, path: &Path) -> bool {
        let normalized = normalize_path(path);
        if normalized.is_empty() || is_volume_root(&normalized) {
            return true;
        }
        for entry in &self.entries {
            if normalized == *entry || normalized.starts_with(&format!("{entry}/")) {
                return true;
            }
        }
        let name = normalized.rsplit('/').next().unwrap_or(&normalized);
        matches!(
            name,
            "pagefile.sys" | "hiberfil.sys" | "swapfile.sys" | "bootmgr" | "ntldr"
        )
    }
}

fn is_volume_root(normalized: &str) -> bool {
    let bytes = normalized.as_bytes();
    bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
        || bytes.len() == 3
            && bytes[0].is_ascii_alphabetic()
            && bytes[1] == b':'
            && bytes[2] == b'/'
}

#[derive(Debug, Clone)]
pub struct DeleteTarget {
    pub id: NodeId,
    pub path: PathBuf,
    pub bytes: u64,
}

#[derive(Debug, Clone)]
pub struct ActionResult {
    pub id: NodeId,
    pub path: PathBuf,
    pub bytes: u64,
    pub ok: bool,
    pub message: String,
}

#[derive(Debug, Clone)]
pub struct ActionOptions {
    pub mode: DeleteMode,
    pub dry_run: bool,
    /// `None` uses `%LOCALAPPDATA%\Kerf\actions.log`.
    pub log_path: Option<PathBuf>,
}

impl Default for ActionOptions {
    fn default() -> Self {
        Self {
            mode: DeleteMode::Trash,
            dry_run: false,
            log_path: None,
        }
    }
}

pub fn actions_log_path() -> PathBuf {
    crate::snapshot::data_dir().join("actions.log")
}

/// Delete targets one by one. Protected paths are refused before any
/// filesystem call. A failure never aborts the rest of the batch.
pub fn delete_paths(
    targets: &[DeleteTarget],
    protected: &ProtectedPaths,
    options: &ActionOptions,
) -> Vec<ActionResult> {
    delete_paths_with_progress(targets, protected, options, |_, _, _| {})
}

/// Same as [`delete_paths`], calling `on_progress(index, total, path)` before
/// each target so a caller can report which item is being processed.
pub fn delete_paths_with_progress<F>(
    targets: &[DeleteTarget],
    protected: &ProtectedPaths,
    options: &ActionOptions,
    mut on_progress: F,
) -> Vec<ActionResult>
where
    F: FnMut(usize, usize, &Path),
{
    let log_path = options.log_path.clone().unwrap_or_else(actions_log_path);
    let mut results = Vec::with_capacity(targets.len());
    let total = targets.len();
    for (index, target) in targets.iter().enumerate() {
        on_progress(index, total, &target.path);
        let result = delete_one(target, protected, options.mode, options.dry_run);
        log_action(&log_path, &result, options.mode, options.dry_run);
        results.push(result);
    }
    results
}

fn delete_one(
    target: &DeleteTarget,
    protected: &ProtectedPaths,
    mode: DeleteMode,
    dry_run: bool,
) -> ActionResult {
    if protected.is_protected(&target.path) {
        return ActionResult {
            id: target.id,
            path: target.path.clone(),
            bytes: 0,
            ok: false,
            message: "protected path: deletion is blocked".into(),
        };
    }
    if !target.path.exists() {
        return ActionResult {
            id: target.id,
            path: target.path.clone(),
            bytes: target.bytes,
            ok: true,
            message: "already gone".into(),
        };
    }
    if dry_run {
        return ActionResult {
            id: target.id,
            path: target.path.clone(),
            bytes: target.bytes,
            ok: true,
            message: format!("simulated ({})", mode.label()),
        };
    }
    let outcome = match mode {
        DeleteMode::Trash => trash::delete(&target.path)
            .map_err(|error| friendly_trash_error(&target.path, &error.to_string())),
        DeleteMode::Permanent => remove_tree(&target.path)
            .map_err(|(failed, error)| format!("{}: {}", failed.display(), friendly_error(&error))),
    };
    match outcome {
        Ok(()) => ActionResult {
            id: target.id,
            path: target.path.clone(),
            bytes: target.bytes,
            ok: true,
            message: format!("{}: done", mode.label()),
        },
        Err(message) => ActionResult {
            id: target.id,
            path: target.path.clone(),
            bytes: 0,
            ok: false,
            message,
        },
    }
}

fn friendly_trash_error(path: &Path, text: &str) -> String {
    let lower = text.to_lowercase();
    if lower.contains("access is denied") || lower.contains("acceso denegado") {
        format!(
            "{}: access denied; close the process using it or check permissions",
            path.display()
        )
    } else {
        format!("{}: {text}", path.display())
    }
}

fn friendly_error(error: &std::io::Error) -> String {
    match error.kind() {
        std::io::ErrorKind::PermissionDenied => {
            "access denied; close the process using it, check permissions, or run as administrator"
                .into()
        }
        std::io::ErrorKind::NotFound => "already gone".into(),
        _ => error.to_string(),
    }
}

/// Removes a file or a whole tree. Clears read-only attributes, never follows
/// reparse points and reports the exact subpath that blocked the deletion.
fn remove_tree(root: &Path) -> Result<(), (PathBuf, std::io::Error)> {
    let root_extended = extended_path(root);
    let root_meta = match std::fs::symlink_metadata(&root_extended) {
        Ok(meta) => meta,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err((root.to_path_buf(), error)),
    };
    if !root_meta.is_dir() || is_reparse(&root_meta) {
        return remove_link_or_file(&root_extended, root);
    }

    let mut stack: Vec<(PathBuf, bool)> = vec![(root_extended, false)];
    let mut first_error: Option<(PathBuf, std::io::Error)> = None;
    while let Some((path, visited)) = stack.pop() {
        if visited {
            clear_readonly(&path);
            if let Err(error) = std::fs::remove_dir(&path) {
                if error.kind() != std::io::ErrorKind::NotFound {
                    record_error(&mut first_error, &path, error);
                }
            }
            continue;
        }
        let meta = match std::fs::symlink_metadata(&path) {
            Ok(meta) => meta,
            Err(error) => {
                if error.kind() != std::io::ErrorKind::NotFound {
                    record_error(&mut first_error, &path, error);
                }
                continue;
            }
        };
        if meta.is_dir() && !is_reparse(&meta) {
            stack.push((path.clone(), true));
            match std::fs::read_dir(&path) {
                Ok(entries) => {
                    for entry in entries.flatten() {
                        let child = entry.path();
                        let Ok(child_meta) = std::fs::symlink_metadata(&child) else {
                            continue;
                        };
                        if child_meta.is_dir() && !is_reparse(&child_meta) {
                            stack.push((child, false));
                        } else if is_reparse(&child_meta) {
                            if let Err((failed, error)) = remove_link_or_file(&child, &child) {
                                record_error(&mut first_error, &failed, error);
                            }
                        } else {
                            clear_readonly(&child);
                            if let Err(error) = std::fs::remove_file(&child) {
                                if error.kind() != std::io::ErrorKind::NotFound {
                                    record_error(&mut first_error, &child, error);
                                }
                            }
                        }
                    }
                }
                Err(error) => {
                    record_error(&mut first_error, &path, error);
                }
            }
        } else if is_reparse(&meta) {
            if let Err((failed, error)) = remove_link_or_file(&path, &path) {
                record_error(&mut first_error, &failed, error);
            }
        } else {
            clear_readonly(&path);
            if let Err(error) = std::fs::remove_file(&path) {
                if error.kind() != std::io::ErrorKind::NotFound {
                    record_error(&mut first_error, &path, error);
                }
            }
        }
    }
    match first_error {
        Some((path, error)) => Err((display_path(&path), error)),
        None => Ok(()),
    }
}

fn remove_link_or_file(path: &Path, original: &Path) -> Result<(), (PathBuf, std::io::Error)> {
    let meta = match std::fs::symlink_metadata(path) {
        Ok(meta) => meta,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err((original.to_path_buf(), error)),
    };
    if meta.is_dir() && !is_reparse(&meta) {
        return std::fs::remove_dir_all(path).map_err(|error| (original.to_path_buf(), error));
    }
    if is_reparse(&meta) {
        return match std::fs::remove_dir(path) {
            Ok(()) => Ok(()),
            Err(dir_error) => {
                if dir_error.kind() == std::io::ErrorKind::NotFound {
                    return Ok(());
                }
                std::fs::remove_file(path).map_err(|file_error| {
                    let error = if file_error.kind() == std::io::ErrorKind::NotFound {
                        dir_error
                    } else {
                        file_error
                    };
                    (original.to_path_buf(), error)
                })
            }
        };
    }
    std::fs::remove_file(path).map_err(|error| (original.to_path_buf(), error))
}

#[allow(clippy::permissions_set_readonly_false)]
fn clear_readonly(path: &Path) {
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return;
    };
    if is_reparse(&meta) {
        return;
    }
    let mut permissions = meta.permissions();
    if permissions.readonly() {
        permissions.set_readonly(false);
        let _ = std::fs::set_permissions(path, permissions);
    }
}

#[cfg(windows)]
fn is_reparse(meta: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
    meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
}

#[cfg(not(windows))]
fn is_reparse(meta: &std::fs::Metadata) -> bool {
    meta.file_type().is_symlink()
}

fn record_error(slot: &mut Option<(PathBuf, std::io::Error)>, path: &Path, error: std::io::Error) {
    if slot.is_none() && error.kind() != std::io::ErrorKind::NotFound {
        *slot = Some((path.to_path_buf(), error));
    }
}

fn display_path(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{rest}"))
    } else if let Some(rest) = text.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        path.to_path_buf()
    }
}

pub fn extended_path(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    if text.starts_with(r"\\?\") {
        return path.to_path_buf();
    }
    if let Some(rest) = text.strip_prefix(r"\\") {
        return PathBuf::from(format!(r"\\?\UNC\{rest}"));
    }
    if text.len() > 240 && path.is_absolute() {
        return PathBuf::from(format!(r"\\?\{text}"));
    }
    path.to_path_buf()
}

static LOG_LOCK: Mutex<()> = Mutex::new(());

fn log_action(path: &Path, result: &ActionResult, mode: DeleteMode, dry_run: bool) {
    let _guard = LOG_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
    else {
        return;
    };
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0);
    let status = if result.ok { "ok" } else { "error" };
    let _ = writeln!(
        file,
        "{timestamp}\t{}\t{}\t{}\t{}\t{}\t{}",
        mode.label(),
        if dry_run { "dry-run" } else { "real" },
        status,
        result.bytes,
        result.path.display(),
        result.message.replace(['\t', '\n'], " ")
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    fn protected() -> ProtectedPaths {
        ProtectedPaths::new(&[
            r"C:\Windows\System32\*".into(),
            r"C:\Program Files\*".into(),
            r"C:\Users\Me".into(),
        ])
    }

    #[test]
    fn protects_system_trees_and_roots() {
        let protected = protected();
        assert!(protected.is_protected(Path::new(r"C:\Windows\System32\kernel32.dll")));
        assert!(protected.is_protected(Path::new(r"C:\Program Files\App\app.exe")));
        assert!(protected.is_protected(Path::new(r"C:\Users\Me\secret.txt")));
        assert!(protected.is_protected(Path::new(r"C:\")));
        assert!(!protected.is_protected(Path::new(r"D:\Games\Hades")));
        assert!(protected.is_protected(Path::new(r"D:\pagefile.sys")));
    }

    #[test]
    fn dry_run_never_touches_disk() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("keep.txt");
        std::fs::write(&file, b"data").unwrap();
        let log = dir.path().join("actions.log");
        let results = delete_paths(
            &[DeleteTarget {
                id: 1,
                path: file.clone(),
                bytes: 4,
            }],
            &ProtectedPaths::default(),
            &ActionOptions {
                mode: DeleteMode::Permanent,
                dry_run: true,
                log_path: Some(log),
            },
        );
        assert!(results[0].ok);
        assert!(file.exists());
    }

    #[test]
    fn permanent_delete_removes_file_and_directory() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("gone.txt");
        std::fs::write(&file, b"data").unwrap();
        let folder = dir.path().join("folder");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("nested.bin"), b"data").unwrap();
        let log = dir.path().join("actions.log");
        let results = delete_paths(
            &[
                DeleteTarget {
                    id: 1,
                    path: file.clone(),
                    bytes: 4,
                },
                DeleteTarget {
                    id: 2,
                    path: folder.clone(),
                    bytes: 4,
                },
            ],
            &ProtectedPaths::default(),
            &ActionOptions {
                mode: DeleteMode::Permanent,
                dry_run: false,
                log_path: Some(log.clone()),
            },
        );
        assert!(results.iter().all(|result| result.ok), "{results:?}");
        assert!(!file.exists());
        assert!(!folder.exists());
        assert!(log.exists());
        let text = std::fs::read_to_string(log).unwrap();
        assert!(text.contains("Permanent delete"));
        assert!(text.contains("real"));
    }

    #[test]
    fn permanent_delete_handles_readonly_files() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("readonly");
        std::fs::create_dir_all(&folder).unwrap();
        let file = folder.join("locked.bin");
        std::fs::write(&file, b"data").unwrap();
        let mut permissions = std::fs::metadata(&file).unwrap().permissions();
        permissions.set_readonly(true);
        std::fs::set_permissions(&file, permissions).unwrap();
        let results = delete_paths(
            &[DeleteTarget {
                id: 1,
                path: folder.clone(),
                bytes: 4,
            }],
            &ProtectedPaths::default(),
            &ActionOptions {
                mode: DeleteMode::Permanent,
                dry_run: false,
                log_path: Some(dir.path().join("actions.log")),
            },
        );
        assert!(results[0].ok, "{}", results[0].message);
        assert!(!folder.exists());
    }

    #[test]
    fn already_missing_paths_are_success() {
        let results = delete_paths(
            &[DeleteTarget {
                id: 1,
                path: PathBuf::from(r"C:\Kerf\does-not-exist\ghost"),
                bytes: 123,
            }],
            &ProtectedPaths::default(),
            &ActionOptions {
                mode: DeleteMode::Permanent,
                dry_run: false,
                log_path: Some(std::env::temp_dir().join("dm-actions-test.log")),
            },
        );
        assert!(results[0].ok);
        assert_eq!(results[0].bytes, 123);
        assert!(results[0].message.contains("already gone"));
    }

    #[test]
    fn protected_paths_are_refused_even_in_dry_run() {
        let results = delete_paths(
            &[DeleteTarget {
                id: 1,
                path: PathBuf::from(r"C:\Windows\System32"),
                bytes: 1,
            }],
            &protected(),
            &ActionOptions {
                mode: DeleteMode::Permanent,
                dry_run: true,
                log_path: Some(std::env::temp_dir().join("dm-actions-test.log")),
            },
        );
        assert!(!results[0].ok);
        assert!(results[0].message.contains("protected"));
    }

    #[test]
    fn permanent_delete_does_not_follow_junctions() {
        let dir = tempfile::tempdir().unwrap();
        let outside = dir.path().join("outside");
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("keep.txt"), b"keep").unwrap();
        let target = dir.path().join("target");
        std::fs::create_dir_all(&target).unwrap();
        std::fs::write(target.join("gone.txt"), b"gone").unwrap();
        let link = target.join("link");
        let status = std::process::Command::new("cmd")
            .args([
                "/C",
                "mklink",
                "/J",
                &link.to_string_lossy(),
                &outside.to_string_lossy(),
            ])
            .status();
        if !status.map(|status| status.success()).unwrap_or(false) {
            return;
        }
        let results = delete_paths(
            &[DeleteTarget {
                id: 1,
                path: target.clone(),
                bytes: 4,
            }],
            &ProtectedPaths::default(),
            &ActionOptions {
                mode: DeleteMode::Permanent,
                dry_run: false,
                log_path: Some(dir.path().join("actions.log")),
            },
        );
        assert!(results[0].ok, "{}", results[0].message);
        assert!(!target.exists());
        assert!(outside.join("keep.txt").exists());
    }
}
