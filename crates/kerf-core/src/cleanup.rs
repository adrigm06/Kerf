//! Conservative cleanup suggestions computed from the scanned tree.
//!
//! Suggestions are never selected automatically. Rules come from
//! `%APPDATA%\Kerf\rules\cleanup.toml`; fixed paths and known cache
//! classes are matched against the current snapshot.

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use crate::category::Category;
use crate::model::{NodeId, NodeKind, Tree};
use crate::rules::{expand_env, CleanupRule, Risk};

#[derive(Debug, Clone)]
pub struct CleanupSuggestion {
    pub node: NodeId,
    pub name: String,
    pub description: String,
    pub risk: Risk,
    pub requires_admin: bool,
    pub bytes: u64,
    pub path: PathBuf,
    pub category: Category,
    pub modified: Option<SystemTime>,
    pub is_dir: bool,
}

/// Compute suggestions from the current tree. `now` is injectable for tests.
pub fn suggestions(tree: &Tree, rules: &[CleanupRule], now: SystemTime) -> Vec<CleanupSuggestion> {
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();

    for rule in rules {
        if let Some(raw_path) = &rule.path {
            let target = expand_env(raw_path);
            if let Some(id) = find_dir(tree, &target) {
                let node = tree.node(id).unwrap();
                if node.size == 0 || !old_enough(node.modified, now, rule.min_age_days) {
                    continue;
                }
                push(
                    &mut out,
                    &mut seen,
                    tree,
                    id,
                    &rule.name,
                    &rule.description,
                    rule.risk,
                    rule.requires_admin,
                );
            }
            continue;
        }

        let Some(kind) = rule.group_kind.as_deref() else {
            continue;
        };
        match kind {
            "downloads_installers" => {
                for (id, node) in tree.nodes().iter().enumerate() {
                    if node.deleted || node.kind != NodeKind::File {
                        continue;
                    }
                    let Some(parent) = node.parent.and_then(|p| tree.node(p)) else {
                        continue;
                    };
                    let Some(parent_path) = parent.dir_path.as_deref() else {
                        continue;
                    };
                    if !is_downloads(parent_path)
                        || !old_enough(node.modified, now, rule.min_age_days)
                    {
                        continue;
                    }
                    if !is_installer(&node.name) {
                        continue;
                    }
                    push(
                        &mut out,
                        &mut seen,
                        tree,
                        id as NodeId,
                        &node.name,
                        &rule.description,
                        rule.risk,
                        rule.requires_admin,
                    );
                }
            }
            "node_modules" | "rust_target" => {
                for (id, node) in tree.nodes().iter().enumerate() {
                    if node.deleted || node.kind != NodeKind::Dir {
                        continue;
                    }
                    let name = node.name.as_ref();
                    let matches = if kind == "node_modules" {
                        name.eq_ignore_ascii_case("node_modules")
                    } else {
                        name.eq_ignore_ascii_case("target")
                    };
                    if !matches || node.size < 1024 * 1024 {
                        continue;
                    }
                    if !old_enough(node.modified, now, rule.min_age_days) {
                        continue;
                    }
                    if kind == "rust_target" {
                        let Some(path) = node.dir_path.as_deref() else {
                            continue;
                        };
                        let parent = Path::new(path).parent();
                        if !parent.is_some_and(|parent| parent.join("Cargo.toml").exists()) {
                            continue;
                        }
                    }
                    push(
                        &mut out,
                        &mut seen,
                        tree,
                        id as NodeId,
                        &node.name,
                        &rule.description,
                        rule.risk,
                        rule.requires_admin,
                    );
                }
            }
            _ => {}
        }
    }

    out.sort_unstable_by_key(|item| std::cmp::Reverse(item.bytes));
    out.truncate(300);
    out
}

pub fn total_bytes(suggestions: &[CleanupSuggestion]) -> u64 {
    suggestions
        .iter()
        .fold(0u64, |sum, item| sum.saturating_add(item.bytes))
}

#[allow(clippy::too_many_arguments)]
fn push(
    out: &mut Vec<CleanupSuggestion>,
    seen: &mut std::collections::HashSet<NodeId>,
    tree: &Tree,
    id: NodeId,
    name: &str,
    description: &str,
    risk: Risk,
    requires_admin: bool,
) {
    if !seen.insert(id) {
        return;
    }
    let Some(node) = tree.node(id) else {
        return;
    };
    out.push(CleanupSuggestion {
        node: id,
        name: name.to_string(),
        description: description.to_string(),
        risk,
        requires_admin,
        bytes: node.size,
        path: tree.path(id),
        category: node.category,
        modified: node.modified,
        is_dir: node.kind == NodeKind::Dir,
    });
}

fn find_dir(tree: &Tree, target: &str) -> Option<NodeId> {
    let target = target.replace('/', "\\");
    let target = target.trim_end_matches('\\');
    for (index, node) in tree.nodes().iter().enumerate() {
        if node.deleted || node.kind != NodeKind::Dir {
            continue;
        }
        let Some(path) = node.dir_path.as_deref() else {
            continue;
        };
        if path.trim_end_matches('\\').eq_ignore_ascii_case(target) {
            return Some(index as NodeId);
        }
    }
    None
}

fn is_downloads(parent_path: &str) -> bool {
    let normalized = parent_path
        .trim_end_matches(['\\', '/'])
        .to_ascii_lowercase();
    normalized == "downloads"
        || normalized.ends_with("\\downloads")
        || normalized.ends_with("/downloads")
}

fn is_installer(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    [".exe", ".msi", ".iso", ".msix", ".appx"]
        .iter()
        .any(|extension| lower.ends_with(extension))
}

fn old_enough(modified: Option<SystemTime>, now: SystemTime, min_age_days: u32) -> bool {
    if min_age_days == 0 {
        return true;
    }
    let Some(modified) = modified else {
        return false;
    };
    let age = now
        .duration_since(modified)
        .unwrap_or_else(|_| Duration::from_secs(0))
        .as_secs();
    age / 86_400 >= u64::from(min_age_days)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rules() -> Vec<CleanupRule> {
        vec![
            CleanupRule {
                id: "temp".into(),
                name: "Temp".into(),
                description: "Temporary files".into(),
                path: Some("C:/Temp".into()),
                group_kind: None,
                min_age_days: 0,
                risk: Risk::Low,
                requires_admin: false,
            },
            CleanupRule {
                id: "node".into(),
                name: "node_modules".into(),
                description: "Dependencies".into(),
                path: None,
                group_kind: Some("node_modules".into()),
                min_age_days: 30,
                risk: Risk::Medium,
                requires_admin: false,
            },
            CleanupRule {
                id: "installers".into(),
                name: "Installers".into(),
                description: "Old installers".into(),
                path: None,
                group_kind: Some("downloads_installers".into()),
                min_age_days: 60,
                risk: Risk::Medium,
                requires_admin: false,
            },
        ]
    }

    fn old() -> Option<SystemTime> {
        Some(SystemTime::now() - Duration::from_secs(100 * 86_400))
    }

    #[test]
    fn fixed_paths_and_caches_are_suggested() {
        let mut tree = Tree::new("C:", "C:\\");
        let temp = tree.push_dir(0, "Temp", "C:\\Temp", old()).unwrap();
        tree.push_file(temp, "a.tmp", 10_000, old(), Category::Other)
            .unwrap();
        let project = tree.push_dir(0, "Project", "C:\\Project", old()).unwrap();
        let node_modules = tree
            .push_dir(project, "node_modules", "C:\\Project\\node_modules", old())
            .unwrap();
        tree.push_file(
            node_modules,
            "dep.js",
            2_000_000,
            old(),
            Category::Development,
        )
        .unwrap();
        tree.finalize();
        let result = suggestions(&tree, &rules(), SystemTime::now());
        assert!(result.iter().any(|s| s.name == "Temp" && s.bytes == 10_000));
        assert!(result
            .iter()
            .any(|s| s.name == "node_modules" && s.bytes == 2_000_000));
    }

    #[test]
    fn old_installers_are_detected_and_recent_ones_are_not() {
        let mut tree = Tree::new("C:", "C:\\");
        let downloads = tree
            .push_dir(0, "Downloads", "C:\\Users\\Me\\Downloads", old())
            .unwrap();
        tree.push_file(downloads, "setup.exe", 1000, old(), Category::Applications)
            .unwrap();
        tree.push_file(
            downloads,
            "new.exe",
            2000,
            Some(SystemTime::now()),
            Category::Applications,
        )
        .unwrap();
        tree.push_file(downloads, "movie.mp4", 3000, old(), Category::Video)
            .unwrap();
        tree.finalize();
        let result = suggestions(&tree, &rules(), SystemTime::now());
        assert!(result.iter().any(|s| s.name == "setup.exe"));
        assert!(!result.iter().any(|s| s.name == "new.exe"));
        assert!(!result.iter().any(|s| s.name == "movie.mp4"));
    }

    #[test]
    fn young_node_modules_is_not_suggested() {
        let mut tree = Tree::new("C:", "C:\\");
        let project = tree.push_dir(0, "Project", "C:\\Project", None).unwrap();
        let node_modules = tree
            .push_dir(
                project,
                "node_modules",
                "C:\\Project\\node_modules",
                Some(SystemTime::now()),
            )
            .unwrap();
        tree.push_file(
            node_modules,
            "dep.js",
            2_000_000,
            None,
            Category::Development,
        )
        .unwrap();
        tree.finalize();
        let result = suggestions(&tree, &rules(), SystemTime::now());
        assert!(!result.iter().any(|s| s.name == "node_modules"));
    }
}
