//! Smart folder grouping.
//!
//! Games and projects are often tens of gigabytes spread over thousands of files.
//! Treating a library folder as a single element makes the map readable and makes
//! "select the whole game" a one-click operation.
//!
//! Rules are deliberately conservative:
//! - game folders must be direct children of a known library path;
//! - projects must contain recognizable build markers and be reasonably large;
//! - user-defined custom groups always win;
//! - nested groups are collapsed into the outermost match.

use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::category::Category;
use crate::model::{path_is_under, NodeId, NodeKind, Tree};
use crate::rules::CompiledRules;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GroupKind {
    Steam,
    Epic,
    Gog,
    Ea,
    Ubisoft,
    Xbox,
    BattleNet,
    Riot,
    Amazon,
    Itch,
    Project,
    Custom,
}

impl GroupKind {
    pub fn label(self) -> &'static str {
        match self {
            GroupKind::Steam => "Steam",
            GroupKind::Epic => "Epic Games",
            GroupKind::Gog => "GOG",
            GroupKind::Ea => "EA",
            GroupKind::Ubisoft => "Ubisoft",
            GroupKind::Xbox => "Xbox",
            GroupKind::BattleNet => "Battle.net",
            GroupKind::Riot => "Riot",
            GroupKind::Amazon => "Amazon Games",
            GroupKind::Itch => "itch.io",
            GroupKind::Project => "Project",
            GroupKind::Custom => "Custom",
        }
    }

    pub fn is_game(self) -> bool {
        !matches!(self, GroupKind::Project | GroupKind::Custom)
    }

    pub fn as_str(self) -> &'static str {
        match self {
            GroupKind::Steam => "steam",
            GroupKind::Epic => "epic",
            GroupKind::Gog => "gog",
            GroupKind::Ea => "ea",
            GroupKind::Ubisoft => "ubisoft",
            GroupKind::Xbox => "xbox",
            GroupKind::BattleNet => "battlenet",
            GroupKind::Riot => "riot",
            GroupKind::Amazon => "amazon",
            GroupKind::Itch => "itch",
            GroupKind::Project => "project",
            GroupKind::Custom => "custom",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        Some(match s.trim().to_ascii_lowercase().as_str() {
            "steam" => GroupKind::Steam,
            "epic" => GroupKind::Epic,
            "gog" => GroupKind::Gog,
            "ea" | "origin" => GroupKind::Ea,
            "ubisoft" => GroupKind::Ubisoft,
            "xbox" => GroupKind::Xbox,
            "battlenet" | "battle.net" => GroupKind::BattleNet,
            "riot" => GroupKind::Riot,
            "amazon" => GroupKind::Amazon,
            "itch" => GroupKind::Itch,
            "project" => GroupKind::Project,
            "custom" => GroupKind::Custom,
            _ => return None,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Group {
    pub root: NodeId,
    pub name: String,
    pub kind: GroupKind,
    pub path: String,
    pub size: u64,
    pub files: u64,
    pub category: Category,
    pub deleted: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct GroupOptions {
    pub min_game_bytes: u64,
    pub min_project_bytes: u64,
    pub max_project_depth: u16,
}

impl Default for GroupOptions {
    fn default() -> Self {
        Self {
            min_game_bytes: 100 * 1024 * 1024,
            min_project_bytes: 200 * 1024 * 1024,
            max_project_depth: 12,
        }
    }
}

struct Candidate {
    id: NodeId,
    kind: GroupKind,
    depth: u16,
    path_len: usize,
    priority: u8,
    display_name: Option<String>,
    category_override: Option<Category>,
}

impl Tree {
    pub fn detect_groups(&mut self, custom_groups: &[String]) {
        self.detect_groups_with(custom_groups, GroupOptions::default());
    }

    pub fn detect_groups_with(&mut self, custom_groups: &[String], opts: GroupOptions) {
        self.detect_groups_with_rules(custom_groups, opts, &CompiledRules::default());
    }

    pub fn detect_groups_with_rules(
        &mut self,
        custom_groups: &[String],
        opts: GroupOptions,
        rules: &CompiledRules,
    ) {
        self.groups.clear();
        for node in &mut self.nodes {
            node.group = None;
        }

        let custom: Vec<String> = custom_groups
            .iter()
            .map(|s| normalize(s))
            .filter(|s| !s.is_empty())
            .collect();

        let mut candidates: Vec<Candidate> = Vec::new();
        let mut steam_cache: std::collections::HashMap<
            String,
            std::collections::HashMap<String, String>,
        > = std::collections::HashMap::new();
        for (idx, node) in self.nodes.iter().enumerate() {
            if idx == 0 || node.deleted || node.kind != NodeKind::Dir {
                continue;
            }
            let Some(path) = node.dir_path.as_deref() else {
                continue;
            };
            let norm = normalize(path);
            let depth = self.depth(idx as NodeId);
            let path_len = norm.len();

            if custom.iter().any(|c| c == &norm) {
                candidates.push(Candidate {
                    id: idx as NodeId,
                    kind: GroupKind::Custom,
                    depth,
                    path_len,
                    priority: 0,
                    display_name: None,
                    category_override: None,
                });
                continue;
            }

            if let Some(rule) = rules.group_rule_for(Path::new(path)) {
                candidates.push(Candidate {
                    id: idx as NodeId,
                    kind: rule.kind,
                    depth,
                    path_len,
                    priority: 1,
                    display_name: None,
                    category_override: Some(rule.category),
                });
                continue;
            }

            let parent_path = node
                .parent
                .and_then(|p| self.nodes.get(p as usize))
                .and_then(|p| p.dir_path.as_deref())
                .unwrap_or("");
            if node.size >= opts.min_game_bytes {
                if let Some(kind) = library_kind(parent_path) {
                    let display_name = if kind == GroupKind::Steam {
                        steam_display_name(Path::new(path), &mut steam_cache)
                    } else {
                        None
                    };
                    candidates.push(Candidate {
                        id: idx as NodeId,
                        kind,
                        depth,
                        path_len,
                        priority: 2,
                        display_name,
                        category_override: None,
                    });
                    continue;
                }
            }

            if node.size >= opts.min_project_bytes
                && depth <= opts.max_project_depth
                && !is_ignored_project_path(&norm)
                && looks_like_project(Path::new(path))
            {
                candidates.push(Candidate {
                    id: idx as NodeId,
                    kind: GroupKind::Project,
                    depth,
                    path_len,
                    priority: 3,
                    display_name: None,
                    category_override: None,
                });
            }
        }

        candidates.sort_by_key(|c| (c.priority, c.depth, c.path_len));

        let mut accepted: Vec<(NodeId, String)> = Vec::new();
        for c in candidates {
            let path = self.nodes[c.id as usize]
                .dir_path
                .as_deref()
                .unwrap_or("")
                .to_string();
            let overlaps = accepted
                .iter()
                .any(|(_, p)| path_is_under(p, &path) || path_is_under(&path, p));
            if overlaps {
                continue;
            }
            accepted.push((c.id, path));
            let name = c
                .display_name
                .clone()
                .unwrap_or_else(|| self.nodes[c.id as usize].name.to_string());
            let category = c.category_override.unwrap_or_else(|| match c.kind {
                k if k.is_game() => Category::Games,
                GroupKind::Project => Category::Development,
                GroupKind::Custom => self.nodes[c.id as usize].category,
                _ => self.nodes[c.id as usize].category,
            });
            self.groups.push(Group {
                root: c.id,
                name,
                kind: c.kind,
                path: self.nodes[c.id as usize]
                    .dir_path
                    .as_deref()
                    .unwrap_or("")
                    .to_string(),
                size: self.nodes[c.id as usize].size,
                files: self.nodes[c.id as usize].file_count,
                category,
                deleted: false,
            });
        }

        // Give every group root an index and, for games, a single semantic color
        // across the whole subtree. Projects keep file-level categories inside.
        for (gi, group) in self.groups.iter().enumerate() {
            self.nodes[group.root as usize].group = Some(gi as u32);
            if group.kind.is_game() {
                let mut stack = vec![group.root];
                while let Some(id) = stack.pop() {
                    let node = &mut self.nodes[id as usize];
                    if node.deleted {
                        continue;
                    }
                    node.category = Category::Games;
                    stack.extend(node.children.iter().copied());
                }
            }
        }

        self.recompute_dir_categories();

        // `recompute_dir_categories` derives colors from children; group roots are
        // semantic and must win.
        let root_categories: Vec<(NodeId, Category)> = self
            .groups
            .iter()
            .map(|group| (group.root, group.category))
            .collect();
        for (root, cat) in root_categories {
            self.nodes[root as usize].category = cat;
        }
        for group in &mut self.groups {
            group.category = match group.kind {
                k if k.is_game() => Category::Games,
                GroupKind::Project => Category::Development,
                _ => group.category,
            };
        }
    }

    pub fn groups(&self) -> impl Iterator<Item = &Group> {
        self.groups.iter().filter(|g| !g.deleted && g.size > 0)
    }

    pub fn group_for(&self, id: NodeId) -> Option<&Group> {
        let node = self.nodes.get(id as usize)?;
        node.group
            .and_then(|gi| self.groups.get(gi as usize))
            .filter(|g| !g.deleted && g.size > 0)
    }

    pub fn group_root_of(&self, id: NodeId) -> Option<&Group> {
        let mut cur = Some(id);
        while let Some(nid) = cur {
            if let Some(g) = self.group_for(nid) {
                return Some(g);
            }
            cur = self.nodes.get(nid as usize).and_then(|n| n.parent);
        }
        None
    }
}

fn normalize(p: &str) -> String {
    let mut s = p.replace('/', "\\").to_lowercase();
    while s.len() > 3 && s.ends_with('\\') {
        s.pop();
    }
    s
}

/// Reads Steam `appmanifest_*.acf` files next to `steamapps\common` and maps
/// `installdir` to the human-readable game name. Best effort: a missing or
/// malformed manifest simply falls back to the folder name.
fn steam_display_name(
    game_path: &Path,
    cache: &mut std::collections::HashMap<String, std::collections::HashMap<String, String>>,
) -> Option<String> {
    let common = game_path.parent()?;
    let steamapps = common.parent()?;
    let key = steamapps.to_string_lossy().to_ascii_lowercase();
    let names = cache
        .entry(key)
        .or_insert_with(|| read_steam_manifest_names(steamapps));
    let folder = game_path
        .file_name()?
        .to_string_lossy()
        .to_ascii_lowercase();
    names.get(&folder).cloned()
}

fn read_steam_manifest_names(steamapps: &Path) -> std::collections::HashMap<String, String> {
    let mut names = std::collections::HashMap::new();
    let Ok(entries) = std::fs::read_dir(steamapps) else {
        return names;
    };
    for entry in entries.flatten() {
        let file_name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if !file_name.starts_with("appmanifest_") || !file_name.ends_with(".acf") {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(entry.path()) else {
            continue;
        };
        let Ok(pairs) = crate::vdf::parse(&text) else {
            continue;
        };
        let Some(state) = crate::vdf::top_level(&pairs, "AppState") else {
            continue;
        };
        let Some(display) = state.get("name").and_then(|v| v.as_str()) else {
            continue;
        };
        let Some(install) = state.get("installdir").and_then(|v| v.as_str()) else {
            continue;
        };
        if !display.trim().is_empty() && !install.trim().is_empty() {
            names.insert(install.to_ascii_lowercase(), display.to_string());
        }
    }
    names
}

fn library_kind(parent_path: &str) -> Option<GroupKind> {
    let p = normalize(parent_path);
    let p = p.trim_end_matches('\\');
    const RULES: &[(&str, GroupKind)] = &[
        ("\\steamapps\\common", GroupKind::Steam),
        ("\\epic games", GroupKind::Epic),
        ("\\gog games", GroupKind::Gog),
        ("\\gog galaxy\\games", GroupKind::Gog),
        ("\\ea games", GroupKind::Ea),
        ("\\origin games", GroupKind::Ea),
        (
            "\\ubisoft\\ubisoft game launcher\\games",
            GroupKind::Ubisoft,
        ),
        ("\\xboxgames", GroupKind::Xbox),
        ("\\battle.net", GroupKind::BattleNet),
        ("\\riot games", GroupKind::Riot),
        ("\\amazon games", GroupKind::Amazon),
        ("\\itch\\apps", GroupKind::Itch),
    ];
    RULES
        .iter()
        .find(|(suffix, _)| p.ends_with(suffix))
        .map(|(_, kind)| *kind)
}

fn is_ignored_project_path(lower: &str) -> bool {
    lower.starts_with("c:\\windows")
        || lower.contains("\\appdata\\")
        || lower.contains("\\programdata\\")
        || lower.contains("\\node_modules\\")
        || lower.contains("\\.git\\")
        || lower.contains("\\target\\")
}

fn looks_like_project(path: &Path) -> bool {
    let has = |name: &str| path.join(name).exists();

    if has("Cargo.toml") && (has("target") || has(".git")) {
        return true;
    }
    if has("package.json") && (has("node_modules") || has(".git")) {
        return true;
    }
    // Unreal Engine
    if has("ProjectSettings") && has("Content") {
        return true;
    }
    // Unity
    if has("Assets") && has("ProjectSettings") && has("Library") {
        return true;
    }
    if (has("build.gradle") || has("build.gradle.kts")) && has(".gradle") {
        return true;
    }
    if has("pom.xml") && has("target") {
        return true;
    }
    if (has("pyproject.toml") || has("requirements.txt")) && (has("venv") || has(".venv")) {
        return true;
    }
    if has("go.mod") && (has("vendor") || has(".git")) {
        return true;
    }
    // A repository whose checkout is small but whose history is large.
    if has(".git") && path.join(".git").is_dir() {
        return true;
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::category::Category;
    use crate::test_support::tempdir;

    fn game_tree() -> Tree {
        let mut tree = Tree::new("D:", "D:\\");
        let lib = tree
            .push_dir(0, "SteamLibrary", "D:\\SteamLibrary", None)
            .unwrap();
        let steamapps = tree
            .push_dir(lib, "steamapps", "D:\\SteamLibrary\\steamapps", None)
            .unwrap();
        let common = tree
            .push_dir(
                steamapps,
                "common",
                "D:\\SteamLibrary\\steamapps\\common",
                None,
            )
            .unwrap();
        let game = tree
            .push_dir(
                common,
                "Cyberpunk 2077",
                "D:\\SteamLibrary\\steamapps\\common\\Cyberpunk 2077",
                None,
            )
            .unwrap();
        tree.push_file(game, "archive.pak", 40_000_000_000, None, Category::Other)
            .unwrap();
        tree.finalize();
        tree
    }

    #[test]
    fn detects_steam_game_and_colors_subtree() {
        let mut tree = game_tree();
        tree.detect_groups(&[]);
        let groups: Vec<_> = tree.groups().collect();
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].kind, GroupKind::Steam);
        assert_eq!(groups[0].size, 40_000_000_000);
        let game = groups[0].root;
        assert_eq!(tree.node(game).unwrap().category, Category::Games);
        let file = tree.node(game).unwrap().children[0];
        assert_eq!(tree.node(file).unwrap().category, Category::Games);
    }

    #[test]
    fn empty_group_disappears_after_deletion() {
        let mut tree = game_tree();
        tree.detect_groups(&[]);
        let game = tree.groups().next().unwrap().root;
        let file = tree.node(game).unwrap().children[0];
        tree.remove_subtree(file).unwrap();
        assert_eq!(tree.groups().count(), 0);
    }

    #[test]
    fn custom_group_is_created() {
        let mut tree = Tree::new("C:", "C:\\");
        let folder = tree
            .push_dir(0, "MyFolder", "C:\\Users\\A\\MyFolder", None)
            .unwrap();
        tree.push_file(folder, "a.bin", 5, None, Category::Other)
            .unwrap();
        tree.finalize();
        tree.detect_groups(&["C:\\Users\\A\\MyFolder".to_string()]);
        let groups: Vec<_> = tree.groups().collect();
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].kind, GroupKind::Custom);
    }

    #[test]
    fn nested_groups_are_collapsed() {
        let mut tree = Tree::new("D:", "D:\\");
        let lib = tree
            .push_dir(0, "steamapps", "D:\\steamapps", None)
            .unwrap();
        let common = tree
            .push_dir(lib, "common", "D:\\steamapps\\common", None)
            .unwrap();
        let game = tree
            .push_dir(common, "Game", "D:\\steamapps\\common\\Game", None)
            .unwrap();
        let sub = tree
            .push_dir(game, "Sub", "D:\\steamapps\\common\\Game\\Sub", None)
            .unwrap();
        tree.push_file(sub, "a.pak", 200_000_000, None, Category::Other)
            .unwrap();
        tree.finalize();
        tree.detect_groups(&["D:\\steamapps\\common\\Game\\Sub".to_string()]);
        let groups: Vec<_> = tree.groups().collect();
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].kind, GroupKind::Custom);
        assert_eq!(groups[0].name, "Sub");
    }

    #[test]
    fn steam_manifest_supplies_the_display_name() {
        let dir = tempdir();
        let steam_root = dir.path().join("SteamLibrary");
        let steamapps = steam_root.join("steamapps");
        let common = steamapps.join("common");
        let game = common.join("HadesFolder");
        std::fs::create_dir_all(&game).unwrap();
        std::fs::write(
            steamapps.join("appmanifest_1145360.acf"),
            r#"
"AppState"
{
    "appid" "1145360"
    "name" "Hades"
    "installdir" "HadesFolder"
}
"#,
        )
        .unwrap();

        let mut tree = Tree::new("D:", "D:\\");
        let lib = tree
            .push_dir(0, "SteamLibrary", &steam_root.to_string_lossy(), None)
            .unwrap();
        let apps = tree
            .push_dir(lib, "steamapps", &steamapps.to_string_lossy(), None)
            .unwrap();
        let common_node = tree
            .push_dir(apps, "common", &common.to_string_lossy(), None)
            .unwrap();
        let game_node = tree
            .push_dir(common_node, "HadesFolder", &game.to_string_lossy(), None)
            .unwrap();
        tree.push_file(
            game_node,
            "Hades.exe",
            2_000_000,
            None,
            Category::Applications,
        )
        .unwrap();
        tree.finalize();
        tree.detect_groups_with(
            &[],
            GroupOptions {
                min_game_bytes: 1,
                min_project_bytes: u64::MAX,
                max_project_depth: 0,
            },
        );
        let group = tree.groups().next().unwrap();
        assert_eq!(group.kind, GroupKind::Steam);
        assert_eq!(group.name, "Hades");
        assert!(group.path.ends_with("HadesFolder"));
    }

    #[test]
    fn user_group_rule_creates_a_group() {
        let mut tree = Tree::new("D:", "D:\\");
        let games = tree.push_dir(0, "Games", "D:\\Games", None).unwrap();
        let pack = tree
            .push_dir(games, "MyPack", "D:\\Games\\MyPack", None)
            .unwrap();
        tree.push_file(pack, "data.bin", 1_000_000, None, Category::Other)
            .unwrap();
        tree.finalize();

        let mut rules = crate::rules::Rules::default_rules();
        rules.groups.group = vec![crate::rules::GroupRule {
            pattern: "d:/games/**".into(),
            kind: "custom".into(),
            category: "games".into(),
            priority: 10,
        }];
        let (compiled, errors) = rules.compile();
        assert!(errors.is_empty(), "{errors:?}");
        tree.detect_groups_with_rules(
            &[],
            GroupOptions {
                min_game_bytes: u64::MAX,
                min_project_bytes: u64::MAX,
                max_project_depth: 0,
            },
            &compiled,
        );
        let groups: Vec<_> = tree.groups().collect();
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].name, "MyPack");
        assert_eq!(groups[0].kind, GroupKind::Custom);
        assert_eq!(groups[0].category, Category::Games);
    }

    #[test]
    fn detects_project_from_markers() {
        let dir = tempdir();
        let project = dir.path().join("myrepo");
        std::fs::create_dir_all(project.join("target")).unwrap();
        std::fs::create_dir_all(project.join(".git")).unwrap();
        std::fs::write(project.join("Cargo.toml"), b"[package]").unwrap();
        std::fs::write(project.join("target/app.exe"), b"x").unwrap();

        let mut tree = Tree::new("F:", "F:\\");
        let p = project.to_string_lossy().into_owned();
        let name = project.file_name().unwrap().to_string_lossy().into_owned();
        let node = tree.push_dir(0, &name, &p, None).unwrap();
        tree.push_file(node, "app.exe", 500_000_000, None, Category::Applications)
            .unwrap();
        tree.finalize();
        tree.detect_groups_with(
            &[],
            GroupOptions {
                min_game_bytes: 1,
                min_project_bytes: 1,
                max_project_depth: 12,
            },
        );
        let groups: Vec<_> = tree.groups().collect();
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].kind, GroupKind::Project);
        assert_eq!(tree.node(node).unwrap().category, Category::Development);
    }
}
