use std::path::Path;
use std::time::UNIX_EPOCH;

use chrono::{DateTime, Utc};
use kerf_core::model::NodeId;
use kerf_core::risk::{self, RiskInput, RiskLevel};
use kerf_core::Tree;
use serde_json::{json, Value};

pub struct BuiltContext {
    pub json: String,
    pub local_risk: RiskLevel,
    pub path: String,
    pub size: u64,
    pub modified: Option<i64>,
}

pub fn build(tree: &Tree, id: NodeId, redact_paths: bool) -> Result<BuiltContext, String> {
    let node = tree.node(id).ok_or_else(|| "Unknown item".to_string())?;
    if node.deleted {
        return Err("This item was already removed.".to_string());
    }

    let raw_path = tree.path_string(id);
    let shown_path = if redact_paths {
        redact_path(&raw_path)
    } else {
        raw_path.clone()
    };
    let group = tree.group_for(id);
    let assessment = risk::assess(&RiskInput {
        path: &raw_path,
        name: node.name.as_ref(),
        is_dir: node.is_dir(),
        size: node.size,
        category: node.category,
        modified: node.modified,
        group: group.map(|entry| entry.kind.as_str()),
        is_running: false,
        is_scan_root: id == tree.root(),
    });

    let parent_chain = parent_chain(tree, id, redact_paths);
    let siblings = siblings(tree, id, redact_paths);
    let extension = Path::new(node.name.as_ref())
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| format!(".{}", value.to_ascii_lowercase()));
    let modified = node
        .modified
        .map(|time| DateTime::<Utc>::from(time).to_rfc3339());
    let group_json = group.map(|entry| {
        json!({
            "kind": entry.kind.as_str(),
            "name": &entry.name,
            "sizeBytes": entry.size,
        })
    });

    let value = json!({
        "item": {
            "name": node.name.as_ref(),
            "path": shown_path,
            "kind": if node.is_dir() { "dir" } else { "file" },
            "sizeBytes": node.size,
            "category": node.category,
            "modified": modified,
            "extension": extension,
            "files": node.file_count,
            "dirs": node.dir_count,
        },
        "location": {
            "parentChain": parent_chain,
            "isScanRoot": id == tree.root(),
            "isSystemPath": is_system_path(&raw_path),
            "isProgramFiles": is_program_files(&raw_path),
            "isAppData": is_appdata(&raw_path),
            "isTemp": is_temp(&raw_path),
        },
        "siblings": siblings,
        "group": group_json,
        "localRisk": {
            "level": assessment.level,
            "reasons": assessment.reasons,
            "signals": assessment.signals,
        },
        "scan": {
            "root": if redact_paths { redact_path(tree.root_path()) } else { tree.root_path().to_string() },
            "totalBytes": tree.total_bytes(),
        }
    });

    let mut json = serde_json::to_string(&value).map_err(|error| error.to_string())?;
    if json.len() > 6000 {
        let trimmed = json!({
            "item": value.get("item").cloned().unwrap_or(Value::Null),
            "localRisk": value.get("localRisk").cloned().unwrap_or(Value::Null),
            "scan": value.get("scan").cloned().unwrap_or(Value::Null),
        });
        json = serde_json::to_string(&trimmed).map_err(|error| error.to_string())?;
    }
    if json.len() > 6000 {
        let mut end = 6000;
        while end > 0 && !json.is_char_boundary(end) {
            end -= 1;
        }
        json.truncate(end);
    }

    let modified_key = node
        .modified
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as i64);

    Ok(BuiltContext {
        json,
        local_risk: assessment.level,
        path: raw_path,
        size: node.size,
        modified: modified_key,
    })
}

fn parent_chain(tree: &Tree, id: NodeId, redact: bool) -> Vec<String> {
    let mut chain = Vec::new();
    let mut current = tree.parent(id);
    while let Some(parent) = current {
        let path = tree.path_string(parent);
        chain.push(if redact { redact_path(&path) } else { path });
        current = tree.parent(parent);
    }
    chain.reverse();
    chain.truncate(8);
    chain
}

fn siblings(tree: &Tree, id: NodeId, redact: bool) -> Vec<Value> {
    let Some(node) = tree.node(id) else {
        return Vec::new();
    };
    let Some(parent_id) = node.parent else {
        return Vec::new();
    };
    let Some(parent) = tree.node(parent_id) else {
        return Vec::new();
    };
    let mut items: Vec<(NodeId, &kerf_core::Node)> = parent
        .children
        .iter()
        .filter(|child| **child != id)
        .filter_map(|child| {
            tree.node(*child)
                .filter(|entry| !entry.deleted)
                .map(|entry| (*child, entry))
        })
        .collect();
    items.sort_by_key(|item| std::cmp::Reverse(item.1.size));
    items
        .into_iter()
        .take(6)
        .map(|(child_id, entry)| {
            let path = tree.path_string(child_id);
            json!({
                "name": entry.name.as_ref(),
                "path": if redact { redact_path(&path) } else { path },
                "sizeBytes": entry.size,
                "category": entry.category,
                "kind": if entry.is_dir() { "dir" } else { "file" },
            })
        })
        .collect()
}

pub fn redact_path(path: &str) -> String {
    let lower = path.to_ascii_lowercase();
    let Some(index) = lower.find("\\users\\") else {
        return path.to_string();
    };
    let start = index + "\\users\\".len();
    let rest = &path[start..];
    let end = rest.find('\\').unwrap_or(rest.len());
    if end == 0 {
        return path.to_string();
    }
    format!("{}<user>{}", &path[..start], &rest[end..])
}

fn normalized(path: &str) -> String {
    path.replace('/', "\\").to_ascii_lowercase()
}

fn is_system_path(path: &str) -> bool {
    let path = normalized(path);
    path == "c:\\windows"
        || path.starts_with("c:\\windows\\")
        || path.starts_with("c:\\program files")
        || path.starts_with("c:\\programdata\\microsoft")
        || path.starts_with("c:\\recovery")
        || path.starts_with("c:\\system volume information")
}

fn is_program_files(path: &str) -> bool {
    let path = normalized(path);
    path.starts_with("c:\\program files\\") || path.starts_with("c:\\program files (x86)\\")
}

fn is_appdata(path: &str) -> bool {
    normalized(path).contains("\\appdata\\")
}

fn is_temp(path: &str) -> bool {
    let path = normalized(path);
    path.contains("\\temp\\") || path.ends_with("\\temp")
}

#[cfg(test)]
mod tests {
    use super::*;
    use kerf_core::Category;

    fn sample() -> (Tree, NodeId) {
        let mut tree = Tree::new("me", "C:\\Users\\me");
        let appdata = tree
            .push_dir(0, "AppData", "C:\\Users\\me\\AppData", None)
            .unwrap();
        let temp = tree
            .push_dir(appdata, "Temp", "C:\\Users\\me\\AppData\\Local\\Temp", None)
            .unwrap();
        tree.push_file(temp, "cache.tmp", 4096, None, Category::AppData)
            .unwrap();
        tree.finalize();
        (tree, temp)
    }

    #[test]
    fn redacts_the_windows_user_name() {
        assert_eq!(
            redact_path("C:\\Users\\adri\\AppData\\Local"),
            "C:\\Users\\<user>\\AppData\\Local"
        );
        assert_eq!(redact_path("C:\\Users\\adri"), "C:\\Users\\<user>");
        assert_eq!(redact_path("D:\\Games\\Steam"), "D:\\Games\\Steam");
    }

    #[test]
    fn builds_a_compact_context_without_the_user_name() {
        let (tree, temp) = sample();
        let built = build(&tree, temp, true).unwrap();
        assert!(built.json.contains("<user>"));
        assert!(!built.json.contains("\\adri\\"));
        assert!(built.json.contains("\"localRisk\""));
        assert!(built.json.contains("\"siblings\""));
    }

    #[test]
    fn recognizes_windows_locations() {
        assert!(is_system_path("C:\\Windows\\System32\\foo.dll"));
        assert!(is_program_files("C:\\Program Files\\App\\app.exe"));
        assert!(is_appdata("C:\\Users\\me\\AppData\\Local\\foo"));
        assert!(is_temp("C:\\Users\\me\\AppData\\Local\\Temp\\foo.tmp"));
        assert!(!is_temp("C:\\Users\\me\\Documents\\temp.txt"));
    }
}
