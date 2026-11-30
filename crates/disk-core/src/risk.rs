//! Local, filesystem-free risk assessment for a single file or folder.
//!
//! The engine is pure: it never touches the filesystem, never canonicalizes paths and
//! never resolves links. It only reads the metadata the caller already has in
//! [`RiskInput`]. The only clock read decides whether a file in a personal folder was
//! modified within the last week.
//!
//! Path matching is case-insensitive, treats `/` and `\` as equivalent and works on
//! whole components, so `\Windows` matches `C:\Windows\System32` but not `C:\Windows.old`
//! or a project folder that happens to be called "Windows".

use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};

use crate::category::{is_game_library_path, Category};
use crate::groups::GroupKind;

/// Maximum number of reasons and signals kept per assessment.
const MAX_ITEMS: usize = 4;

/// Files in personal folders newer than this are considered recently modified.
const RECENT_WINDOW: Duration = Duration::from_secs(7 * 24 * 60 * 60);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RiskLevel {
    Safe,
    Caution,
    Risky,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RiskAssessment {
    pub level: RiskLevel,
    pub reasons: Vec<String>,
    pub signals: Vec<String>,
}

/// Metadata the caller already has for one file or directory.
///
/// The engine performs no I/O, so everything it may consider must be present here.
#[derive(Debug, Clone, Copy)]
pub struct RiskInput<'a> {
    /// Full path of the item (display form; case and separators are normalized here).
    pub path: &'a str,
    /// File or directory name. Empty means "take the last path component".
    pub name: &'a str,
    pub is_dir: bool,
    pub size: u64,
    pub category: Category,
    pub modified: Option<SystemTime>,
    /// Smart-group kind or label, when the item belongs to one (e.g. "steam", "project").
    pub group: Option<&'a str>,
    pub is_running: bool,
    pub is_scan_root: bool,
}

/// Assess one item. Deterministic for a given input (the recency rule is relative to the
/// current clock, as the API carries no separate "now").
pub fn assess(input: &RiskInput<'_>) -> RiskAssessment {
    let normalized = normalize_path(input.path);
    let comps = components(&normalized);
    let rel = relative_components(&comps);
    let name = if input.name.is_empty() {
        basename(&normalized)
    } else {
        input.name.to_lowercase()
    };
    let ext = extension(&name);

    let mut risky = Findings::default();
    let mut safe = Findings::default();
    let mut caution = Findings::default();

    // The knowledge base goes first so its human wording wins when a rule shares its key.
    if let Some(knowledge) = knowledge_for(&name, rel) {
        let bucket = match knowledge.level {
            RiskLevel::Risky => &mut risky,
            RiskLevel::Safe => &mut safe,
            RiskLevel::Caution | RiskLevel::Unknown => &mut caution,
        };
        bucket.add(knowledge.key, knowledge.reason, knowledge.signals);
    }

    // --- Risky -------------------------------------------------------------------
    if input.is_scan_root {
        risky.add(
            "scan_root",
            "This is the scan root; deleting it would remove the entire scanned tree.",
            &["scan-root"],
        );
    }
    if input.is_running {
        risky.add(
            "running",
            "Currently running; deleting it may fail or destabilize the running application.",
            &["running"],
        );
    }

    let windows_dir = first_is(rel, "windows");
    let windows_temp = windows_dir && rel.get(1).is_some_and(|component| *component == "temp");
    let program_files = first_is(rel, "program files") || first_is(rel, "program files (x86)");
    let system_binary_location = (windows_dir && !windows_temp) || program_files;

    if windows_dir && !windows_temp {
        risky.add(
            "windows_dir",
            "Inside the Windows system directory.",
            &["system"],
        );
    }
    if program_files {
        risky.add(
            "program_files",
            "Inside Program Files; installed applications manage these files.",
            &["system"],
        );
    }
    if has_prefix(rel, &["programdata", "microsoft"]) {
        risky.add(
            "programdata_microsoft",
            "Microsoft ProgramData folder; system components and services depend on it.",
            &["system"],
        );
    }
    if first_is(rel, "recovery") {
        risky.add(
            "recovery",
            "Protected Windows recovery data.",
            &["system", "protected"],
        );
    }
    if first_is(rel, "system volume information") {
        risky.add(
            "system_volume_information",
            "System Volume Information holds restore points and indexes managed by Windows.",
            &["system", "protected"],
        );
    }
    if first_is(rel, "boot") {
        risky.add(
            "boot_dir",
            "Windows boot files; removing them can prevent the system from starting.",
            &["system", "boot"],
        );
    }
    if first_is(rel, "efi") {
        risky.add(
            "efi",
            "EFI system partition files required to boot the machine.",
            &["system", "boot"],
        );
    }
    if first_is(rel, "$windows.~bt") || first_is(rel, "$windows.~ws") {
        risky.add(
            "windows_upgrade",
            "Windows upgrade staging folder; removing it can break upgrades or rollback.",
            &["system"],
        );
    }
    if rel.contains(&"$recycle.bin") {
        risky.add(
            "recycle_bin",
            "Recycle Bin storage; empty the Recycle Bin from Windows instead of deleting it.",
            &["protected"],
        );
    }

    if let Some(ext) = ext.as_deref() {
        if matches!(ext, "sys" | "drv" | "efi") {
            risky.add(
                "driver",
                "Kernel driver or firmware file; removing it can break device support or boot.",
                &["system", "driver"],
            );
        }
        if matches!(ext, "dll" | "exe" | "ocx" | "cpl" | "scr" | "com") && system_binary_location {
            risky.add(
                "system_binary",
                "Executable or library inside a system location; removing it can break installed software or Windows.",
                &["system", "binary"],
            );
        }
    }

    // --- Safe --------------------------------------------------------------------
    if windows_temp {
        safe.add(
            "windows_temp",
            "Windows temporary folder; its contents can be cleared safely.",
            &["temp"],
        );
    }
    if contains_sequence(rel, &["appdata", "local", "temp"]) {
        safe.add(
            "user_temp",
            "User temporary folder; Windows and applications recreate these files as needed.",
            &["temp"],
        );
    }
    if is_posix_tmp(&normalized) {
        safe.add(
            "posix_tmp",
            "System temporary directory; its contents are disposable.",
            &["temp"],
        );
    }
    if is_browser_cache(rel) {
        safe.add(
            "browser_cache",
            "Browser cache folder; the browser rebuilds it automatically.",
            &["cache", "regenerable"],
        );
    }
    if rel.contains(&"node_modules") {
        safe.add(
            "node_modules",
            "Node.js dependency folder; regenerate it with npm install.",
            &["regenerable"],
        );
    }
    if rel.contains(&"target") {
        safe.add(
            "target",
            "Rust build output; regenerate it with cargo build.",
            &["regenerable"],
        );
    }
    if rel.contains(&"__pycache__") {
        safe.add(
            "__pycache__",
            "Python bytecode cache; Python regenerates it on import.",
            &["regenerable"],
        );
    }
    if contains_sequence(rel, &[".gradle", "caches"]) {
        safe.add(
            "gradle_caches",
            "Gradle dependency cache; regenerate it on the next build.",
            &["cache", "regenerable"],
        );
    }
    if rel.contains(&".pytest_cache") {
        safe.add(
            "pytest_cache",
            "pytest cache; recreated on the next test run.",
            &["cache", "regenerable"],
        );
    }
    if rel.contains(&".mypy_cache") {
        safe.add(
            "mypy_cache",
            "mypy cache; recreated on the next type check.",
            &["cache", "regenerable"],
        );
    }

    // --- Caution -----------------------------------------------------------------
    if rel.contains(&".git") {
        caution.add(
            "git",
            "Git repository metadata; deleting it loses local history.",
            &["vcs"],
        );
    }
    if rel.contains(&".svn") {
        caution.add(
            "svn",
            "Subversion metadata; deleting it loses local history.",
            &["vcs"],
        );
    }
    if rel.contains(&".hg") {
        caution.add(
            "hg",
            "Mercurial metadata; deleting it loses local history.",
            &["vcs"],
        );
    }

    let user_folder = is_user_folder(rel);
    if user_folder {
        caution.add(
            "user_data",
            "Inside a personal folder (Documents, Desktop, Pictures, Videos or Music).",
            &["user-data"],
        );
    }
    if rel.contains(&"appdata") {
        // Temp folders and browser caches are Safe and outrank this rule.
        caution.add(
            "appdata",
            "Inside AppData; may hold application settings or user data.",
            &["app-data"],
        );
    }
    if input.category == Category::Games
        || input.group.is_some_and(is_game_group)
        || is_game_library_path(&normalized)
    {
        caution.add(
            "game_data",
            "Inside a game library; the game may need repair or a full re-download.",
            &["game-data"],
        );
    }

    if let Some(ext) = ext.as_deref() {
        if matches!(ext, "dll" | "ocx") && !system_binary_location {
            caution.add(
                "dll_outside",
                "Library file outside Windows and Program Files; may belong to a portable or third-party application.",
                &["binary"],
            );
        }

        let in_downloads = rel.contains(&"downloads");
        if matches!(ext, "exe" | "msi" | "msix") && in_downloads {
            caution.add(
                "installer",
                "Installer in the Downloads folder; you may still need it to install or repair the application.",
                &["installer"],
            );
        } else if ext == "exe" && !program_files && !windows_dir {
            caution.add(
                "exe_outside",
                "Executable outside Program Files; check whether it is a portable application or an installer.",
                &["binary"],
            );
        }
    }

    if user_folder && is_recent(input.modified) {
        caution.add(
            "recent",
            "Modified within the last 7 days; it may still be in active use.",
            &["recent"],
        );
    }

    // Unknown files inside a tracked project have no dedicated rule yet.
    if risky.is_empty() && safe.is_empty() && caution.is_empty() && input.group.is_some() {
        caution.add(
            "project_group",
            "Inside a tracked project or group folder; verify it is not source or user data.",
            &["project"],
        );
    }

    if !risky.is_empty() {
        return risky.finish(RiskLevel::Risky);
    }
    if !safe.is_empty() {
        return safe.finish(RiskLevel::Safe);
    }
    if !caution.is_empty() {
        return caution.finish(RiskLevel::Caution);
    }

    RiskAssessment {
        level: RiskLevel::Unknown,
        reasons: vec![
            "No known risk pattern matched; review this item before deleting it.".to_string(),
        ],
        signals: vec!["unverified".to_string()],
    }
}

// ---------------------------------------------------------------------------
// Knowledge base
// ---------------------------------------------------------------------------

struct Knowledge {
    /// Lowercase file or directory name.
    name: &'static str,
    /// Stable rule key so the knowledge base and a rule never duplicate a reason.
    key: &'static str,
    level: RiskLevel,
    reason: &'static str,
    signals: &'static [&'static str],
}

const KNOWLEDGE: &[Knowledge] = &[
    Knowledge {
        name: "pagefile.sys",
        key: "pagefile",
        level: RiskLevel::Risky,
        reason:
            "Windows page file managed by the system; resize virtual memory instead of deleting it.",
        signals: &["system", "protected"],
    },
    Knowledge {
        name: "hiberfil.sys",
        key: "hiberfil",
        level: RiskLevel::Risky,
        reason: "Hibernation file used by Windows; disable hibernation to reclaim the space.",
        signals: &["system", "protected"],
    },
    Knowledge {
        name: "swapfile.sys",
        key: "swapfile",
        level: RiskLevel::Risky,
        reason: "Windows swap file used by modern applications; managed by the system.",
        signals: &["system", "protected"],
    },
    Knowledge {
        name: "ntuser.dat",
        key: "ntuser",
        level: RiskLevel::Risky,
        reason: "Per-user registry hive; deleting it can break the user profile.",
        signals: &["system", "config"],
    },
    Knowledge {
        name: "bootmgr",
        key: "bootmgr",
        level: RiskLevel::Risky,
        reason: "Windows boot manager; deleting it prevents the system from starting.",
        signals: &["system", "boot"],
    },
    Knowledge {
        name: "bcd",
        key: "bcd",
        level: RiskLevel::Risky,
        reason: "Boot configuration data; deleting it can make Windows unbootable.",
        signals: &["system", "boot"],
    },
    Knowledge {
        name: "thumbs.db",
        key: "thumbs_db",
        level: RiskLevel::Safe,
        reason: "Explorer thumbnail cache; Windows regenerates it automatically.",
        signals: &["cache", "regenerable"],
    },
    Knowledge {
        name: "desktop.ini",
        key: "desktop_ini",
        level: RiskLevel::Caution,
        reason: "Folder appearance settings; deleting it may reset customized folder views.",
        signals: &["config"],
    },
    Knowledge {
        name: "$recycle.bin",
        key: "recycle_bin",
        level: RiskLevel::Risky,
        reason: "Recycle Bin storage; empty the Recycle Bin from Windows instead of deleting it.",
        signals: &["protected"],
    },
    Knowledge {
        name: "system volume information",
        key: "system_volume_information",
        level: RiskLevel::Risky,
        reason: "System Volume Information holds restore points and indexes managed by Windows.",
        signals: &["system", "protected"],
    },
    Knowledge {
        name: "node_modules",
        key: "node_modules",
        level: RiskLevel::Safe,
        reason: "Node.js dependency folder; regenerate it with npm install.",
        signals: &["regenerable"],
    },
    Knowledge {
        name: "target",
        key: "target",
        level: RiskLevel::Safe,
        reason: "Rust build output; regenerate it with cargo build.",
        signals: &["regenerable"],
    },
    Knowledge {
        name: "__pycache__",
        key: "__pycache__",
        level: RiskLevel::Safe,
        reason: "Python bytecode cache; Python regenerates it on import.",
        signals: &["cache", "regenerable"],
    },
    Knowledge {
        name: ".git",
        key: "git",
        level: RiskLevel::Caution,
        reason: "Git repository metadata; deleting it loses local history.",
        signals: &["vcs"],
    },
];

/// Exact name first, then the deepest matching path component.
fn knowledge_for(name: &str, rel: &[&str]) -> Option<&'static Knowledge> {
    if let Some(knowledge) = KNOWLEDGE.iter().find(|entry| entry.name == name) {
        return Some(knowledge);
    }
    rel.iter()
        .rev()
        .find_map(|component| KNOWLEDGE.iter().find(|entry| entry.name == *component))
}

// ---------------------------------------------------------------------------
// Findings
// ---------------------------------------------------------------------------

#[derive(Default)]
struct Findings {
    keys: Vec<&'static str>,
    reasons: Vec<String>,
    signals: Vec<String>,
}

impl Findings {
    fn is_empty(&self) -> bool {
        self.reasons.is_empty()
    }

    /// Add one finding. Duplicate keys and duplicate signals are dropped; both lists are
    /// capped so a pathological path cannot produce an unbounded assessment.
    fn add(&mut self, key: &'static str, reason: &str, signals: &[&str]) {
        if self.keys.contains(&key) {
            return;
        }
        self.keys.push(key);

        if self.reasons.len() < MAX_ITEMS {
            self.reasons.push(reason.to_string());
        }
        for signal in signals {
            if self.signals.len() >= MAX_ITEMS {
                break;
            }
            if !self.signals.iter().any(|existing| existing == signal) {
                self.signals.push((*signal).to_string());
            }
        }
    }

    fn finish(self, level: RiskLevel) -> RiskAssessment {
        RiskAssessment {
            level,
            reasons: self.reasons,
            signals: self.signals,
        }
    }
}

// ---------------------------------------------------------------------------
// Path helpers (no filesystem access)
// ---------------------------------------------------------------------------

/// Lowercase and unify separators. Trailing separators are dropped except for roots.
fn normalize_path(path: &str) -> String {
    let mut normalized = path.trim().replace('/', "\\").to_lowercase();
    while normalized.len() > 3 && normalized.ends_with('\\') {
        normalized.pop();
    }
    normalized
}

fn components(path: &str) -> Vec<&str> {
    path.split('\\')
        .filter(|component| !component.is_empty())
        .collect()
}

/// Drop a leading `C:` so rules can reason about drive-relative location.
fn relative_components<'a>(comps: &'a [&'a str]) -> &'a [&'a str] {
    match comps.first() {
        Some(first) if is_drive(first) => &comps[1..],
        _ => comps,
    }
}

fn is_drive(component: &str) -> bool {
    let bytes = component.as_bytes();
    bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

fn basename(path: &str) -> String {
    path.rsplit('\\').next().unwrap_or_default().to_lowercase()
}

fn extension(name: &str) -> Option<String> {
    let (stem, ext) = name.rsplit_once('.')?;
    if stem.is_empty() || ext.is_empty() || ext.len() > 12 {
        return None;
    }
    Some(ext.to_ascii_lowercase())
}

fn first_is(rel: &[&str], name: &str) -> bool {
    rel.first().is_some_and(|component| *component == name)
}

fn has_prefix(rel: &[&str], prefix: &[&str]) -> bool {
    rel.len() >= prefix.len() && rel[..prefix.len()] == prefix[..]
}

fn contains_sequence(rel: &[&str], sequence: &[&str]) -> bool {
    !sequence.is_empty() && rel.windows(sequence.len()).any(|window| window == sequence)
}

fn is_posix_tmp(normalized: &str) -> bool {
    normalized == "\\tmp"
        || normalized.starts_with("\\tmp\\")
        || normalized == "\\var\\tmp"
        || normalized.starts_with("\\var\\tmp\\")
}

fn is_user_folder(rel: &[&str]) -> bool {
    rel.iter().any(|component| {
        matches!(
            *component,
            "documents" | "desktop" | "pictures" | "videos" | "music"
        )
    })
}

fn is_browser_cache(rel: &[&str]) -> bool {
    let has_cache = rel
        .iter()
        .any(|component| matches!(*component, "cache" | "cache2"));
    let is_browser = rel.iter().any(|component| {
        matches!(
            *component,
            "chrome" | "edge" | "firefox" | "brave-browser" | "opera" | "vivaldi"
        )
    });
    has_cache && is_browser
}

fn is_game_group(group: &str) -> bool {
    GroupKind::parse(group).is_some_and(GroupKind::is_game)
}

fn is_recent(modified: Option<SystemTime>) -> bool {
    let Some(modified) = modified else {
        return false;
    };
    // A timestamp in the future (clock skew) is treated as recent, which is the
    // conservative answer.
    modified.elapsed().map_or(true, |age| age < RECENT_WINDOW)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base<'a>(path: &'a str, name: &'a str) -> RiskInput<'a> {
        RiskInput {
            path,
            name,
            is_dir: false,
            size: 4096,
            category: Category::Other,
            modified: None,
            group: None,
            is_running: false,
            is_scan_root: false,
        }
    }

    fn assess_path(path: &str, name: &str) -> RiskAssessment {
        assess(&base(path, name))
    }

    fn has_signal(assessment: &RiskAssessment, signal: &str) -> bool {
        assessment.signals.iter().any(|s| s == signal)
    }

    fn has_reason(assessment: &RiskAssessment, needle: &str) -> bool {
        assessment.reasons.iter().any(|r| r.contains(needle))
    }

    #[test]
    fn system32_dll_is_risky() {
        let input = RiskInput {
            category: Category::System,
            ..base(r"C:\Windows\System32\kernel32.dll", "kernel32.dll")
        };
        let result = assess(&input);
        assert_eq!(result.level, RiskLevel::Risky);
        assert!(has_signal(&result, "system"));
        assert!(has_reason(&result, "Windows system directory"));
    }

    #[test]
    fn windows_temp_is_safe_even_for_dll() {
        let result = assess_path(
            r"C:\Windows\Temp\installer-helper.dll",
            "installer-helper.dll",
        );
        assert_eq!(result.level, RiskLevel::Safe);
        assert!(has_signal(&result, "temp"));
    }

    #[test]
    fn user_temp_is_safe() {
        let result = assess_path(
            r"C:\Users\Alice\AppData\Local\Temp\build-cache.tmp",
            "build-cache.tmp",
        );
        assert_eq!(result.level, RiskLevel::Safe);
        assert!(has_signal(&result, "temp"));
    }

    #[test]
    fn documents_file_is_caution() {
        let result = assess_path(r"C:\Users\Alice\Documents\thesis.docx", "thesis.docx");
        assert_eq!(result.level, RiskLevel::Caution);
        assert!(has_signal(&result, "user-data"));
    }

    #[test]
    fn node_modules_is_safe_and_regenerable() {
        let result = assess_path(r"F:\code\shop\node_modules\react\index.js", "index.js");
        assert_eq!(result.level, RiskLevel::Safe);
        assert!(has_signal(&result, "regenerable"));
        assert!(has_reason(&result, "npm install"));
    }

    #[test]
    fn git_metadata_is_caution() {
        let result = assess_path(r"F:\code\shop\.git\config", "config");
        assert_eq!(result.level, RiskLevel::Caution);
        assert!(has_signal(&result, "vcs"));
        assert!(has_reason(&result, "history"));
    }

    #[test]
    fn program_files_executable_is_risky() {
        let input = RiskInput {
            category: Category::Applications,
            ..base(r"C:\Program Files\Some App\app.exe", "app.exe")
        };
        let result = assess(&input);
        assert_eq!(result.level, RiskLevel::Risky);
        assert!(has_reason(&result, "Program Files"));
    }

    #[test]
    fn running_executable_is_risky() {
        let input = RiskInput {
            is_running: true,
            ..base(r"D:\Portable\util.exe", "util.exe")
        };
        let result = assess(&input);
        assert_eq!(result.level, RiskLevel::Risky);
        assert!(has_signal(&result, "running"));
    }

    #[test]
    fn pagefile_is_risky() {
        let result = assess_path(r"C:\pagefile.sys", "pagefile.sys");
        assert_eq!(result.level, RiskLevel::Risky);
        assert!(has_reason(&result, "page file"));
    }

    #[test]
    fn game_data_is_caution() {
        let input = RiskInput {
            category: Category::Games,
            group: Some("steam"),
            ..base(
                r"D:\SteamLibrary\steamapps\common\Some Game\data.pak",
                "data.pak",
            )
        };
        let result = assess(&input);
        assert_eq!(result.level, RiskLevel::Caution);
        assert!(has_signal(&result, "game-data"));
    }

    #[test]
    fn unknown_file_is_unknown() {
        let result = assess_path(r"F:\misc\notes.txt", "notes.txt");
        assert_eq!(result.level, RiskLevel::Unknown);
        assert!(!result.reasons.is_empty());
    }

    #[test]
    fn scan_root_is_risky() {
        let input = RiskInput {
            is_dir: true,
            is_scan_root: true,
            ..base(r"F:\Backup", "Backup")
        };
        let result = assess(&input);
        assert_eq!(result.level, RiskLevel::Risky);
        assert!(has_signal(&result, "scan-root"));
    }

    #[test]
    fn path_matching_is_case_and_separator_insensitive() {
        let dll = assess_path(r"C:/WINDOWS/SYSTEM32/ADVAPI32.DLL", "ADVAPI32.DLL");
        assert_eq!(dll.level, RiskLevel::Risky);

        let temp = assess_path(r"c:/WiNdOwS/TeMp/report.tmp", "report.tmp");
        assert_eq!(temp.level, RiskLevel::Safe);
    }

    #[test]
    fn posix_paths_are_supported() {
        let documents = assess_path("/home/alice/Documents/report.pdf", "report.pdf");
        assert_eq!(documents.level, RiskLevel::Caution);
        assert!(has_signal(&documents, "user-data"));

        let tmp = assess_path("/tmp/build/out.o", "out.o");
        assert_eq!(tmp.level, RiskLevel::Safe);
        assert!(has_signal(&tmp, "temp"));
    }

    #[test]
    fn recycle_bin_is_risky() {
        let input = RiskInput {
            is_dir: true,
            ..base(r"C:\$Recycle.Bin\S-1-5-21-1", "S-1-5-21-1")
        };
        let result = assess(&input);
        assert_eq!(result.level, RiskLevel::Risky);
        assert!(has_reason(&result, "Recycle Bin"));
    }

    #[test]
    fn thumbnail_and_desktop_ini_are_handled() {
        let thumbs = assess_path(r"C:\Users\Alice\Pictures\Thumbs.db", "Thumbs.db");
        assert_eq!(thumbs.level, RiskLevel::Safe);
        assert!(has_signal(&thumbs, "regenerable"));

        let desktop = assess_path(r"C:\Users\Alice\Documents\desktop.ini", "desktop.ini");
        assert_eq!(desktop.level, RiskLevel::Caution);
        assert!(has_signal(&desktop, "config"));
    }

    #[test]
    fn portable_dll_is_caution() {
        let result = assess_path(r"D:\Tools\plugin.dll", "plugin.dll");
        assert_eq!(result.level, RiskLevel::Caution);
        assert!(has_reason(&result, "Library file"));
    }

    #[test]
    fn installer_in_downloads_is_caution() {
        let result = assess_path(r"C:\Users\Alice\Downloads\setup.exe", "setup.exe");
        assert_eq!(result.level, RiskLevel::Caution);
        assert!(has_signal(&result, "installer"));
        assert!(has_reason(&result, "Installer"));
    }

    #[test]
    fn recent_user_file_is_caution() {
        let input = RiskInput {
            modified: Some(SystemTime::now() - Duration::from_secs(24 * 60 * 60)),
            ..base(r"C:\Users\Alice\Documents\budget.xlsx", "budget.xlsx")
        };
        let result = assess(&input);
        assert_eq!(result.level, RiskLevel::Caution);
        assert!(has_signal(&result, "recent"));
        assert!(has_reason(&result, "last 7 days"));
    }

    #[test]
    fn unknown_in_project_group_is_caution() {
        let input = RiskInput {
            group: Some("project"),
            ..base(r"F:\code\shop\src\main.rs", "main.rs")
        };
        let result = assess(&input);
        assert_eq!(result.level, RiskLevel::Caution);
        assert!(has_signal(&result, "project"));
    }

    #[test]
    fn browser_cache_is_safe() {
        let result = assess_path(
            r"C:\Users\Alice\AppData\Local\Google\Chrome\User Data\Default\Cache\data_0",
            "data_0",
        );
        assert_eq!(result.level, RiskLevel::Safe);
        assert!(has_signal(&result, "regenerable"));
    }

    #[test]
    fn appdata_settings_are_caution() {
        let result = assess_path(
            r"C:\Users\Alice\AppData\Roaming\SomeApp\settings.json",
            "settings.json",
        );
        assert_eq!(result.level, RiskLevel::Caution);
        assert!(has_signal(&result, "app-data"));
    }

    #[test]
    fn system_driver_is_risky() {
        let input = RiskInput {
            category: Category::System,
            ..base(r"C:\Windows\System32\drivers\disk.sys", "disk.sys")
        };
        let result = assess(&input);
        assert_eq!(result.level, RiskLevel::Risky);
        assert!(has_signal(&result, "driver"));
    }

    #[test]
    fn reasons_and_signals_are_capped() {
        let input = RiskInput {
            category: Category::System,
            is_scan_root: true,
            is_running: true,
            ..base(r"C:\Windows\System32\drivers\foo.sys", "foo.sys")
        };
        let result = assess(&input);
        assert_eq!(result.level, RiskLevel::Risky);
        assert!(result.reasons.len() <= MAX_ITEMS);
        assert!(result.signals.len() <= MAX_ITEMS);
    }
}
