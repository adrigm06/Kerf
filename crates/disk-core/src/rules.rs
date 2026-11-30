//! User-editable rules loaded from `%APPDATA%\DiskManager\rules`.
//!
//! Defaults are embedded and copied on first run. Rules are deliberately
//! optional: an empty/missing rule file leaves the built-in classifier,
//! grouping and safety behavior untouched.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use globset::{GlobBuilder, GlobMatcher};
use serde::{Deserialize, Serialize};

use crate::category::Category;
use crate::groups::GroupKind;

pub const DEFAULT_CATEGORIES: &str = include_str!("../rules/categories.toml");
pub const DEFAULT_GROUPS: &str = include_str!("../rules/groups.toml");
pub const DEFAULT_PROTECTED: &str = include_str!("../rules/protected.toml");
pub const DEFAULT_CLEANUP: &str = include_str!("../rules/cleanup.toml");

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct CategoriesFile {
    /// category key -> lowercase extensions
    pub extensions: HashMap<String, Vec<String>>,
    /// directory glob -> category key
    pub paths: Vec<PathRule>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct PathRule {
    pub pattern: String,
    pub category: String,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct GroupsFile {
    pub group: Vec<GroupRule>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct GroupRule {
    /// Directory glob. The matched directory becomes the group.
    pub pattern: String,
    #[serde(default = "default_group_kind")]
    pub kind: String,
    #[serde(default = "default_category")]
    pub category: String,
    #[serde(default)]
    pub priority: i32,
}

fn default_group_kind() -> String {
    "custom".into()
}
fn default_category() -> String {
    "other".into()
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct ProtectedFile {
    pub protected: Vec<String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Risk {
    #[default]
    Low,
    Medium,
    High,
}

impl Risk {
    pub fn label(self) -> &'static str {
        match self {
            Risk::Low => "Low risk",
            Risk::Medium => "Medium risk",
            Risk::High => "High risk",
        }
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct CleanupRule {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub group_kind: Option<String>,
    #[serde(default)]
    pub min_age_days: u32,
    #[serde(default)]
    pub risk: Risk,
    #[serde(default)]
    pub requires_admin: bool,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct CleanupFile {
    pub rule: Vec<CleanupRule>,
}

#[derive(Debug, Clone, Default)]
pub struct Rules {
    pub categories: CategoriesFile,
    pub groups: GroupsFile,
    pub protected: ProtectedFile,
    pub cleanup: CleanupFile,
}

#[derive(Debug, Clone, Default)]
pub struct RulesLoad {
    pub rules: Rules,
    pub errors: Vec<String>,
    pub dir: PathBuf,
}

#[derive(Debug, Clone)]
pub struct CompiledGroupRule {
    pub matcher: GlobMatcher,
    pub kind: GroupKind,
    pub category: Category,
    pub priority: i32,
}

#[derive(Debug, Clone, Default)]
pub struct CompiledRules {
    pub category_paths: Vec<(GlobMatcher, Category)>,
    pub category_extensions: HashMap<String, Category>,
    pub group_rules: Vec<CompiledGroupRule>,
    pub protected: Vec<String>,
    pub cleanup: Vec<CleanupRule>,
}

impl CompiledRules {
    pub fn category_for_dir(&self, path: &Path) -> Option<Category> {
        if self.category_paths.is_empty() {
            return None;
        }
        let normalized = normalize_path(path);
        for (matcher, category) in self.category_paths.iter().rev() {
            if matcher.is_match(&normalized) || matcher.is_match(format!("{normalized}/")) {
                return Some(*category);
            }
        }
        None
    }

    pub fn category_for_file(&self, name: &str) -> Option<Category> {
        let extension = name.rsplit_once('.')?.1.to_ascii_lowercase();
        self.category_extensions.get(&extension).copied()
    }

    pub fn group_rule_for(&self, path: &Path) -> Option<&CompiledGroupRule> {
        if self.group_rules.is_empty() {
            return None;
        }
        let normalized = normalize_path(path);
        self.group_rules
            .iter()
            .find(|rule| rule.matcher.is_match(&normalized))
    }

    pub fn is_protected(&self, path: &Path) -> bool {
        let normalized = normalize_path(path);
        if normalized.is_empty() {
            return true;
        }
        if is_volume_root(&normalized) {
            return true;
        }
        for entry in &self.protected {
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

impl Rules {
    pub fn default_rules() -> Self {
        Self::parse_defaults().0
    }

    fn parse_defaults() -> (Self, Vec<String>) {
        let mut errors = Vec::new();
        let categories =
            parse_or_default::<CategoriesFile>(DEFAULT_CATEGORIES, "categories.toml", &mut errors);
        let groups = parse_or_default::<GroupsFile>(DEFAULT_GROUPS, "groups.toml", &mut errors);
        let protected =
            parse_or_default::<ProtectedFile>(DEFAULT_PROTECTED, "protected.toml", &mut errors);
        let cleanup = parse_or_default::<CleanupFile>(DEFAULT_CLEANUP, "cleanup.toml", &mut errors);
        (
            Self {
                categories,
                groups,
                protected,
                cleanup,
            },
            errors,
        )
    }

    /// Load user rules, creating default files on first run.
    pub fn load() -> RulesLoad {
        let dir = rules_dir();
        ensure_user_files(&dir);
        Self::load_from(&dir)
    }

    pub fn load_from(dir: &Path) -> RulesLoad {
        let mut errors = Vec::new();
        let categories = read_or_default::<CategoriesFile>(
            &dir.join("categories.toml"),
            DEFAULT_CATEGORIES,
            "categories.toml",
            &mut errors,
        );
        let groups = read_or_default::<GroupsFile>(
            &dir.join("groups.toml"),
            DEFAULT_GROUPS,
            "groups.toml",
            &mut errors,
        );
        let protected = read_or_default::<ProtectedFile>(
            &dir.join("protected.toml"),
            DEFAULT_PROTECTED,
            "protected.toml",
            &mut errors,
        );
        let cleanup = read_or_default::<CleanupFile>(
            &dir.join("cleanup.toml"),
            DEFAULT_CLEANUP,
            "cleanup.toml",
            &mut errors,
        );
        RulesLoad {
            rules: Self {
                categories,
                groups,
                protected,
                cleanup,
            },
            errors,
            dir: dir.to_path_buf(),
        }
    }

    pub fn compile(&self) -> (CompiledRules, Vec<String>) {
        let mut errors = Vec::new();
        let mut compiled = CompiledRules::default();

        for (key, extensions) in &self.categories.extensions {
            let category = match Category::parse(key) {
                Some(category) => category,
                None => {
                    errors.push(format!("categories.toml: unknown category `{key}`"));
                    continue;
                }
            };
            for extension in extensions {
                let extension = extension
                    .trim()
                    .trim_start_matches('.')
                    .to_ascii_lowercase();
                if !extension.is_empty() {
                    compiled.category_extensions.insert(extension, category);
                }
            }
        }
        for rule in &self.categories.paths {
            let Some(category) = Category::parse(&rule.category) else {
                errors.push(format!(
                    "categories.toml: unknown category `{}` for `{}`",
                    rule.category, rule.pattern
                ));
                continue;
            };
            match build_matcher(&rule.pattern) {
                Ok(matcher) => compiled.category_paths.push((matcher, category)),
                Err(error) => errors.push(format!(
                    "categories.toml: invalid pattern `{}`: {error}",
                    rule.pattern
                )),
            }
        }
        for rule in &self.groups.group {
            let Some(kind) = GroupKind::parse(&rule.kind) else {
                errors.push(format!(
                    "groups.toml: unknown kind `{}` for `{}`",
                    rule.kind, rule.pattern
                ));
                continue;
            };
            let Some(category) = Category::parse(&rule.category) else {
                errors.push(format!(
                    "groups.toml: unknown category `{}` for `{}`",
                    rule.category, rule.pattern
                ));
                continue;
            };
            match build_matcher(&rule.pattern) {
                Ok(matcher) => compiled.group_rules.push(CompiledGroupRule {
                    matcher,
                    kind,
                    category,
                    priority: rule.priority,
                }),
                Err(error) => errors.push(format!(
                    "groups.toml: invalid pattern `{}`: {error}",
                    rule.pattern
                )),
            }
        }
        for entry in &self.protected.protected {
            let normalized = normalize_pattern(entry);
            if !normalized.is_empty() {
                compiled.protected.push(normalized);
            }
        }
        compiled.cleanup = self.cleanup.rule.clone();
        (compiled, errors)
    }
}

pub fn data_dir() -> PathBuf {
    std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("LOCALAPPDATA").map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from("."))
        .join("DiskManager")
}

pub fn rules_dir() -> PathBuf {
    data_dir().join("rules")
}

pub fn ensure_user_files(dir: &Path) {
    if std::fs::create_dir_all(dir).is_err() {
        return;
    }
    for (name, contents) in [
        ("categories.toml", DEFAULT_CATEGORIES),
        ("groups.toml", DEFAULT_GROUPS),
        ("protected.toml", DEFAULT_PROTECTED),
        ("cleanup.toml", DEFAULT_CLEANUP),
    ] {
        let path = dir.join(name);
        if !path.exists() {
            let _ = std::fs::write(path, contents);
        }
    }
}

fn read_or_default<T: for<'de> Deserialize<'de> + Default>(
    path: &Path,
    default: &str,
    label: &str,
    errors: &mut Vec<String>,
) -> T {
    let text = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(_) => default.to_string(),
    };
    match toml::from_str(&text) {
        Ok(value) => value,
        Err(error) => {
            errors.push(format!("{label}: {error}; using embedded defaults"));
            parse_or_default(default, label, errors)
        }
    }
}

fn parse_or_default<T: for<'de> Deserialize<'de> + Default>(
    text: &str,
    label: &str,
    errors: &mut Vec<String>,
) -> T {
    match toml::from_str(text) {
        Ok(value) => value,
        Err(error) => {
            errors.push(format!("embedded {label}: {error}"));
            T::default()
        }
    }
}

fn build_matcher(pattern: &str) -> Result<GlobMatcher, String> {
    let expanded = normalize_pattern(pattern);
    GlobBuilder::new(&expanded)
        .case_insensitive(true)
        .literal_separator(true)
        .backslash_escape(false)
        .build()
        .map(|glob| glob.compile_matcher())
        .map_err(|error| error.to_string())
}

fn normalize_pattern(pattern: &str) -> String {
    expand_env(pattern)
        .replace('\\', "/")
        .to_ascii_lowercase()
        .trim_end_matches('/')
        .to_string()
}

pub fn normalize_path(path: &Path) -> String {
    let mut text = path
        .to_string_lossy()
        .replace('\\', "/")
        .to_ascii_lowercase();
    while text.len() > 3 && text.ends_with('/') {
        text.pop();
    }
    if text.len() == 2 && text.ends_with(':') {
        text.push('/');
    }
    text
}

fn is_volume_root(normalized: &str) -> bool {
    let bytes = normalized.as_bytes();
    bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
        || bytes.len() == 3
            && bytes[0].is_ascii_alphabetic()
            && bytes[1] == b':'
            && bytes[2] == b'/'
}

pub fn expand_env(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        let Some(end) = after.find('%') else {
            out.push('%');
            out.push_str(after);
            return out;
        };
        let name = &after[..end];
        match std::env::var(name) {
            Ok(value) => out.push_str(&value),
            Err(_) => {
                out.push('%');
                out.push_str(name);
                out.push('%');
            }
        }
        rest = &after[end + 1..];
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embedded_defaults_parse() {
        let rules = Rules::default_rules();
        assert!(!rules.cleanup.rule.is_empty());
        assert!(!rules.protected.protected.is_empty());
        let (compiled, errors) = rules.compile();
        assert!(errors.is_empty(), "{errors:?}");
        assert!(compiled
            .protected
            .iter()
            .any(|p| p.contains("program files")));
    }

    #[test]
    fn extension_overrides_are_lowercase() {
        let mut rules = Rules::default_rules();
        rules
            .categories
            .extensions
            .insert("development".into(), vec![".RS".into(), "ts".into()]);
        let (compiled, errors) = rules.compile();
        assert!(errors.is_empty());
        assert_eq!(
            compiled.category_for_file("main.RS"),
            Some(Category::Development)
        );
        assert_eq!(
            compiled.category_for_file("app.ts"),
            Some(Category::Development)
        );
    }

    #[test]
    fn path_rules_match_directories() {
        let mut rules = Rules::default_rules();
        rules.categories.paths = vec![PathRule {
            pattern: "**/downloads/**".into(),
            category: "archives".into(),
        }];
        let (compiled, errors) = rules.compile();
        assert!(errors.is_empty());
        assert_eq!(
            compiled.category_for_dir(Path::new(r"C:\Users\A\Downloads")),
            Some(Category::Archives)
        );
        assert_eq!(
            compiled.category_for_dir(Path::new(r"C:\Users\A\Downloads\sub")),
            Some(Category::Archives)
        );
        assert_eq!(
            compiled.category_for_dir(Path::new(r"C:\Users\A\Documents")),
            None
        );
    }

    #[test]
    fn group_rules_compile_and_match() {
        let mut rules = Rules::default_rules();
        rules.groups.group = vec![GroupRule {
            pattern: "d:/games/**".into(),
            kind: "custom".into(),
            category: "games".into(),
            priority: 10,
        }];
        let (compiled, errors) = rules.compile();
        assert!(errors.is_empty());
        assert_eq!(
            compiled
                .group_rule_for(Path::new(r"D:\Games\MyPack"))
                .map(|rule| rule.category),
            Some(Category::Games)
        );
        assert!(compiled
            .group_rule_for(Path::new(r"D:\Other\MyPack"))
            .is_none());
    }

    #[test]
    fn protected_paths_are_case_insensitive_and_recursive() {
        let rules = Rules::default_rules();
        let (compiled, _) = rules.compile();
        assert!(compiled.is_protected(Path::new(r"C:\Program Files\App\app.exe")));
        assert!(compiled.is_protected(Path::new(r"C:\")));
        assert!(!compiled.is_protected(Path::new(r"D:\Games\Hades")));
        assert!(compiled.is_protected(Path::new(r"D:\pagefile.sys")));
    }

    #[test]
    fn invalid_user_file_falls_back_with_an_error() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("cleanup.toml"), "not valid = [").unwrap();
        let load = Rules::load_from(dir.path());
        assert!(!load.errors.is_empty());
        assert!(!load.rules.cleanup.rule.is_empty());
    }

    #[test]
    fn user_files_are_created_once() {
        let dir = tempfile::tempdir().unwrap();
        ensure_user_files(dir.path());
        assert!(dir.path().join("categories.toml").exists());
        let original = std::fs::read_to_string(dir.path().join("categories.toml")).unwrap();
        std::fs::write(dir.path().join("categories.toml"), "# edited\n").unwrap();
        ensure_user_files(dir.path());
        assert_eq!(
            std::fs::read_to_string(dir.path().join("categories.toml")).unwrap(),
            "# edited\n"
        );
        assert!(!original.is_empty());
    }
}
