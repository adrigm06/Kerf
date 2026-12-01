use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::Instant;

use kerf_core::dedup::{DedupProgress, DuplicateGroup};
use kerf_core::{ScanProgress, SizeMeasure, Tree};
use serde::{Deserialize, Serialize};

use crate::ai::AiState;
use crate::confirm::Confirmations;

pub struct AppState {
    pub inner: Arc<Inner>,
}

impl AppState {
    pub fn new() -> Self {
        Self::with_startup(None)
    }

    pub fn with_startup(startup: Option<String>) -> Self {
        Self {
            inner: Inner::new(startup),
        }
    }
}

impl Default for AppState {
    fn default() -> Self {
        Self::new()
    }
}

pub struct Inner {
    pub tree: RwLock<Option<Tree>>,
    pub scan: Mutex<Option<Arc<ScanJob>>>,
    pub settings: Mutex<Settings>,
    pub settings_path: PathBuf,
    pub delete_lock: Mutex<()>,
    pub deleting: AtomicBool,
    /// Pending ticket for a permanent delete, issued after the typed phrase.
    pub permanent: Confirmations,
    pub ai: AiState,
    /// Folder passed with `--scan` on startup, consumed once by the UI.
    pub startup_scan: Mutex<Option<String>>,
    pub duplicates: Mutex<Option<Arc<DedupJob>>>,
    pub delete_progress: DeleteProgress,
}

#[derive(Default)]
pub struct DeleteProgress {
    running: AtomicBool,
    total: AtomicUsize,
    done: AtomicUsize,
    current: Mutex<String>,
}

impl DeleteProgress {
    pub fn start(&self, total: usize) {
        self.running.store(true, Ordering::SeqCst);
        self.total.store(total, Ordering::SeqCst);
        self.done.store(0, Ordering::SeqCst);
        if let Ok(mut current) = self.current.lock() {
            current.clear();
        }
    }

    pub fn item(&self, index: usize, total: usize, path: &Path) {
        self.total.store(total, Ordering::SeqCst);
        self.done.store(index, Ordering::SeqCst);
        if let Ok(mut current) = self.current.lock() {
            *current = path.to_string_lossy().into_owned();
        }
    }

    pub fn finish(&self) {
        self.running.store(false, Ordering::SeqCst);
        if let Ok(mut current) = self.current.lock() {
            current.clear();
        }
    }

    pub fn snapshot(&self) -> (bool, usize, usize, String) {
        (
            self.running.load(Ordering::SeqCst),
            self.total.load(Ordering::SeqCst),
            self.done.load(Ordering::SeqCst),
            self.current
                .lock()
                .map(|current| current.clone())
                .unwrap_or_default(),
        )
    }
}

pub struct ScanJob {
    pub progress: Arc<ScanProgress>,
    pub finished: AtomicBool,
    pub cancelled: AtomicBool,
    pub error: Mutex<Option<String>>,
    pub root: String,
}

pub struct DedupJob {
    pub progress: Arc<DedupProgress>,
    pub finished: AtomicBool,
    pub cancelled: AtomicBool,
    pub error: Mutex<Option<String>>,
    pub results: Mutex<Option<Vec<DuplicateGroup>>>,
    pub min_size: u64,
    pub started: Instant,
}

impl DedupJob {
    pub fn new(min_size: u64) -> Self {
        Self {
            progress: Arc::new(DedupProgress::default()),
            finished: AtomicBool::new(false),
            cancelled: AtomicBool::new(false),
            error: Mutex::new(None),
            results: Mutex::new(None),
            min_size,
            started: Instant::now(),
        }
    }

    pub fn finish(&self) {
        self.finished.store(true, Ordering::SeqCst);
    }

    pub fn is_finished(&self) -> bool {
        self.finished.load(Ordering::SeqCst)
    }

    pub fn cancel(&self) {
        self.progress.cancel();
    }
}

impl ScanJob {
    pub fn new(root: String) -> Self {
        Self {
            progress: Arc::new(ScanProgress::new()),
            finished: AtomicBool::new(false),
            cancelled: AtomicBool::new(false),
            error: Mutex::new(None),
            root,
        }
    }

    pub fn finish(&self) {
        self.finished.store(true, Ordering::SeqCst);
    }

    pub fn is_finished(&self) -> bool {
        self.finished.load(Ordering::SeqCst)
    }
}

impl Inner {
    pub fn new(startup_scan: Option<String>) -> Arc<Self> {
        let settings_path = settings_path();
        let data_dir = settings_path
            .parent()
            .map(|path| path.to_path_buf())
            .unwrap_or_else(|| PathBuf::from("."));
        let settings = load_settings(&settings_path);
        Arc::new(Self {
            tree: RwLock::new(None),
            scan: Mutex::new(None),
            settings: Mutex::new(settings),
            settings_path,
            delete_lock: Mutex::new(()),
            deleting: AtomicBool::new(false),
            permanent: Confirmations::default(),
            ai: AiState::new(data_dir),
            startup_scan: Mutex::new(startup_scan),
            duplicates: Mutex::new(None),
            delete_progress: DeleteProgress::default(),
        })
    }

    /// Returns the startup folder once, so a reload does not scan it again.
    pub fn take_startup_scan(&self) -> Option<String> {
        self.startup_scan
            .lock()
            .ok()
            .and_then(|mut guard| guard.take())
    }

    pub fn settings(&self) -> Settings {
        self.settings.lock().map(|s| s.clone()).unwrap_or_default()
    }

    pub fn save_settings(&self) -> Result<(), String> {
        let settings = self.settings();
        if let Some(parent) = self.settings_path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let json = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
        std::fs::write(&self.settings_path, json).map_err(|e| e.to_string())
    }

    pub fn has_running_scan(&self) -> bool {
        self.scan
            .lock()
            .ok()
            .and_then(|s| s.clone())
            .is_some_and(|j| !j.is_finished())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// 0 = automatic.
    pub threads: usize,
    pub gentle: bool,
    pub grouping: bool,
    pub custom_groups: Vec<String>,
    pub last_root: Option<String>,
    /// Logical or allocated bytes for new scans.
    pub measure: SizeMeasure,
    /// Count hard-linked files once.
    pub dedupe_hardlinks: bool,
    /// Simulate deletions without touching disk.
    pub dry_run: bool,
    /// Additional user-protected paths.
    pub protected_paths: Vec<String>,
    /// UI language: "en" or "es".
    pub language: String,
    /// Ask GitHub for a newer release at most once a day.
    pub check_updates: bool,
    /// RFC 3339 timestamp of the last update check, successful or not.
    pub last_update_check: Option<String>,
    /// Release the user asked to be reminded about later.
    pub dismissed_version: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            threads: 0,
            gentle: false,
            grouping: true,
            custom_groups: Vec::new(),
            last_root: None,
            measure: SizeMeasure::Logical,
            dedupe_hardlinks: true,
            dry_run: false,
            protected_paths: Vec::new(),
            language: "es".to_string(),
            check_updates: true,
            last_update_check: None,
            dismissed_version: None,
        }
    }
}

impl Settings {
    pub fn sanitize(&mut self) {
        self.threads = self.threads.min(32);
        self.language = if self.language == "en" {
            "en".into()
        } else {
            "es".into()
        };
        self.custom_groups.retain(|p| !p.trim().is_empty());
        let mut seen = Vec::new();
        self.custom_groups.retain(|p| {
            let key = normalize(p);
            if key.is_empty() || seen.contains(&key) {
                false
            } else {
                seen.push(key);
                true
            }
        });
        if let Some(root) = &self.last_root {
            if root.trim().is_empty() {
                self.last_root = None;
            }
        }
        self.protected_paths.retain(|p| !p.trim().is_empty());
        let mut seen = Vec::new();
        self.protected_paths.retain(|p| {
            let key = normalize(p);
            if key.is_empty() || seen.contains(&key) {
                false
            } else {
                seen.push(key);
                true
            }
        });
    }
}

pub fn normalize(path: &str) -> String {
    let mut s = path.replace('/', "\\").to_lowercase();
    while s.len() > 3 && s.ends_with('\\') {
        s.pop();
    }
    s
}

fn settings_path() -> PathBuf {
    kerf_core::paths::data_dir("APPDATA").join("settings.json")
}

fn load_settings(path: &PathBuf) -> Settings {
    let mut settings = std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<Settings>(&s).ok())
        .unwrap_or_default();
    settings.sanitize();
    settings
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn delete_progress_tracks_the_current_item() {
        let progress = DeleteProgress::default();
        progress.start(2);
        progress.item(0, 2, Path::new(r"C:\a"));
        let (running, total, done, current) = progress.snapshot();
        assert!(running);
        assert_eq!(total, 2);
        assert_eq!(done, 0);
        assert_eq!(current, r"C:\a");
        progress.finish();
        let (running, _, _, current) = progress.snapshot();
        assert!(!running);
        assert!(current.is_empty());
    }
}
