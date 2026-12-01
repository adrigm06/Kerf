use kerf_core::format::unix_ms;
use kerf_core::model::{NodeId, NodeKind, Tree};
use kerf_core::rules::Risk;
use kerf_core::{Category, Group};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveInfo {
    pub mount: String,
    pub label: String,
    pub total: u64,
    pub free: u64,
    pub removable: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanStatus {
    pub running: bool,
    pub done: bool,
    pub cancelled: bool,
    pub error: Option<String>,
    pub root: Option<String>,
    pub files: u64,
    pub dirs: u64,
    pub bytes: u64,
    pub errors: u64,
    pub current_path: String,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanSummary {
    pub root: String,
    pub root_name: String,
    pub total_bytes: u64,
    pub files: u64,
    pub dirs: u64,
    pub errors: u64,
    pub elapsed_ms: u64,
    pub scanned_at: String,
    pub measure: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileItem {
    pub id: NodeId,
    pub name: String,
    pub path: String,
    pub size: u64,
    pub category: Category,
    pub modified: Option<i64>,
    pub kind: String,
    pub group: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupItem {
    pub id: NodeId,
    pub name: String,
    pub kind: String,
    pub path: String,
    pub size: u64,
    pub files: u64,
    pub category: Category,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverviewCategory {
    pub category: Category,
    pub bytes: u64,
    pub files: u64,
    pub share: f64,
    pub items: Vec<FileItem>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    pub summary: ScanSummary,
    pub categories: Vec<OverviewCategory>,
    pub largest: Vec<FileItem>,
    pub groups: Vec<GroupItem>,
    pub free_bytes: Option<u64>,
    pub disk_total_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeInfo {
    pub id: NodeId,
    pub parent: Option<NodeId>,
    pub name: String,
    pub path: String,
    pub size: u64,
    pub files: u64,
    pub dirs: u64,
    pub category: Category,
    pub modified: Option<i64>,
    pub kind: String,
    pub group: Option<String>,
    pub is_group: bool,
    pub children: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TileDto {
    pub id: NodeId,
    pub name: String,
    pub path: String,
    pub size: u64,
    pub category: Category,
    pub kind: String,
    pub group: bool,
    pub rect: [f32; 4],
    pub depth: u16,
    pub has_children: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MapLabelDto {
    pub id: NodeId,
    pub name: String,
    pub rect: [f32; 4],
    pub depth: u16,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MapContainerDto {
    pub id: NodeId,
    pub rect: [f32; 4],
    pub depth: u16,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TreemapResult {
    pub focus: NodeInfo,
    pub tiles: Vec<TileDto>,
    pub labels: Vec<MapLabelDto>,
    pub containers: Vec<MapContainerDto>,
    pub hidden_bytes: u64,
    pub hidden_nodes: u64,
    pub total_tiles: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteFailure {
    pub id: NodeId,
    pub path: String,
    pub error: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RulesInfo {
    pub path: String,
    pub errors: Vec<String>,
    pub categories: usize,
    pub groups: usize,
    pub protected: usize,
    pub cleanup: usize,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DeleteResult {
    pub freed: u64,
    pub deleted: Vec<NodeId>,
    pub failures: Vec<DeleteFailure>,
    pub dry_run: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupSuggestionDto {
    pub id: NodeId,
    pub name: String,
    pub path: String,
    pub size: u64,
    pub category: Category,
    pub kind: String,
    pub risk: Risk,
    pub description: String,
    pub requires_admin: bool,
    pub modified: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppItem {
    pub id: Option<NodeId>,
    pub name: String,
    pub version: String,
    pub publisher: String,
    pub install_location: Option<String>,
    pub uninstall_string: Option<String>,
    pub install_date: String,
    pub estimated_size: u64,
    pub size: u64,
    pub category: Category,
}

pub fn summary(tree: &Tree) -> ScanSummary {
    let dt: chrono::DateTime<chrono::Local> = tree.scanned_at.into();
    ScanSummary {
        root: tree.root_path().to_string(),
        root_name: tree.root_name().to_string(),
        total_bytes: tree.total_bytes(),
        files: tree.total_files(),
        dirs: tree.total_dirs(),
        errors: tree.errors,
        elapsed_ms: tree.elapsed_ms,
        scanned_at: dt.to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        measure: tree.measure.as_str().to_string(),
    }
}

pub fn file_item(tree: &Tree, id: NodeId) -> Option<FileItem> {
    let node = tree.node(id)?;
    if node.deleted {
        return None;
    }
    Some(FileItem {
        id,
        name: node.name.to_string(),
        path: tree.path_string(id),
        size: node.size,
        category: node.category,
        modified: node.modified.and_then(unix_ms),
        kind: kind_str(node.kind).to_string(),
        group: tree.group_root_of(id).map(|g| g.kind.as_str().to_string()),
    })
}

pub fn group_item(group: &Group) -> GroupItem {
    GroupItem {
        id: group.root,
        name: group.name.clone(),
        kind: group.kind.as_str().to_string(),
        path: group.path.clone(),
        size: group.size,
        files: group.files,
        category: group.category,
    }
}

pub fn group_as_item(tree: &Tree, group: &Group) -> FileItem {
    FileItem {
        id: group.root,
        name: group.name.clone(),
        path: group.path.clone(),
        size: group.size,
        category: group.category,
        modified: tree
            .node(group.root)
            .and_then(|n| n.modified)
            .and_then(unix_ms),
        kind: "dir".to_string(),
        group: Some(group.kind.as_str().to_string()),
    }
}

pub fn node_info(tree: &Tree, id: NodeId) -> Option<NodeInfo> {
    let node = tree.node(id)?;
    if node.deleted {
        return None;
    }
    Some(NodeInfo {
        id,
        parent: node.parent,
        name: node.name.to_string(),
        path: tree.path_string(id),
        size: node.size,
        files: node.file_count,
        dirs: node.dir_count,
        category: node.category,
        modified: node.modified.and_then(unix_ms),
        kind: kind_str(node.kind).to_string(),
        group: tree.group_root_of(id).map(|g| g.kind.as_str().to_string()),
        is_group: node.group.is_some(),
        children: node
            .children
            .iter()
            .filter(|&&c| tree.node(c).is_some_and(|n| !n.deleted))
            .count() as u32,
    })
}

pub fn tile(tree: &Tree, id: NodeId, rect: [f32; 4], depth: u16, group: bool) -> Option<TileDto> {
    let node = tree.node(id)?;
    if node.deleted {
        return None;
    }
    Some(TileDto {
        id,
        name: node.name.to_string(),
        path: tree.path_string(id),
        size: node.size,
        category: node.category,
        kind: kind_str(node.kind).to_string(),
        group,
        rect,
        depth,
        has_children: node.kind == NodeKind::Dir
            && node
                .children
                .iter()
                .any(|&c| tree.node(c).is_some_and(|n| !n.deleted)),
    })
}

pub fn kind_str(kind: NodeKind) -> &'static str {
    match kind {
        NodeKind::File => "file",
        NodeKind::Dir => "dir",
    }
}

pub fn category_items(tree: &Tree, category: Category, limit: usize) -> Vec<FileItem> {
    let mut items: Vec<FileItem> = Vec::new();

    // Game and project roots are better summary blocks than their largest internal file.
    if matches!(category, Category::Games | Category::Development) {
        let mut groups: Vec<&Group> = tree.groups().filter(|g| g.category == category).collect();
        groups.sort_unstable_by_key(|group| std::cmp::Reverse(group.size));
        for group in groups {
            items.push(group_as_item(tree, group));
            if items.len() >= limit {
                return items;
            }
        }
    }

    let group_roots: Vec<NodeId> = tree.groups().map(|g| g.root).collect();
    for id in tree.top_files(limit * 4, Some(category), None) {
        if group_roots.iter().any(|&r| tree.is_ancestor(r, id)) {
            continue;
        }
        if let Some(item) = file_item(tree, id) {
            items.push(item);
            if items.len() >= limit {
                break;
            }
        }
    }
    items.truncate(limit);
    items
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateProgressDto {
    pub files: u64,
    pub total_files: u64,
    pub bytes: u64,
    pub total_bytes: u64,
    pub groups: u64,
    pub errors: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateScanDto {
    /// "idle", "running", "done", "cancelled" or "error".
    pub state: String,
    pub running: bool,
    pub min_size: u64,
    pub progress: DuplicateProgressDto,
    pub error: Option<String>,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteProgressDto {
    pub running: bool,
    pub total: usize,
    pub done: usize,
    pub current_path: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use kerf_core::category::Category;
    use kerf_core::groups::GroupOptions;

    fn steam_tree() -> (Tree, NodeId) {
        let mut tree = Tree::new("D:", "D:\\");
        let lib = tree
            .push_dir(0, "SteamLibrary", "D:\\SteamLibrary", None)
            .unwrap();
        let apps = tree
            .push_dir(lib, "steamapps", "D:\\SteamLibrary\\steamapps", None)
            .unwrap();
        let common = tree
            .push_dir(apps, "common", "D:\\SteamLibrary\\steamapps\\common", None)
            .unwrap();
        let game = tree
            .push_dir(
                common,
                "Hades",
                "D:\\SteamLibrary\\steamapps\\common\\Hades",
                None,
            )
            .unwrap();
        tree.push_file(game, "Hades.exe", 1_000_000, None, Category::Applications)
            .unwrap();
        tree.push_file(game, "audio.bank", 9_000_000, None, Category::Other)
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
        (tree, game)
    }

    #[test]
    fn summary_and_items_serialize_to_camel_case() {
        let (tree, game) = steam_tree();
        let summary = serde_json::to_value(summary(&tree)).unwrap();
        assert_eq!(summary["rootName"], "D:");
        assert_eq!(summary["totalBytes"], 10_000_000);
        assert!(summary.get("scannedAt").is_some());

        let item = file_item(&tree, game).unwrap();
        assert_eq!(item.kind, "dir");
        assert_eq!(item.category, Category::Games);
        assert_eq!(item.group.as_deref(), Some("steam"));
        let value = serde_json::to_value(&item).unwrap();
        assert_eq!(value["category"], "games");
        assert!(value.get("modified").is_some());

        let info = node_info(&tree, game).unwrap();
        assert!(info.is_group);
        assert_eq!(info.children, 2);
        assert_eq!(info.category, Category::Games);
    }

    #[test]
    fn games_category_prefers_group_roots() {
        let (tree, game) = steam_tree();
        let items = category_items(&tree, Category::Games, 8);
        assert!(!items.is_empty());
        assert_eq!(items[0].id, game);
        assert_eq!(items[0].kind, "dir");
    }

    #[test]
    fn group_dto_has_expected_kind() {
        let (tree, _) = steam_tree();
        let group = tree.groups().next().unwrap();
        let item = group_item(group);
        assert_eq!(item.kind, "steam");
        assert_eq!(item.size, 10_000_000);
        assert_eq!(item.files, 2);
    }
}
