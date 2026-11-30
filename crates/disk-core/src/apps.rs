//! Installed applications read from the Windows uninstall registry keys.
//!
//! Read-only. The UI may ask to run the exact `UninstallString` after an explicit
//! confirmation; this module only discovers and matches the entries.

#![cfg(windows)]

use std::collections::HashMap;
use std::path::PathBuf;

use winreg::enums::{
    HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY,
};
use winreg::RegKey;

use crate::category::Category;
use crate::model::{NodeId, NodeKind, Tree};
use crate::rules::normalize_path;

#[derive(Debug, Clone)]
pub struct InstalledApp {
    pub name: String,
    pub version: String,
    pub publisher: String,
    pub install_location: Option<PathBuf>,
    pub uninstall_string: Option<String>,
    pub install_date: String,
    pub estimated_size: u64,
    pub size_on_disk: u64,
    pub node: Option<NodeId>,
    pub category: Category,
}

impl InstalledApp {
    pub fn display_size(&self) -> u64 {
        if self.size_on_disk > 0 {
            self.size_on_disk
        } else {
            self.estimated_size
        }
    }
}

/// Read installed applications, optionally matching install locations against a scan.
pub fn installed_apps(tree: Option<&Tree>) -> Vec<InstalledApp> {
    let mut apps = Vec::new();
    let index = tree.map(dir_index);
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let sources = [
        (
            &hklm,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
            KEY_READ | KEY_WOW64_64KEY,
        ),
        (
            &hklm,
            r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
            KEY_READ | KEY_WOW64_32KEY,
        ),
        (
            &hkcu,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
            KEY_READ,
        ),
    ];

    for (root, path, flags) in sources {
        let Ok(uninstall) = root.open_subkey_with_flags(path, flags) else {
            continue;
        };
        for subkey in uninstall.enum_keys().flatten() {
            let Ok(app) = uninstall.open_subkey_with_flags(&subkey, flags) else {
                continue;
            };
            let name: String = app.get_value("DisplayName").unwrap_or_default();
            if name.trim().is_empty() {
                continue;
            }
            let system_component: u32 = app.get_value("SystemComponent").unwrap_or(0);
            if system_component == 1 {
                continue;
            }
            let version: String = app.get_value("DisplayVersion").unwrap_or_default();
            let publisher: String = app.get_value("Publisher").unwrap_or_default();
            let install_location: String = app.get_value("InstallLocation").unwrap_or_default();
            let uninstall_string: String = app.get_value("UninstallString").unwrap_or_default();
            let install_date: String = app.get_value("InstallDate").unwrap_or_default();
            let estimated_kb: u32 = app.get_value("EstimatedSize").unwrap_or(0);

            let location = if install_location.trim().is_empty() {
                None
            } else {
                Some(PathBuf::from(install_location.trim()))
            };
            let (size_on_disk, node, category) = match (tree, index.as_ref(), location.as_ref()) {
                (Some(tree), Some(index), Some(location)) => {
                    match index.get(&normalize_path(location)) {
                        Some(&found) => {
                            let node = tree.node(found).unwrap();
                            (node.size, Some(found), node.category)
                        }
                        None => (0, None, Category::Applications),
                    }
                }
                _ => (0, None, Category::Applications),
            };

            apps.push(InstalledApp {
                name: name.trim().to_string(),
                version,
                publisher,
                install_location: location,
                uninstall_string: if uninstall_string.trim().is_empty() {
                    None
                } else {
                    Some(uninstall_string)
                },
                install_date: format_install_date(&install_date),
                estimated_size: u64::from(estimated_kb) * 1024,
                size_on_disk,
                node,
                category,
            });
        }
    }

    apps.sort_unstable_by(|a, b| {
        b.display_size()
            .cmp(&a.display_size())
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    apps.dedup_by(|a, b| a.name == b.name && a.version == b.version);
    apps
}

fn dir_index(tree: &Tree) -> HashMap<String, NodeId> {
    let mut index = HashMap::new();
    for (position, node) in tree.nodes().iter().enumerate() {
        if node.deleted || node.kind != NodeKind::Dir {
            continue;
        }
        if let Some(path) = node.dir_path.as_deref() {
            index.insert(
                normalize_path(std::path::Path::new(path)),
                position as NodeId,
            );
        }
    }
    index
}

pub fn format_install_date(raw: &str) -> String {
    let digits: String = raw.chars().filter(char::is_ascii_digit).collect();
    if digits.len() != 8 {
        return String::new();
    }
    format!("{}-{}-{}", &digits[0..4], &digits[4..6], &digits[6..8])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_install_dates() {
        assert_eq!(format_install_date("20240131"), "2024-01-31");
        assert_eq!(format_install_date(""), "");
    }

    #[test]
    fn reads_some_installed_apps() {
        let apps = installed_apps(None);
        assert!(!apps.is_empty(), "expected at least one uninstall entry");
        assert!(apps.iter().all(|app| !app.name.trim().is_empty()));
    }

    #[test]
    fn matches_install_location_in_a_tree() {
        let mut tree = Tree::new("C:", "C:\\");
        let app = tree
            .push_dir(0, "MyApp", "C:\\Program Files\\MyApp", None)
            .unwrap();
        tree.push_file(app, "app.exe", 1000, None, Category::Applications)
            .unwrap();
        tree.finalize();
        let found = dir_index(&tree)
            .get(&normalize_path(std::path::Path::new(
                r"C:\Program Files\MyApp\",
            )))
            .copied();
        assert_eq!(found, Some(app));
    }
}
