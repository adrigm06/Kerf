use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

use kerf_core::actions::{self, ActionOptions, DeleteMode, DeleteTarget, ProtectedPaths};
use kerf_core::export;
use kerf_core::groups::GroupOptions;
use kerf_core::model::{path_is_under, NodeId};
use kerf_core::rules::Rules;
use kerf_core::scan::{scan, ScanError, ScanOptions};
use kerf_core::treemap::TreemapOptions;
use kerf_core::{Category, GroupKind, Tree};
use tauri::State;

use crate::confirm::{self, PermanentDeleteTicket};
use crate::dto::{
    self, AppItem, CleanupSuggestionDto, DeleteFailure, DeleteResult, DriveInfo, FileItem,
    GroupItem, MapContainerDto, MapLabelDto, NodeInfo, Overview, OverviewCategory, RulesInfo,
    ScanStatus, TreemapResult,
};
use crate::state::{AppState, DedupJob, Inner, ScanJob, Settings};

#[tauri::command]
pub fn take_startup_scan(state: State<'_, AppState>) -> Option<String> {
    state.inner.take_startup_scan()
}

#[tauri::command]
pub fn get_context_menu_status() -> crate::shell_integration::ContextMenuStatus {
    crate::shell_integration::status()
}

#[tauri::command]
pub fn set_context_menu(
    enabled: bool,
) -> Result<crate::shell_integration::ContextMenuStatus, String> {
    if enabled {
        crate::shell_integration::install()?;
    } else {
        crate::shell_integration::remove()?;
    }
    Ok(crate::shell_integration::status())
}

#[tauri::command]
pub async fn list_drives() -> Result<Vec<DriveInfo>, String> {
    tauri::async_runtime::spawn_blocking(list_drives_inner)
        .await
        .map_err(|e| e.to_string())?
}

fn list_drives_inner() -> Result<Vec<DriveInfo>, String> {
    let disks = sysinfo::Disks::new_with_refreshed_list();
    let mut out: Vec<DriveInfo> = disks
        .list()
        .iter()
        .filter_map(|disk| {
            let mount = disk.mount_point().to_string_lossy().into_owned();
            if !looks_like_drive(&mount) || disk.total_space() == 0 {
                return None;
            }
            let label = disk.name().to_string_lossy().into_owned();
            Some(DriveInfo {
                mount: mount.clone(),
                label: if label.trim().is_empty() || label == mount {
                    "Local Disk".to_string()
                } else {
                    label
                },
                total: disk.total_space(),
                free: disk.available_space(),
                removable: disk.is_removable(),
            })
        })
        .collect();
    out.sort_by(|a, b| a.mount.cmp(&b.mount));
    Ok(out)
}

fn looks_like_drive(mount: &str) -> bool {
    let bytes = mount.as_bytes();
    bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

fn disk_for_path(path: &str) -> Option<(u64, u64)> {
    let lower = path.replace('/', "\\").to_lowercase();
    let disks = sysinfo::Disks::new_with_refreshed_list();
    let mut best: Option<(usize, u64, u64)> = None;
    for disk in disks.list() {
        let mount = disk
            .mount_point()
            .to_string_lossy()
            .replace('/', "\\")
            .to_lowercase();
        if lower.starts_with(&mount) {
            let len = mount.len();
            if best.is_none_or(|(l, _, _)| len > l) {
                best = Some((len, disk.available_space(), disk.total_space()));
            }
        }
    }
    best.map(|(_, free, total)| (free, total))
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Settings {
    state.inner.settings()
}

#[tauri::command]
pub fn get_rules_info() -> RulesInfo {
    let load = Rules::load();
    let (_, compile_errors) = load.rules.compile();
    let mut errors = load.errors;
    errors.extend(compile_errors);
    RulesInfo {
        path: load.dir.to_string_lossy().into_owned(),
        errors,
        categories: load.rules.categories.extensions.len() + load.rules.categories.paths.len(),
        groups: load.rules.groups.group.len(),
        protected: load.rules.protected.protected.len(),
        cleanup: load.rules.cleanup.rule.len(),
    }
}

#[tauri::command]
pub fn open_rules_folder() -> Result<(), String> {
    let load = Rules::load();
    std::fs::create_dir_all(&load.dir).map_err(|e| e.to_string())?;
    explorer(&[load.dir.to_string_lossy().into_owned()])
}

#[tauri::command]
pub fn add_protected_path(state: State<'_, AppState>, path: String) -> Result<Settings, String> {
    let path = path.trim().trim_matches('"').to_string();
    if path.is_empty() || !Path::new(&path).is_absolute() {
        return Err("Choose an absolute folder path".to_string());
    }
    let inner = state.inner.clone();
    let mut settings = inner.settings.lock().map_err(|e| e.to_string())?.clone();
    if !settings
        .protected_paths
        .iter()
        .any(|entry| crate::state::normalize(entry) == crate::state::normalize(&path))
    {
        settings.protected_paths.push(path);
    }
    settings.sanitize();
    *inner.settings.lock().map_err(|e| e.to_string())? = settings.clone();
    inner.save_settings()?;
    Ok(settings)
}

#[tauri::command]
pub fn remove_protected_path(state: State<'_, AppState>, path: String) -> Result<Settings, String> {
    let key = crate::state::normalize(&path);
    let inner = state.inner.clone();
    let mut settings = inner.settings.lock().map_err(|e| e.to_string())?.clone();
    settings
        .protected_paths
        .retain(|entry| crate::state::normalize(entry) != key);
    *inner.settings.lock().map_err(|e| e.to_string())? = settings.clone();
    inner.save_settings()?;
    Ok(settings)
}

#[tauri::command]
pub fn open_actions_log() -> Result<(), String> {
    let path = actions::actions_log_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    if !path.exists() {
        std::fs::write(&path, b"").map_err(|e| e.to_string())?;
    }
    let mut command = Command::new("notepad.exe");
    command.arg(&path);
    command
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not open the actions log: {e}"))
}

#[tauri::command]
pub fn save_settings(
    state: State<'_, AppState>,
    mut settings: Settings,
) -> Result<Settings, String> {
    let inner = state.inner.clone();
    settings.sanitize();
    let old_custom = {
        let mut current = inner.settings.lock().map_err(|e| e.to_string())?;
        let old = current.custom_groups.clone();
        *current = settings.clone();
        old
    };
    inner.save_settings()?;
    if !same_paths(&old_custom, &settings.custom_groups) {
        recompute_groups(&inner, &settings.custom_groups);
    }
    Ok(settings)
}

fn same_paths(a: &[String], b: &[String]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut a: Vec<String> = a.iter().map(|s| crate::state::normalize(s)).collect();
    let mut b: Vec<String> = b.iter().map(|s| crate::state::normalize(s)).collect();
    a.sort();
    b.sort();
    a == b
}

fn recompute_groups(inner: &Inner, custom: &[String]) {
    let (compiled, _) = Rules::load().rules.compile();
    if let Ok(mut guard) = inner.tree.write() {
        if let Some(tree) = guard.as_mut() {
            tree.detect_groups_with_rules(custom, GroupOptions::default(), &compiled);
            if kerf_core::snapshot::save(tree).is_err() {
                kerf_core::snapshot::invalidate(tree.root_path());
            }
        }
    }
}

/// Restore the last scan from disk the first time a read command needs data.
fn ensure_tree_loaded(inner: &Inner) {
    if inner
        .tree
        .read()
        .map(|guard| guard.is_some())
        .unwrap_or(true)
    {
        return;
    }
    if inner.has_running_scan() {
        return;
    }
    let Some(root) = inner.settings().last_root else {
        return;
    };
    if let Some(tree) = kerf_core::snapshot::load_for(&root) {
        if let Ok(mut guard) = inner.tree.write() {
            if guard.is_none() {
                *guard = Some(tree);
            }
        }
    }
}

#[tauri::command]
pub async fn pick_folder() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("Choose a folder to scan")
            .pick_folder()
            .map(|p| p.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn start_scan(state: State<'_, AppState>, path: String) -> Result<ScanStatus, String> {
    let inner = state.inner.clone();
    if inner.has_running_scan() {
        return Err("A scan is already running".to_string());
    }
    if inner.deleting.load(std::sync::atomic::Ordering::SeqCst) {
        return Err("A deletion is in progress".to_string());
    }
    clear_duplicates(&inner);
    let path = path.trim().trim_matches('"').to_string();
    let p = PathBuf::from(&path);
    if !p.exists() {
        return Err(format!("Path does not exist: {path}"));
    }
    if !p.is_dir() {
        return Err(format!("Not a folder: {path}"));
    }

    let settings = inner.settings();
    let job = Arc::new(ScanJob::new(path.clone()));
    {
        let mut guard = inner.scan.lock().map_err(|e| e.to_string())?;
        *guard = Some(job.clone());
    }
    {
        if let Ok(mut s) = inner.settings.lock() {
            s.last_root = Some(path.clone());
        }
        let _ = inner.save_settings();
    }

    let inner_worker = inner.clone();
    let job_worker = job.clone();
    let (compiled, rules_errors) = Rules::load().rules.compile();
    for error in &rules_errors {
        eprintln!("rules: {error}");
    }
    let compiled = Arc::new(compiled);
    let opts = ScanOptions {
        threads: settings.threads,
        gentle: settings.gentle,
        rules: compiled.clone(),
        measure: settings.measure,
        dedupe_hardlinks: settings.dedupe_hardlinks,
        compressed_threshold: 1024 * 1024,
    };
    let spawn = std::thread::Builder::new()
        .name("disk-scan".into())
        .spawn(move || {
            let result = scan(
                Path::new(&job_worker.root),
                &opts,
                job_worker.progress.clone(),
            );
            let current = inner_worker
                .scan
                .lock()
                .ok()
                .and_then(|s| s.clone())
                .is_some_and(|j| Arc::ptr_eq(&j, &job_worker));
            if !current {
                job_worker.finish();
                return;
            }
            match result {
                Ok(mut tree) => {
                    let custom = inner_worker.settings().custom_groups;
                    tree.detect_groups_with_rules(&custom, GroupOptions::default(), &compiled);
                    if kerf_core::snapshot::save(&tree).is_err() {
                        kerf_core::snapshot::invalidate(&job_worker.root);
                    }
                    if let Ok(mut guard) = inner_worker.tree.write() {
                        *guard = Some(tree);
                    }
                }
                Err(ScanError::Cancelled) => {
                    job_worker
                        .cancelled
                        .store(true, std::sync::atomic::Ordering::SeqCst);
                }
                Err(err) => {
                    if let Ok(mut e) = job_worker.error.lock() {
                        *e = Some(err.to_string());
                    }
                }
            }
            job_worker.finish();
        });
    if let Err(err) = spawn {
        if let Ok(mut guard) = inner.scan.lock() {
            *guard = None;
        }
        return Err(format!("Could not start scanner: {err}"));
    }

    Ok(scan_status(&inner))
}

#[tauri::command]
pub fn get_scan_status(state: State<'_, AppState>) -> ScanStatus {
    scan_status(&state.inner)
}

fn scan_status(inner: &Inner) -> ScanStatus {
    let job = inner.scan.lock().ok().and_then(|s| s.clone());
    if let Some(job) = job {
        let snap = job.progress.snapshot();
        let finished = job.is_finished();
        let error = job.error.lock().ok().and_then(|e| e.clone());
        let cancelled = job.cancelled.load(std::sync::atomic::Ordering::SeqCst) || snap.cancelled;
        return ScanStatus {
            running: !finished,
            done: finished && error.is_none() && !cancelled,
            cancelled,
            error,
            root: Some(job.root.clone()),
            files: snap.files,
            dirs: snap.dirs,
            bytes: snap.bytes,
            errors: snap.errors,
            current_path: snap.current_path,
            elapsed_ms: snap.elapsed_ms,
        };
    }

    if let Ok(guard) = inner.tree.read() {
        if let Some(tree) = guard.as_ref() {
            return ScanStatus {
                running: false,
                done: true,
                cancelled: false,
                error: None,
                root: Some(tree.root_path().to_string()),
                files: tree.total_files(),
                dirs: tree.total_dirs(),
                bytes: tree.total_bytes(),
                errors: tree.errors,
                current_path: String::new(),
                elapsed_ms: tree.elapsed_ms,
            };
        }
    }

    ScanStatus {
        running: false,
        done: false,
        cancelled: false,
        error: None,
        root: None,
        files: 0,
        dirs: 0,
        bytes: 0,
        errors: 0,
        current_path: String::new(),
        elapsed_ms: 0,
    }
}

#[tauri::command]
pub fn cancel_scan(state: State<'_, AppState>) -> Result<(), String> {
    let job = state.inner.scan.lock().map_err(|e| e.to_string())?.clone();
    if let Some(job) = job {
        job.cancelled
            .store(true, std::sync::atomic::Ordering::SeqCst);
        job.progress.cancel();
    }
    Ok(())
}

#[tauri::command]
pub async fn get_disk_health(
    state: State<'_, AppState>,
) -> Result<Option<kerf_core::disk_health::DiskHealthReport>, String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || {
        ensure_tree_loaded(&inner);
        let guard = inner.tree.read().map_err(|e| e.to_string())?;
        let Some(tree) = guard.as_ref() else {
            return Ok(None);
        };
        let root = tree.root_path().to_string();
        let report = kerf_core::disk_health_win::read_for_path(std::path::Path::new(&root))
            .unwrap_or_else(|error| kerf_core::disk_health::DiskHealthReport {
                volume: root.clone(),
                disks: Vec::new(),
                note: Some(error),
            });
        Ok(Some(report))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_overview(state: State<'_, AppState>) -> Result<Option<Overview>, String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || overview_inner(&inner))
        .await
        .map_err(|e| e.to_string())?
}

fn overview_inner(inner: &Inner) -> Result<Option<Overview>, String> {
    ensure_tree_loaded(inner);
    let guard = inner.tree.read().map_err(|e| e.to_string())?;
    let Some(tree) = guard.as_ref() else {
        return Ok(None);
    };
    let summary = dto::summary(tree);
    let total = tree.total_bytes().max(1);
    let stats = tree.category_stats();
    let categories: Vec<OverviewCategory> = stats
        .iter()
        .filter(|s| s.bytes > 0)
        .map(|s| OverviewCategory {
            category: s.category,
            bytes: s.bytes,
            files: s.files,
            share: s.bytes as f64 / total as f64,
            items: dto::category_items(tree, s.category, 8),
        })
        .collect();

    let largest = tree
        .cached_largest(12)
        .into_iter()
        .filter_map(|id| dto::file_item(tree, id))
        .collect();

    let mut groups: Vec<GroupItem> = tree.groups().map(dto::group_item).collect();
    groups.sort_unstable_by_key(|group| std::cmp::Reverse(group.size));
    groups.truncate(6);

    let (free_bytes, disk_total_bytes) = disk_for_path(tree.root_path())
        .map(|(f, t)| (Some(f), Some(t)))
        .unwrap_or((None, None));

    Ok(Some(Overview {
        summary,
        categories,
        largest,
        groups,
        free_bytes,
        disk_total_bytes,
    }))
}

#[tauri::command]
pub async fn get_changes(
    state: State<'_, AppState>,
) -> Result<kerf_core::changes::ChangeReport, String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || changes_inner(&inner))
        .await
        .map_err(|e| e.to_string())?
}

fn changes_inner(inner: &Inner) -> Result<kerf_core::changes::ChangeReport, String> {
    ensure_tree_loaded(inner);
    let guard = inner.tree.read().map_err(|e| e.to_string())?;
    let Some(tree) = guard.as_ref() else {
        return Ok(kerf_core::changes::ChangeReport::unavailable(0, "no_scan"));
    };
    let current = epoch_millis(tree.scanned_at);
    let Some(previous) = kerf_core::snapshot::load_previous(tree.root_path()) else {
        return Ok(kerf_core::changes::ChangeReport::unavailable(
            current,
            "no_previous",
        ));
    };
    Ok(kerf_core::changes::diff(&previous, tree))
}

#[tauri::command]
pub async fn get_changes_at(
    state: State<'_, AppState>,
    node: NodeId,
) -> Result<Vec<kerf_core::changes::ChangeEntry>, String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || changes_at_inner(&inner, node))
        .await
        .map_err(|e| e.to_string())?
}

fn changes_at_inner(
    inner: &Inner,
    node: NodeId,
) -> Result<Vec<kerf_core::changes::ChangeEntry>, String> {
    ensure_tree_loaded(inner);
    let guard = inner.tree.read().map_err(|e| e.to_string())?;
    let Some(tree) = guard.as_ref() else {
        return Ok(Vec::new());
    };
    let Some(previous) = kerf_core::snapshot::load_previous(tree.root_path()) else {
        return Ok(Vec::new());
    };
    Ok(kerf_core::changes::diff_children(&previous, tree, node))
}

fn epoch_millis(time: std::time::SystemTime) -> u64 {
    time.duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

#[tauri::command]
pub fn start_duplicate_scan(
    state: State<'_, AppState>,
    min_size: u64,
) -> Result<dto::DuplicateScanDto, String> {
    let inner = state.inner.clone();
    if inner.has_running_scan() {
        return Err("A scan is already running".to_string());
    }
    if inner.deleting.load(std::sync::atomic::Ordering::SeqCst) {
        return Err("A deletion is in progress".to_string());
    }
    if let Ok(guard) = inner.duplicates.lock() {
        if guard.as_ref().is_some_and(|job| !job.is_finished()) {
            return Err("A duplicate search is already running".to_string());
        }
    }

    ensure_tree_loaded(&inner);
    let settings = inner.settings();
    let min_size = min_size.clamp(64 * 1024, 1 << 40);
    let (compiled, _) = Rules::load().rules.compile();
    let mut protected = ProtectedPaths::new(&compiled.protected);
    for path in &settings.protected_paths {
        protected.protect(Path::new(path));
    }

    let candidates = {
        let guard = inner.tree.read().map_err(|e| e.to_string())?;
        let tree = guard
            .as_ref()
            .ok_or_else(|| "Run a scan first".to_string())?;
        kerf_core::dedup::collect_candidates(tree, min_size, &|path| protected.is_protected(path))
    };

    let job = Arc::new(DedupJob::new(min_size));
    {
        let mut guard = inner.duplicates.lock().map_err(|e| e.to_string())?;
        *guard = Some(job.clone());
    }

    let threads = if settings.threads == 0 {
        4
    } else {
        settings.threads.min(8)
    };
    let job_worker = job.clone();
    let spawn = std::thread::Builder::new()
        .name("duplicate-scan".into())
        .spawn(move || {
            let groups =
                kerf_core::dedup::find_duplicates(candidates, threads, &job_worker.progress);
            if job_worker.progress.is_cancelled() {
                job_worker
                    .cancelled
                    .store(true, std::sync::atomic::Ordering::SeqCst);
            } else if let Ok(mut slot) = job_worker.results.lock() {
                *slot = Some(groups);
            }
            job_worker.finish();
        });
    if let Err(error) = spawn {
        if let Ok(mut guard) = inner.duplicates.lock() {
            *guard = None;
        }
        return Err(format!("Could not start the duplicate search: {error}"));
    }

    Ok(duplicate_status(&inner))
}

#[tauri::command]
pub fn get_duplicate_scan(state: State<'_, AppState>) -> dto::DuplicateScanDto {
    duplicate_status(&state.inner)
}

#[tauri::command]
pub fn get_duplicate_groups(state: State<'_, AppState>) -> Vec<kerf_core::dedup::DuplicateGroup> {
    state
        .inner
        .duplicates
        .lock()
        .ok()
        .and_then(|guard| guard.clone())
        .and_then(|job| job.results.lock().ok().and_then(|results| results.clone()))
        .unwrap_or_default()
}

#[tauri::command]
pub fn cancel_duplicate_scan(state: State<'_, AppState>) -> Result<(), String> {
    let job = state
        .inner
        .duplicates
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    if let Some(job) = job {
        job.cancel();
    }
    Ok(())
}

fn clear_duplicates(inner: &Inner) {
    if let Ok(mut guard) = inner.duplicates.lock() {
        if let Some(job) = guard.take() {
            job.cancel();
        }
    }
}

fn duplicate_status(inner: &Inner) -> dto::DuplicateScanDto {
    let job = inner.duplicates.lock().ok().and_then(|guard| guard.clone());
    let Some(job) = job else {
        return dto::DuplicateScanDto {
            state: "idle".to_string(),
            running: false,
            min_size: 0,
            progress: dto::DuplicateProgressDto::default(),
            error: None,
            elapsed_ms: 0,
        };
    };
    let progress = &job.progress;
    let finished = job.is_finished();
    let cancelled = job.cancelled.load(std::sync::atomic::Ordering::SeqCst);
    let error = job.error.lock().ok().and_then(|error| error.clone());
    let state = if !finished {
        "running"
    } else if cancelled {
        "cancelled"
    } else if error.is_some() {
        "error"
    } else {
        "done"
    };
    dto::DuplicateScanDto {
        state: state.to_string(),
        running: !finished,
        min_size: job.min_size,
        progress: dto::DuplicateProgressDto {
            files: progress.files.load(std::sync::atomic::Ordering::Relaxed),
            total_files: progress
                .total_files
                .load(std::sync::atomic::Ordering::Relaxed),
            bytes: progress.bytes.load(std::sync::atomic::Ordering::Relaxed),
            total_bytes: progress
                .total_bytes
                .load(std::sync::atomic::Ordering::Relaxed),
            groups: progress.groups.load(std::sync::atomic::Ordering::Relaxed),
            errors: progress.errors.load(std::sync::atomic::Ordering::Relaxed),
        },
        error,
        elapsed_ms: job.started.elapsed().as_millis() as u64,
    }
}

#[tauri::command]
pub async fn get_largest_files(
    state: State<'_, AppState>,
    limit: Option<usize>,
    category: Option<String>,
    query: Option<String>,
) -> Result<Vec<FileItem>, String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || {
        ensure_tree_loaded(&inner);
        let guard = inner.tree.read().map_err(|e| e.to_string())?;
        let Some(tree) = guard.as_ref() else {
            return Ok(Vec::new());
        };
        let cat = category.as_deref().and_then(Category::parse);
        let q = query
            .as_deref()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .map(|s| s.chars().take(120).collect::<String>());
        let limit = limit.unwrap_or(500).clamp(1, 2000);
        Ok(tree
            .top_files(limit, cat, q.as_deref())
            .into_iter()
            .filter_map(|id| dto::file_item(tree, id))
            .collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_groups(
    state: State<'_, AppState>,
    kind: Option<String>,
) -> Result<Vec<GroupItem>, String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || {
        ensure_tree_loaded(&inner);
        let guard = inner.tree.read().map_err(|e| e.to_string())?;
        let Some(tree) = guard.as_ref() else {
            return Ok(Vec::new());
        };
        let filter = kind.as_deref().and_then(GroupKind::parse);
        let mut groups: Vec<GroupItem> = tree
            .groups()
            .filter(|g| filter.is_none_or(|k| g.kind == k))
            .map(dto::group_item)
            .collect();
        groups.sort_unstable_by_key(|group| std::cmp::Reverse(group.size));
        Ok(groups)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_cleanup(state: State<'_, AppState>) -> Result<Vec<CleanupSuggestionDto>, String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || {
        ensure_tree_loaded(&inner);
        let guard = inner.tree.read().map_err(|e| e.to_string())?;
        let Some(tree) = guard.as_ref() else {
            return Ok(Vec::new());
        };
        let rules = Rules::load().rules;
        let suggestions = kerf_core::cleanup::suggestions(
            tree,
            &rules.cleanup.rule,
            std::time::SystemTime::now(),
        );
        Ok(suggestions
            .into_iter()
            .map(|suggestion| CleanupSuggestionDto {
                id: suggestion.node,
                name: suggestion.name,
                path: suggestion.path.to_string_lossy().into_owned(),
                size: suggestion.bytes,
                category: suggestion.category,
                kind: if suggestion.is_dir { "dir" } else { "file" }.to_string(),
                risk: suggestion.risk,
                description: suggestion.description,
                requires_admin: suggestion.requires_admin,
                modified: suggestion.modified.and_then(kerf_core::format::unix_ms),
            })
            .collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_apps(state: State<'_, AppState>) -> Result<Vec<AppItem>, String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || {
        ensure_tree_loaded(&inner);
        let guard = inner.tree.read().map_err(|e| e.to_string())?;
        let apps = kerf_core::apps::installed_apps(guard.as_ref());
        Ok(apps
            .into_iter()
            .map(|app| {
                let size = app.display_size();
                AppItem {
                    id: app.node,
                    name: app.name,
                    version: app.version,
                    publisher: app.publisher,
                    install_location: app
                        .install_location
                        .map(|path| path.to_string_lossy().into_owned()),
                    uninstall_string: app.uninstall_string,
                    install_date: app.install_date,
                    estimated_size: app.estimated_size,
                    size,
                    category: app.category,
                }
            })
            .collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn uninstall_app(name: String, version: String) -> Result<(), String> {
    let apps = kerf_core::apps::installed_apps(None);
    let app = apps
        .into_iter()
        .find(|app| app.name == name && app.version == version)
        .ok_or("Installed app not found")?;
    let command = app
        .uninstall_string
        .ok_or("This app does not publish an uninstall command")?;
    let mut process = Command::new("cmd");
    process.args(["/C", &command]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        process.creation_flags(0x0800_0000);
    }
    process
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not start the uninstaller: {e}"))
}

#[tauri::command]
pub async fn get_node(state: State<'_, AppState>, id: NodeId) -> Result<Option<NodeInfo>, String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || {
        ensure_tree_loaded(&inner);
        let guard = inner.tree.read().map_err(|e| e.to_string())?;
        let Some(tree) = guard.as_ref() else {
            return Ok(None);
        };
        Ok(dto::node_info(tree, id))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_treemap(
    state: State<'_, AppState>,
    focus: Option<NodeId>,
    width: f32,
    height: f32,
    grouping: bool,
) -> Result<Option<TreemapResult>, String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || {
        ensure_tree_loaded(&inner);
        let guard = inner.tree.read().map_err(|e| e.to_string())?;
        let Some(tree) = guard.as_ref() else {
            return Ok(None);
        };
        let width = width.clamp(120.0, 5000.0);
        let height = height.clamp(120.0, 5000.0);
        let root = focus
            .filter(|id| tree.node(*id).is_some_and(|n| !n.deleted))
            .unwrap_or_else(|| tree.root());
        let layout = kerf_core::layout(
            tree,
            root,
            TreemapOptions {
                width,
                height,
                grouping,
                ..Default::default()
            },
        );
        let tiles = layout
            .tiles
            .iter()
            .filter_map(|t| {
                dto::tile(
                    tree,
                    t.id,
                    [t.rect.x, t.rect.y, t.rect.width, t.rect.height],
                    t.depth,
                    t.group,
                )
            })
            .collect::<Vec<_>>();
        let labels = layout
            .labels
            .iter()
            .filter_map(|l| {
                let node = tree.node(l.id)?;
                Some(MapLabelDto {
                    id: l.id,
                    name: node.name.to_string(),
                    rect: [l.rect.x, l.rect.y, l.rect.width, l.rect.height],
                    depth: l.depth,
                })
            })
            .collect::<Vec<_>>();
        let containers = layout
            .containers
            .iter()
            .map(|c| MapContainerDto {
                id: c.id,
                rect: [c.rect.x, c.rect.y, c.rect.width, c.rect.height],
                depth: c.depth,
            })
            .collect::<Vec<_>>();
        let focus = match dto::node_info(tree, root) {
            Some(info) => info,
            None => return Ok(None),
        };
        Ok(Some(TreemapResult {
            focus,
            total_tiles: tiles.len(),
            tiles,
            labels,
            containers,
            hidden_bytes: layout.hidden_bytes,
            hidden_nodes: layout.hidden_nodes,
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn request_permanent_delete(
    state: State<'_, AppState>,
    ids: Vec<NodeId>,
    phrase: String,
) -> Result<PermanentDeleteTicket, String> {
    let inner = state.inner.clone();
    issue_permanent_ticket(&inner, ids, &phrase)
}

/// Validates the typed phrase and the selection, then issues a single-use
/// ticket. Nothing is deleted here.
fn issue_permanent_ticket(
    inner: &Inner,
    ids: Vec<NodeId>,
    phrase: &str,
) -> Result<PermanentDeleteTicket, String> {
    if !confirm::phrase_matches(phrase) {
        return Err(format!(
            "Type {} to confirm a permanent delete.",
            confirm::PHRASE
        ));
    }
    if ids.is_empty() {
        return Err("Nothing is selected".to_string());
    }
    if ids.len() > 10_000 {
        return Err("Too many items selected (limit: 10,000)".to_string());
    }
    if inner.has_running_scan() {
        return Err("Wait for the current scan to finish before deleting".to_string());
    }
    let remaining = {
        let guard = inner.tree.read().map_err(|e| e.to_string())?;
        let tree = guard.as_ref().ok_or("No scan loaded")?;
        confirm::normalize(&ids)
            .into_iter()
            .filter(|id| tree.node(*id).is_some_and(|node| !node.deleted))
            .count()
    };
    if remaining == 0 {
        return Err("Those items were already removed".to_string());
    }
    let ticket = inner.permanent.issue(&ids);
    Ok(PermanentDeleteTicket {
        token: ticket.token().to_string(),
        expires_in_ms: confirm::TTL.as_millis() as u64,
        count: ticket.count(),
    })
}

#[tauri::command]
pub fn get_delete_status(state: State<'_, AppState>) -> dto::DeleteProgressDto {
    let (running, total, done, current_path) = state.inner.delete_progress.snapshot();
    dto::DeleteProgressDto {
        running,
        total,
        done,
        current_path,
    }
}

#[tauri::command]
pub async fn delete_items(
    state: State<'_, AppState>,
    ids: Vec<NodeId>,
    mode: Option<String>,
    dry_run: Option<bool>,
    confirmation: Option<String>,
) -> Result<DeleteResult, String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || {
        delete_inner(&inner, ids, mode, dry_run, confirmation)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn delete_inner(
    inner: &Inner,
    ids: Vec<NodeId>,
    mode: Option<String>,
    dry_run: Option<bool>,
    confirmation: Option<String>,
) -> Result<DeleteResult, String> {
    if inner.has_running_scan() {
        return Err("Wait for the current scan to finish before deleting".to_string());
    }
    let _guard = inner.delete_lock.lock().map_err(|e| e.to_string())?;
    let _deleting = DeletingGuard::new(inner);
    clear_duplicates(inner);
    let settings = inner.settings();
    let mode = mode
        .as_deref()
        .and_then(DeleteMode::parse)
        .unwrap_or(DeleteMode::Trash);
    let dry_run = dry_run.unwrap_or(settings.dry_run);
    let mut result = DeleteResult {
        dry_run,
        ..DeleteResult::default()
    };
    if ids.is_empty() {
        return Ok(result);
    }
    if ids.len() > 10_000 {
        return Err("Too many items selected (limit: 10,000)".to_string());
    }
    if mode == DeleteMode::Permanent && !dry_run {
        inner.permanent.take(confirmation.as_deref(), &ids)?;
    }

    let rules = Rules::load().rules;
    let mut protected = ProtectedPaths::new(&rules.protected.protected);
    for path in &settings.protected_paths {
        protected.protect(Path::new(path));
    }

    let (selected, failures) = {
        let guard = inner.tree.read().map_err(|e| e.to_string())?;
        let tree = guard.as_ref().ok_or("No scan loaded")?;
        plan_deletions(tree, ids)
    };
    result.failures.extend(failures);

    let targets: Vec<DeleteTarget> = {
        let guard = inner.tree.read().map_err(|e| e.to_string())?;
        let tree = guard.as_ref().ok_or("No scan loaded")?;
        selected
            .into_iter()
            .map(|(id, path)| DeleteTarget {
                id,
                path,
                bytes: tree.node(id).map(|node| node.size).unwrap_or(0),
            })
            .collect()
    };

    inner.delete_progress.start(targets.len());
    let outcomes = actions::delete_paths_with_progress(
        &targets,
        &protected,
        &ActionOptions {
            mode,
            dry_run,
            log_path: None,
        },
        |index, total, path| inner.delete_progress.item(index, total, path),
    );
    inner.delete_progress.finish();

    let mut successes: Vec<NodeId> = Vec::new();
    for outcome in outcomes {
        if outcome.ok {
            if dry_run {
                result.freed = result.freed.saturating_add(outcome.bytes);
            } else {
                successes.push(outcome.id);
            }
        } else {
            result.failures.push(DeleteFailure {
                id: outcome.id,
                path: outcome.path.to_string_lossy().into_owned(),
                error: outcome.message,
            });
        }
    }

    if !dry_run && !successes.is_empty() {
        let mut guard = inner.tree.write().map_err(|e| e.to_string())?;
        if let Some(tree) = guard.as_mut() {
            for id in successes {
                match tree.remove_subtree(id) {
                    Ok(removed) => {
                        result.freed = result.freed.saturating_add(removed.bytes);
                        result.deleted.push(id);
                    }
                    Err(err) => result.failures.push(DeleteFailure {
                        id,
                        path: tree.path_string(id),
                        error: err.to_string(),
                    }),
                }
            }
            if !result.deleted.is_empty() {
                tree.resort_and_recolor();
                if kerf_core::snapshot::save(tree).is_err() {
                    kerf_core::snapshot::invalidate(tree.root_path());
                }
            }
        }
    }
    Ok(result)
}

/// Resolve user-selected ids into a safe, non-overlapping deletion plan.
///
/// - the scan root is rejected;
/// - unknown/deleted ids are skipped;
/// - paths outside the scanned root are rejected;
/// - a selected directory subsumes its selected descendants.
fn plan_deletions(tree: &Tree, ids: Vec<NodeId>) -> (Vec<(NodeId, PathBuf)>, Vec<DeleteFailure>) {
    let mut failures = Vec::new();
    let mut selected: Vec<(NodeId, PathBuf)> = Vec::new();
    let root = tree.root();
    let root_path = tree.root_path().to_string();
    let mut candidates: Vec<(NodeId, String, usize)> = Vec::new();

    for id in ids {
        if id == root {
            failures.push(DeleteFailure {
                id,
                path: root_path.clone(),
                error: "The scan root is protected".to_string(),
            });
            continue;
        }
        let Some(node) = tree.node(id) else {
            failures.push(DeleteFailure {
                id,
                path: String::new(),
                error: "Unknown item".to_string(),
            });
            continue;
        };
        if node.deleted {
            continue;
        }
        let path = tree.path_string(id);
        if !path_is_under(&root_path, &path) {
            failures.push(DeleteFailure {
                id,
                path,
                error: "Item is outside the scanned root".to_string(),
            });
            continue;
        }
        let len = path.len();
        candidates.push((id, path, len));
    }

    candidates.sort_by_key(|c| c.2);
    for (id, path, _) in candidates {
        if selected
            .iter()
            .any(|(_, kept)| path_is_under(&kept.to_string_lossy(), &path))
        {
            continue;
        }
        selected.push((id, PathBuf::from(path)));
    }
    (selected, failures)
}

struct DeletingGuard<'a> {
    inner: &'a Inner,
}

impl<'a> DeletingGuard<'a> {
    fn new(inner: &'a Inner) -> Self {
        inner
            .deleting
            .store(true, std::sync::atomic::Ordering::SeqCst);
        Self { inner }
    }
}

impl Drop for DeletingGuard<'_> {
    fn drop(&mut self) {
        self.inner
            .deleting
            .store(false, std::sync::atomic::Ordering::SeqCst);
        self.inner.delete_progress.finish();
    }
}

#[tauri::command]
pub fn reveal_item(state: State<'_, AppState>, id: NodeId) -> Result<(), String> {
    let path = node_path(&state.inner, id)?;
    explorer(&["/select,".to_string(), path])
}

#[tauri::command]
pub fn open_item(state: State<'_, AppState>, id: NodeId) -> Result<(), String> {
    let path = node_path(&state.inner, id)?;
    explorer(&[path])
}

fn node_path(inner: &Inner, id: NodeId) -> Result<String, String> {
    let guard = inner.tree.read().map_err(|e| e.to_string())?;
    let tree = guard.as_ref().ok_or("No scan loaded")?;
    let node = tree.node(id).ok_or("Unknown item")?;
    if node.deleted {
        return Err("Item was deleted".to_string());
    }
    Ok(tree.path_string(id))
}

fn explorer(args: &[String]) -> Result<(), String> {
    let mut cmd = Command::new("explorer.exe");
    cmd.args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd.spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not open Explorer: {e}"))
}

#[tauri::command]
pub async fn add_custom_group(
    state: State<'_, AppState>,
    path: String,
) -> Result<Vec<GroupItem>, String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let p = PathBuf::from(path.trim().trim_matches('"'));
        if !p.is_dir() {
            return Err(format!("Not a folder: {}", p.display()));
        }
        let path = p.to_string_lossy().into_owned();
        {
            let mut settings = inner.settings.lock().map_err(|e| e.to_string())?;
            if !settings
                .custom_groups
                .iter()
                .any(|c| crate::state::normalize(c) == crate::state::normalize(&path))
            {
                settings.custom_groups.push(path.clone());
            }
            settings.sanitize();
        }
        inner.save_settings()?;
        let custom = inner.settings().custom_groups;
        recompute_groups(&inner, &custom);
        groups_inner(&inner)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn remove_custom_group(
    state: State<'_, AppState>,
    path: String,
) -> Result<Vec<GroupItem>, String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let key = crate::state::normalize(&path);
        {
            let mut settings = inner.settings.lock().map_err(|e| e.to_string())?;
            settings
                .custom_groups
                .retain(|c| crate::state::normalize(c) != key);
        }
        inner.save_settings()?;
        let custom = inner.settings().custom_groups;
        recompute_groups(&inner, &custom);
        groups_inner(&inner)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn groups_inner(inner: &Inner) -> Result<Vec<GroupItem>, String> {
    let guard = inner.tree.read().map_err(|e| e.to_string())?;
    let Some(tree) = guard.as_ref() else {
        return Ok(Vec::new());
    };
    let mut groups: Vec<GroupItem> = tree.groups().map(dto::group_item).collect();
    groups.sort_unstable_by_key(|group| std::cmp::Reverse(group.size));
    Ok(groups)
}

#[tauri::command]
pub async fn export_svg(
    state: State<'_, AppState>,
    focus: Option<NodeId>,
    width: f32,
    height: f32,
    grouping: bool,
) -> Result<Option<String>, String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || {
        ensure_tree_loaded(&inner);
        let (svg, root_name) = {
            let guard = inner.tree.read().map_err(|e| e.to_string())?;
            let tree = guard.as_ref().ok_or("No scan loaded")?;
            let root = focus
                .filter(|id| tree.node(*id).is_some_and(|n| !n.deleted))
                .unwrap_or_else(|| tree.root());
            let svg = export::treemap_svg(
                tree,
                root,
                TreemapOptions {
                    width: width.clamp(400.0, 5000.0),
                    height: height.clamp(300.0, 5000.0),
                    grouping,
                    ..Default::default()
                },
            );
            (svg, tree.root_name().to_string())
        };
        let safe: String = root_name
            .chars()
            .map(|c| {
                if c.is_alphanumeric() || c == '-' || c == '_' {
                    c
                } else {
                    '_'
                }
            })
            .collect();
        let file = rfd::FileDialog::new()
            .set_title("Export treemap as SVG")
            .add_filter("SVG image", &["svg"])
            .set_file_name(format!("{safe}-treemap.svg"))
            .save_file();
        let Some(path) = file else {
            return Ok(None);
        };
        export::write_svg(&path, &svg).map_err(|e| e.to_string())?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use kerf_core::category::Category;

    fn sample() -> (Tree, NodeId, NodeId, NodeId) {
        let mut tree = Tree::new("root", "C:\\root");
        let a = tree.push_dir(0, "a", "C:\\root\\a", None).unwrap();
        let f = tree
            .push_file(a, "inside.bin", 100, None, Category::Other)
            .unwrap();
        let g = tree
            .push_file(0, "top.bin", 50, None, Category::Other)
            .unwrap();
        tree.finalize();
        (tree, a, f, g)
    }

    #[test]
    fn plan_protects_root_and_collapses_descendants() {
        let (tree, a, f, g) = sample();
        let (selected, failures) = plan_deletions(&tree, vec![0, a, f, g]);
        assert_eq!(failures.len(), 1);
        assert_eq!(failures[0].id, 0);
        assert_eq!(selected.len(), 2);
        assert!(selected.iter().any(|(id, _)| *id == a));
        assert!(selected.iter().any(|(id, _)| *id == g));
        assert!(!selected.iter().any(|(id, _)| *id == f));
    }

    #[test]
    fn plan_rejects_paths_outside_root() {
        let (mut tree, _, _, _) = sample();
        let outside = tree.push_dir(0, "outside", "D:\\outside", None).unwrap();
        tree.finalize();
        let (selected, failures) = plan_deletions(&tree, vec![outside]);
        assert!(selected.is_empty());
        assert_eq!(failures.len(), 1);
        assert!(failures[0].error.contains("outside"));
    }

    #[test]
    fn plan_reports_unknown_and_skips_deleted() {
        let (mut tree, _, _, g) = sample();
        let (selected, failures) = plan_deletions(&tree, vec![9999]);
        assert!(selected.is_empty());
        assert_eq!(failures.len(), 1);

        tree.remove_subtree(g).unwrap();
        let (selected, failures) = plan_deletions(&tree, vec![g]);
        assert!(selected.is_empty());
        assert!(failures.is_empty());
    }

    #[test]
    fn recycle_bin_is_available() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("kerf-recycle-test.txt");
        std::fs::write(&file, b"temporary").unwrap();
        let results = actions::delete_paths(
            &[DeleteTarget {
                id: 1,
                path: file.clone(),
                bytes: 9,
            }],
            &ProtectedPaths::default(),
            &ActionOptions {
                mode: DeleteMode::Trash,
                dry_run: false,
                log_path: Some(dir.path().join("actions.log")),
            },
        );
        assert!(results[0].ok, "{}", results[0].message);
        assert!(!file.exists(), "file should no longer be at its path");
    }

    #[test]
    fn lists_windows_drives() {
        let drives = list_drives_inner().expect("list drives");
        assert!(!drives.is_empty(), "expected at least one drive");
        assert!(
            drives
                .iter()
                .any(|d| d.mount.to_ascii_uppercase().starts_with("C:")),
            "expected the system drive: {drives:?}"
        );
        assert!(disk_for_path("C:\\").is_some());
    }
}
