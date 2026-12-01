//! Compare two scans of the same root.
//!
//! The previous snapshot is kept next to the current one, so the UI can answer
//! "what changed since last time?" without walking the filesystem again.

use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap};
use std::time::UNIX_EPOCH;

use serde::Serialize;

use crate::category::Category;
use crate::model::{NodeId, Tree};

/// Entries smaller than this are noise in the "top changes" lists.
const MIN_ENTRY_BYTES: u64 = 1 << 20;
const TOP_LIMIT: usize = 30;
const CHILD_LIMIT: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ChangeKind {
    Added,
    Removed,
    Grew,
    Shrunk,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangeEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    /// Positive when bytes were added or grew, negative when they were removed.
    pub delta: i64,
    pub kind: ChangeKind,
    /// Only set for entries that still exist in the current tree.
    pub node: Option<NodeId>,
    pub file_count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryDelta {
    pub category: Category,
    pub delta: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangeSet {
    pub added_bytes: u64,
    pub removed_bytes: u64,
    pub net_bytes: i64,
    pub added_files: u64,
    pub removed_files: u64,
    pub changed_files: u64,
    pub old_total_bytes: u64,
    pub new_total_bytes: u64,
    pub old_files: u64,
    pub new_files: u64,
    pub categories: Vec<CategoryDelta>,
    pub top_dirs: Vec<ChangeEntry>,
    pub top_files: Vec<ChangeEntry>,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangeReport {
    pub available: bool,
    pub reason: Option<String>,
    pub previous_scanned_at: Option<u64>,
    pub current_scanned_at: u64,
    pub changes: Option<ChangeSet>,
}

impl ChangeReport {
    pub fn unavailable(current_scanned_at: u64, reason: &str) -> Self {
        Self {
            available: false,
            reason: Some(reason.to_string()),
            previous_scanned_at: None,
            current_scanned_at,
            changes: None,
        }
    }
}

/// Compare the current tree with the previous snapshot of the same root.
pub fn diff(old: &Tree, new: &Tree) -> ChangeReport {
    let current = millis(new.scanned_at);
    if normalize_root(old.root_path()) != normalize_root(new.root_path()) {
        return ChangeReport::unavailable(current, "root_mismatch");
    }
    if old.measure != new.measure {
        return ChangeReport::unavailable(current, "measure_mismatch");
    }

    let mut acc = Acc::default();
    let mut top_dirs = Vec::new();
    walk_children(
        old,
        old.root(),
        new,
        new.root(),
        &mut acc,
        &mut top_dirs,
        true,
    );

    top_dirs.sort_by(|a, b| {
        b.delta
            .unsigned_abs()
            .cmp(&a.delta.unsigned_abs())
            .then_with(|| a.path.cmp(&b.path))
    });
    let mut truncated = acc.top_files.truncated;
    if top_dirs.len() > TOP_LIMIT {
        top_dirs.truncate(TOP_LIMIT);
        truncated = true;
    }

    let old_stats = old.category_stats();
    let new_stats = new.category_stats();
    let mut categories: Vec<CategoryDelta> = old_stats
        .iter()
        .zip(new_stats.iter())
        .filter_map(|(before, after)| {
            let delta = after.bytes as i64 - before.bytes as i64;
            (delta != 0).then_some(CategoryDelta {
                category: after.category,
                delta,
            })
        })
        .collect();
    categories.sort_by(|a, b| {
        b.delta
            .unsigned_abs()
            .cmp(&a.delta.unsigned_abs())
            .then_with(|| a.category.index().cmp(&b.category.index()))
    });

    ChangeReport {
        available: true,
        reason: None,
        previous_scanned_at: Some(millis(old.scanned_at)),
        current_scanned_at: current,
        changes: Some(ChangeSet {
            added_bytes: acc.added_bytes,
            removed_bytes: acc.removed_bytes,
            net_bytes: new.total_bytes() as i64 - old.total_bytes() as i64,
            added_files: acc.added_files,
            removed_files: acc.removed_files,
            changed_files: acc.changed_files,
            old_total_bytes: old.total_bytes(),
            new_total_bytes: new.total_bytes(),
            old_files: old.total_files(),
            new_files: new.total_files(),
            categories,
            top_dirs,
            top_files: acc.top_files.into_sorted(),
            truncated,
        }),
    }
}

/// Direct children of `node` whose size changed between the two scans.
pub fn diff_children(old: &Tree, new: &Tree, node: NodeId) -> Vec<ChangeEntry> {
    let Some(current) = new.node(node) else {
        return Vec::new();
    };
    if !current.is_dir() {
        return Vec::new();
    }
    let Some(previous) = match_node(old, new, node) else {
        // The directory itself is new, so every child is new.
        let mut entries: Vec<ChangeEntry> = current
            .children
            .iter()
            .filter_map(|&child| new.node(child).map(|child_node| (child, child_node)))
            .filter(|(_, child_node)| !child_node.deleted && child_node.size > 0)
            .map(|(child, child_node)| {
                entry_for_new(
                    new,
                    child,
                    child_node,
                    child_node.size as i64,
                    ChangeKind::Added,
                )
            })
            .collect();
        sort_and_cap(&mut entries);
        return entries;
    };

    let mut entries = Vec::new();
    collect_child_entries(old, previous, new, node, &mut entries);
    let mut entries: Vec<ChangeEntry> = entries
        .into_iter()
        .filter(|entry| entry.delta != 0)
        .collect();
    sort_and_cap(&mut entries);
    entries
}

fn sort_and_cap(entries: &mut Vec<ChangeEntry>) {
    entries.sort_by(|a, b| {
        b.delta
            .unsigned_abs()
            .cmp(&a.delta.unsigned_abs())
            .then_with(|| a.path.cmp(&b.path))
    });
    if entries.len() > CHILD_LIMIT {
        entries.truncate(CHILD_LIMIT);
    }
}

#[derive(Default)]
struct Acc {
    added_bytes: u64,
    removed_bytes: u64,
    added_files: u64,
    removed_files: u64,
    changed_files: u64,
    top_files: Bounded,
}

impl Acc {
    fn added(&mut self, node: &crate::model::Node) {
        self.added_bytes += node.size;
        if node.is_dir() {
            self.added_files += node.file_count;
        } else {
            self.added_files += 1;
        }
    }

    fn removed(&mut self, node: &crate::model::Node) {
        self.removed_bytes += node.size;
        if node.is_dir() {
            self.removed_files += node.file_count;
        } else {
            self.removed_files += 1;
        }
    }
}

fn walk_children(
    old: &Tree,
    old_dir: NodeId,
    new: &Tree,
    new_dir: NodeId,
    acc: &mut Acc,
    top_dirs: &mut Vec<ChangeEntry>,
    collect_dirs: bool,
) {
    let (Some(before), Some(after)) = (old.node(old_dir), new.node(new_dir)) else {
        return;
    };
    let before_map = child_map(old, before);
    let after_map = child_map(new, after);

    for (name, &child) in &before_map {
        if after_map.contains_key(name) {
            continue;
        }
        let node = match old.node(child) {
            Some(node) if !node.deleted => node,
            _ => continue,
        };
        acc.removed(node);
        if node.is_dir() {
            if collect_dirs {
                top_dirs.push(entry_for_old(old, child, node));
            }
        } else if node.size >= MIN_ENTRY_BYTES {
            acc.top_files.push(entry_for_old(old, child, node));
        }
    }

    for (name, &child) in &after_map {
        let node = match new.node(child) {
            Some(node) if !node.deleted => node,
            _ => continue,
        };
        let Some(&previous) = before_map.get(name) else {
            acc.added(node);
            if node.is_dir() {
                if collect_dirs {
                    top_dirs.push(entry_for_new(
                        new,
                        child,
                        node,
                        node.size as i64,
                        ChangeKind::Added,
                    ));
                }
            } else if node.size >= MIN_ENTRY_BYTES {
                acc.top_files.push(entry_for_new(
                    new,
                    child,
                    node,
                    node.size as i64,
                    ChangeKind::Added,
                ));
            }
            continue;
        };

        let Some(previous_node) = old.node(previous).filter(|node| !node.deleted) else {
            acc.added(node);
            continue;
        };

        if node.is_dir() && previous_node.is_dir() {
            if collect_dirs {
                let delta = node.size as i64 - previous_node.size as i64;
                if delta != 0 {
                    top_dirs.push(entry_for_new(
                        new,
                        child,
                        node,
                        delta,
                        if delta > 0 {
                            ChangeKind::Grew
                        } else {
                            ChangeKind::Shrunk
                        },
                    ));
                }
            }
            walk_children(old, previous, new, child, acc, top_dirs, false);
            continue;
        }

        if node.is_dir() != previous_node.is_dir() {
            // A file became a directory (or the other way around): report it as a
            // removal plus an addition so both totals stay honest.
            acc.removed(previous_node);
            acc.added(node);
            continue;
        }

        let delta = node.size as i64 - previous_node.size as i64;
        if delta == 0 {
            continue;
        }
        acc.changed_files += 1;
        if delta > 0 {
            acc.added_bytes += delta as u64;
        } else {
            acc.removed_bytes += delta.unsigned_abs();
        }
        if let Some(entry) = make_file_entry(
            new,
            child,
            node,
            delta,
            if delta > 0 {
                ChangeKind::Grew
            } else {
                ChangeKind::Shrunk
            },
        ) {
            acc.top_files.push(entry);
        }
    }
}

fn collect_child_entries(
    old: &Tree,
    old_dir: NodeId,
    new: &Tree,
    new_dir: NodeId,
    entries: &mut Vec<ChangeEntry>,
) {
    let (Some(before), Some(after)) = (old.node(old_dir), new.node(new_dir)) else {
        return;
    };
    let before_map = child_map(old, before);
    let after_map = child_map(new, after);

    for (name, &child) in &after_map {
        let Some(node) = new.node(child).filter(|node| !node.deleted) else {
            continue;
        };
        match before_map
            .get(name)
            .and_then(|&id| old.node(id))
            .filter(|node| !node.deleted)
        {
            None => entries.push(entry_for_new(
                new,
                child,
                node,
                node.size as i64,
                ChangeKind::Added,
            )),
            Some(previous) => {
                let delta = node.size as i64 - previous.size as i64;
                if delta != 0 {
                    entries.push(entry_for_new(
                        new,
                        child,
                        node,
                        delta,
                        if delta > 0 {
                            ChangeKind::Grew
                        } else {
                            ChangeKind::Shrunk
                        },
                    ));
                }
            }
        }
    }

    for (name, &child) in &before_map {
        if after_map.contains_key(name) {
            continue;
        }
        if let Some(node) = old.node(child).filter(|node| !node.deleted) {
            entries.push(entry_for_old(old, child, node));
        }
    }
}

fn entry_for_new(
    tree: &Tree,
    id: NodeId,
    node: &crate::model::Node,
    delta: i64,
    kind: ChangeKind,
) -> ChangeEntry {
    ChangeEntry {
        name: node.name.to_string(),
        path: tree.path_string(id),
        is_dir: node.is_dir(),
        delta,
        kind,
        node: Some(id),
        file_count: node.file_count,
    }
}

fn entry_for_old(tree: &Tree, id: NodeId, node: &crate::model::Node) -> ChangeEntry {
    ChangeEntry {
        name: node.name.to_string(),
        path: tree.path_string(id),
        is_dir: node.is_dir(),
        delta: -(node.size as i64),
        kind: ChangeKind::Removed,
        node: None,
        file_count: node.file_count,
    }
}

fn make_file_entry(
    tree: &Tree,
    id: NodeId,
    node: &crate::model::Node,
    delta: i64,
    kind: ChangeKind,
) -> Option<ChangeEntry> {
    if delta.unsigned_abs() < MIN_ENTRY_BYTES {
        return None;
    }
    Some(ChangeEntry {
        name: node.name.to_string(),
        path: tree.path_string(id),
        is_dir: false,
        delta,
        kind,
        node: Some(id),
        file_count: 1,
    })
}

fn child_map(tree: &Tree, dir: &crate::model::Node) -> HashMap<String, NodeId> {
    let mut map = HashMap::with_capacity(dir.children.len());
    for &child in &dir.children {
        if let Some(node) = tree.node(child) {
            if !node.deleted {
                map.entry(node.name.to_lowercase()).or_insert(child);
            }
        }
    }
    map
}

fn match_node(old: &Tree, new: &Tree, mut node: NodeId) -> Option<NodeId> {
    let mut names = Vec::new();
    while node != new.root() {
        let current = new.node(node)?;
        names.push(current.name.to_lowercase());
        node = current.parent?;
    }
    names.reverse();

    let mut matched = old.root();
    for name in names {
        let current = old.node(matched)?;
        matched = current.children.iter().copied().find(|&child| {
            old.node(child)
                .map(|node| !node.deleted && node.name.to_lowercase() == name)
                .unwrap_or(false)
        })?;
    }
    Some(matched)
}

fn normalize_root(path: &str) -> String {
    path.trim_end_matches(['\\', '/'])
        .replace('/', "\\")
        .to_lowercase()
}

fn millis(time: std::time::SystemTime) -> u64 {
    time.duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(PartialEq, Eq)]
struct Ranked(ChangeEntry);

impl Ord for Ranked {
    fn cmp(&self, other: &Self) -> Ordering {
        other
            .0
            .delta
            .unsigned_abs()
            .cmp(&self.0.delta.unsigned_abs())
            .then_with(|| self.0.path.cmp(&other.0.path))
    }
}

impl PartialOrd for Ranked {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

#[derive(Default)]
struct Bounded {
    heap: BinaryHeap<Ranked>,
    truncated: bool,
}
impl Bounded {
    fn push(&mut self, entry: ChangeEntry) {
        if entry.delta.unsigned_abs() < MIN_ENTRY_BYTES {
            return;
        }
        if self.heap.len() < TOP_LIMIT {
            self.heap.push(Ranked(entry));
            return;
        }
        let smallest = self
            .heap
            .peek()
            .map(|ranked| ranked.0.delta.unsigned_abs())
            .unwrap_or(0);
        if entry.delta.unsigned_abs() > smallest {
            self.heap.pop();
            self.heap.push(Ranked(entry));
        }
        self.truncated = true;
    }

    fn into_sorted(self) -> Vec<ChangeEntry> {
        let mut entries: Vec<ChangeEntry> = self.heap.into_iter().map(|ranked| ranked.0).collect();
        entries.sort_by(|a, b| {
            b.delta
                .unsigned_abs()
                .cmp(&a.delta.unsigned_abs())
                .then_with(|| a.path.cmp(&b.path))
        });
        entries
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::category::Category;

    const MB: u64 = 1 << 20;

    fn base() -> Tree {
        let mut tree = Tree::new("root", "C:\\root");
        let docs = tree.push_dir(0, "docs", "C:\\root\\docs", None).unwrap();
        tree.push_file(docs, "a.mp4", 100 * MB, None, Category::Video)
            .unwrap();
        tree.push_file(docs, "b.bin", 200 * MB, None, Category::Other)
            .unwrap();
        let gone = tree.push_dir(0, "gone", "C:\\root\\gone", None).unwrap();
        tree.push_file(gone, "c.bin", 50 * MB, None, Category::Other)
            .unwrap();
        tree.push_file(0, "keep.bin", 10 * MB, None, Category::Other)
            .unwrap();
        tree.push_file(0, "same.bin", 300 * MB, None, Category::Other)
            .unwrap();
        tree.finalize();
        tree
    }

    fn next_scan() -> Tree {
        let mut tree = Tree::new("root", "C:\\root");
        let docs = tree.push_dir(0, "docs", "C:\\root\\docs", None).unwrap();
        tree.push_file(docs, "a.mp4", 150 * MB, None, Category::Video)
            .unwrap();
        tree.push_file(docs, "e.bin", 400 * MB, None, Category::Other)
            .unwrap();
        tree.push_file(0, "keep.bin", 10 * MB, None, Category::Other)
            .unwrap();
        tree.push_file(0, "same.bin", 300 * MB, None, Category::Other)
            .unwrap();
        tree.finalize();
        tree
    }

    #[test]
    fn reports_additions_removals_and_growth() {
        let report = diff(&base(), &next_scan());
        assert!(report.available);
        let changes = report.changes.unwrap();
        assert_eq!(changes.added_bytes, 450 * MB);
        assert_eq!(changes.removed_bytes, 250 * MB);
        assert_eq!(changes.net_bytes, 200 * MB as i64);
        assert_eq!(changes.added_files, 1);
        assert_eq!(changes.removed_files, 2);
        assert_eq!(changes.changed_files, 1);
        assert_eq!(changes.top_files[0].name, "e.bin");
        assert_eq!(changes.top_files[0].delta, 400 * MB as i64);
        let docs = changes
            .top_dirs
            .iter()
            .find(|entry| entry.name == "docs")
            .unwrap();
        assert_eq!(docs.delta, 250 * MB as i64);
        let gone = changes
            .top_dirs
            .iter()
            .find(|entry| entry.name == "gone")
            .unwrap();
        assert_eq!(gone.delta, -(50 * MB as i64));
    }

    #[test]
    fn refuses_to_compare_different_roots_or_measures() {
        let other_root = Tree::new("root", "D:\\elsewhere");
        let report = diff(&base(), &other_root);
        assert!(!report.available);
        assert_eq!(report.reason.as_deref(), Some("root_mismatch"));

        let mut allocated = next_scan();
        allocated.measure = crate::model::SizeMeasure::Allocated;
        let report = diff(&base(), &allocated);
        assert!(!report.available);
        assert_eq!(report.reason.as_deref(), Some("measure_mismatch"));
    }

    #[test]
    fn children_drill_down_lists_direct_changes() {
        let old = base();
        let new = next_scan();
        let docs = new
            .node(new.root())
            .unwrap()
            .children
            .iter()
            .copied()
            .find(|&id| new.node(id).unwrap().name.as_ref() == "docs")
            .unwrap();
        let entries = diff_children(&old, &new, docs);
        assert_eq!(entries.len(), 3);
        assert_eq!(entries[0].name, "e.bin");
        assert_eq!(entries[0].kind, ChangeKind::Added);
        assert_eq!(entries[1].name, "b.bin");
        assert_eq!(entries[1].kind, ChangeKind::Removed);
        assert_eq!(entries[2].name, "a.mp4");
        assert_eq!(entries[2].kind, ChangeKind::Grew);
    }

    #[test]
    fn unavailable_report_keeps_the_current_timestamp() {
        let report = ChangeReport::unavailable(42, "no_previous");
        assert!(!report.available);
        assert_eq!(report.current_scanned_at, 42);
        assert!(report.changes.is_none());
    }
}
