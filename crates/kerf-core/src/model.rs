//! In-memory tree model.
//!
//! A flat arena of `u32` ids. Directories own their children through index lists;
//! aggregate sizes/counts are computed bottom-up in one reverse pass after scanning.
//! This keeps a million-entry tree compact and makes deletion O(depth + subtree).

use std::path::{Path, PathBuf};
use std::time::SystemTime;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::category::{Category, ALL_CATEGORIES};

pub type NodeId = u32;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum SizeMeasure {
    #[default]
    Logical,
    Allocated,
}

impl SizeMeasure {
    pub fn as_str(self) -> &'static str {
        match self {
            SizeMeasure::Logical => "logical",
            SizeMeasure::Allocated => "allocated",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            SizeMeasure::Logical => "Logical size",
            SizeMeasure::Allocated => "Size on disk",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "logical" => Some(SizeMeasure::Logical),
            "allocated" | "disk" | "on-disk" => Some(SizeMeasure::Allocated),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NodeKind {
    File,
    Dir,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Node {
    pub name: Box<str>,
    pub parent: Option<NodeId>,
    pub kind: NodeKind,
    /// File: logical bytes. Directory: aggregated subtree bytes after `finalize`.
    pub size: u64,
    /// Files in this subtree (a file counts as 1).
    pub file_count: u64,
    /// Directories below this one (a directory does not count itself).
    pub dir_count: u64,
    pub children: Vec<NodeId>,
    pub category: Category,
    pub modified: Option<SystemTime>,
    /// Full path, stored only for directories (files reconstruct it from the parent).
    pub dir_path: Option<Box<str>>,
    /// Index into `Tree::groups` when this directory is a smart group root.
    pub group: Option<u32>,
    pub deleted: bool,
}

impl Node {
    pub fn is_dir(&self) -> bool {
        self.kind == NodeKind::Dir
    }
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct CategoryStat {
    pub category: Category,
    pub bytes: u64,
    pub files: u64,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct Removal {
    pub bytes: u64,
    pub files: u64,
    pub dirs: u64,
}

#[derive(Debug, Error)]
pub enum TreeError {
    #[error("tree exceeded the maximum of {0} nodes")]
    TooManyNodes(usize),
    #[error("invalid node id {0}")]
    InvalidNode(NodeId),
    #[error("cannot remove the scan root")]
    RootProtected,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Tree {
    pub(crate) nodes: Vec<Node>,
    pub(crate) root: NodeId,
    root_path: Box<str>,
    pub errors: u64,
    pub skipped: u64,
    pub elapsed_ms: u64,
    pub scanned_at: SystemTime,
    #[serde(default)]
    pub measure: SizeMeasure,
    pub(crate) groups: Vec<crate::groups::Group>,
    largest: Vec<NodeId>,
}

impl Tree {
    pub fn new(root_name: &str, root_path: &str) -> Self {
        let root = Node {
            name: root_name.into(),
            parent: None,
            kind: NodeKind::Dir,
            size: 0,
            file_count: 0,
            dir_count: 0,
            children: Vec::new(),
            category: Category::Other,
            modified: None,
            dir_path: Some(root_path.into()),
            group: None,
            deleted: false,
        };
        Self {
            nodes: vec![root],
            root: 0,
            root_path: root_path.into(),
            errors: 0,
            skipped: 0,
            elapsed_ms: 0,
            scanned_at: SystemTime::now(),
            measure: SizeMeasure::Logical,
            groups: Vec::new(),
            largest: Vec::new(),
        }
    }

    pub fn root(&self) -> NodeId {
        self.root
    }

    pub fn root_path(&self) -> &str {
        &self.root_path
    }

    pub fn root_name(&self) -> &str {
        &self.nodes[self.root as usize].name
    }

    pub fn len(&self) -> usize {
        self.nodes.len()
    }

    pub fn is_empty(&self) -> bool {
        self.nodes.is_empty()
    }

    pub fn nodes(&self) -> &[Node] {
        &self.nodes
    }

    pub fn node(&self, id: NodeId) -> Option<&Node> {
        self.nodes.get(id as usize)
    }

    pub fn total_bytes(&self) -> u64 {
        self.nodes[self.root as usize].size
    }

    pub fn total_files(&self) -> u64 {
        self.nodes[self.root as usize].file_count
    }

    pub fn total_dirs(&self) -> u64 {
        self.nodes[self.root as usize].dir_count
    }

    pub fn push_node(&mut self, node: Node) -> Result<NodeId, TreeError> {
        if self.nodes.len() >= u32::MAX as usize {
            return Err(TreeError::TooManyNodes(u32::MAX as usize));
        }
        let id = self.nodes.len() as NodeId;
        self.nodes.push(node);
        Ok(id)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn push_file(
        &mut self,
        parent: NodeId,
        name: &str,
        size: u64,
        modified: Option<SystemTime>,
        category: Category,
    ) -> Result<NodeId, TreeError> {
        let id = self.push_node(Node {
            name: name.into(),
            parent: Some(parent),
            kind: NodeKind::File,
            size,
            file_count: 1,
            dir_count: 0,
            children: Vec::new(),
            category,
            modified,
            dir_path: None,
            group: None,
            deleted: false,
        })?;
        self.nodes[parent as usize].children.push(id);
        Ok(id)
    }

    pub fn push_dir(
        &mut self,
        parent: NodeId,
        name: &str,
        path: &str,
        modified: Option<SystemTime>,
    ) -> Result<NodeId, TreeError> {
        let id = self.push_node(Node {
            name: name.into(),
            parent: Some(parent),
            kind: NodeKind::Dir,
            size: 0,
            file_count: 0,
            dir_count: 0,
            children: Vec::new(),
            category: Category::Other,
            modified,
            dir_path: Some(path.into()),
            group: None,
            deleted: false,
        })?;
        self.nodes[parent as usize].children.push(id);
        Ok(id)
    }

    /// Aggregate sizes/counts, compute dominant directory categories, sort children
    /// by descending size and build the top-files index.
    pub fn finalize(&mut self) {
        // Bottom-up: children always have a larger id than their parent because the
        // scanner appends a directory before scanning its contents.
        for i in (1..self.nodes.len()).rev() {
            let node = &self.nodes[i];
            if node.deleted {
                continue;
            }
            let parent = node.parent;
            let size = node.size;
            let files = node.file_count;
            let dirs = if node.kind == NodeKind::Dir {
                1 + node.dir_count
            } else {
                0
            };
            if let Some(p) = parent {
                let p = &mut self.nodes[p as usize];
                p.size += size;
                p.file_count += files;
                p.dir_count += dirs;
            }
        }

        self.recompute_dir_categories();
        self.sort_children();
        self.rebuild_largest();
    }

    fn sort_children(&mut self) {
        for i in 0..self.nodes.len() {
            if self.nodes[i].kind != NodeKind::Dir || self.nodes[i].children.len() < 2 {
                continue;
            }
            let mut kids = std::mem::take(&mut self.nodes[i].children);
            let nodes = &self.nodes;
            kids.sort_unstable_by(|a, b| {
                let na = &nodes[*a as usize];
                let nb = &nodes[*b as usize];
                nb.size.cmp(&na.size).then_with(|| na.name.cmp(&nb.name))
            });
            self.nodes[i].children = kids;
        }
    }

    /// Recompute colors and ordering after a deletion without re-aggregating sizes.
    pub fn resort_and_recolor(&mut self) {
        self.recompute_dir_categories();
        self.sort_children();
        let roots: Vec<(NodeId, Category)> = self
            .groups
            .iter()
            .filter(|g| !g.deleted)
            .map(|g| {
                let cat = match g.kind {
                    k if k.is_game() => Category::Games,
                    crate::groups::GroupKind::Project => Category::Development,
                    _ => self.nodes[g.root as usize].category,
                };
                (g.root, cat)
            })
            .collect();
        for (root, cat) in roots {
            self.nodes[root as usize].category = cat;
        }
        let updates: Vec<(usize, Category)> = self
            .groups
            .iter()
            .enumerate()
            .filter(|(_, g)| !g.deleted)
            .map(|(i, g)| (i, self.nodes[g.root as usize].category))
            .collect();
        for (i, cat) in updates {
            self.groups[i].category = cat;
        }
        self.rebuild_largest();
    }

    /// Recompute dominant categories for every directory, children first.
    pub fn recompute_dir_categories(&mut self) {
        for i in (0..self.nodes.len()).rev() {
            if self.nodes[i].kind != NodeKind::Dir || self.nodes[i].deleted {
                continue;
            }
            let children = &self.nodes[i].children;
            let mut bytes = [0u64; Category::COUNT];
            for &c in children {
                let child = &self.nodes[c as usize];
                if child.deleted {
                    continue;
                }
                bytes[child.category.index()] += child.size.max(1);
            }
            let best = bytes
                .iter()
                .enumerate()
                .max_by_key(|(idx, b)| (**b, std::cmp::Reverse(*idx)))
                .map(|(idx, _)| idx)
                .unwrap_or(Category::Other.index());
            self.nodes[i].category = ALL_CATEGORIES[best];
        }
    }

    fn rebuild_largest(&mut self) {
        let mut files: Vec<(u64, NodeId)> = self
            .nodes
            .iter()
            .enumerate()
            .filter(|(_, n)| n.kind == NodeKind::File && !n.deleted)
            .map(|(i, n)| (n.size, i as NodeId))
            .collect();
        files.sort_unstable_by_key(|item| std::cmp::Reverse(item.0));
        files.truncate(1000);
        self.largest = files.into_iter().map(|(_, id)| id).collect();
    }

    /// Full path of a node. Files are reconstructed from their parent directory.
    pub fn path(&self, id: NodeId) -> PathBuf {
        let node = match self.nodes.get(id as usize) {
            Some(n) => n,
            None => return PathBuf::new(),
        };
        if let Some(p) = &node.dir_path {
            return PathBuf::from(p.as_ref());
        }
        match node.parent {
            Some(parent) => {
                let mut path = self.path(parent);
                path.push(node.name.as_ref());
                path
            }
            None => PathBuf::from(node.name.as_ref()),
        }
    }

    pub fn path_string(&self, id: NodeId) -> String {
        self.path(id).to_string_lossy().into_owned()
    }

    pub fn parent(&self, id: NodeId) -> Option<NodeId> {
        self.nodes.get(id as usize).and_then(|n| n.parent)
    }

    pub fn is_ancestor(&self, ancestor: NodeId, descendant: NodeId) -> bool {
        if ancestor == descendant {
            return false;
        }
        let mut cur = self.nodes.get(descendant as usize).and_then(|n| n.parent);
        while let Some(id) = cur {
            if id == ancestor {
                return true;
            }
            cur = self.nodes.get(id as usize).and_then(|n| n.parent);
        }
        false
    }

    pub fn depth(&self, id: NodeId) -> u16 {
        let mut depth = 0u16;
        let mut cur = self.nodes.get(id as usize).and_then(|n| n.parent);
        while let Some(p) = cur {
            depth = depth.saturating_add(1);
            cur = self.nodes.get(p as usize).and_then(|n| n.parent);
        }
        depth
    }

    pub fn top_files(
        &self,
        limit: usize,
        category: Option<Category>,
        query: Option<&str>,
    ) -> Vec<NodeId> {
        let needle = query
            .map(|q| q.trim().to_lowercase())
            .filter(|q| !q.is_empty());

        let mut items: Vec<(u64, NodeId)> = self
            .nodes
            .iter()
            .enumerate()
            .filter(|(_, n)| n.kind == NodeKind::File && !n.deleted)
            .filter(|(_, n)| category.is_none_or(|c| n.category == c))
            .filter(|(_, n)| {
                needle
                    .as_ref()
                    .is_none_or(|q| n.name.to_lowercase().contains(q))
            })
            .map(|(i, n)| (n.size, i as NodeId))
            .collect();
        items.sort_unstable_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
        items.truncate(limit);
        items.into_iter().map(|(_, id)| id).collect()
    }

    pub fn cached_largest(&self, limit: usize) -> Vec<NodeId> {
        self.largest
            .iter()
            .copied()
            .filter(|&id| !self.nodes[id as usize].deleted)
            .take(limit)
            .collect()
    }

    pub fn category_stats(&self) -> Vec<CategoryStat> {
        let mut bytes = [0u64; Category::COUNT];
        let mut files = [0u64; Category::COUNT];
        for n in &self.nodes {
            if n.deleted || n.kind != NodeKind::File {
                continue;
            }
            bytes[n.category.index()] += n.size;
            files[n.category.index()] += 1;
        }
        ALL_CATEGORIES
            .iter()
            .map(|&category| CategoryStat {
                category,
                bytes: bytes[category.index()],
                files: files[category.index()],
            })
            .collect()
    }

    /// Mark a subtree deleted, detach it and subtract its totals from all ancestors.
    /// The arena is not reindexed, so ids held by the UI remain valid (and resolve to
    /// deleted nodes).
    pub fn remove_subtree(&mut self, id: NodeId) -> Result<Removal, TreeError> {
        if id == self.root {
            return Err(TreeError::RootProtected);
        }
        let node = self
            .nodes
            .get(id as usize)
            .ok_or(TreeError::InvalidNode(id))?;
        if node.deleted {
            return Ok(Removal::default());
        }
        let removal = Removal {
            bytes: node.size,
            files: node.file_count,
            dirs: if node.kind == NodeKind::Dir {
                1 + node.dir_count
            } else {
                0
            },
        };

        let parent = node.parent;
        let mut cur = parent;
        while let Some(p) = cur {
            let pn = &mut self.nodes[p as usize];
            pn.size = pn.size.saturating_sub(removal.bytes);
            pn.file_count = pn.file_count.saturating_sub(removal.files);
            pn.dir_count = pn.dir_count.saturating_sub(removal.dirs);
            cur = pn.parent;
        }

        if let Some(p) = parent {
            self.nodes[p as usize].children.retain(|&c| c != id);
        }

        let mut stack = vec![id];
        while let Some(nid) = stack.pop() {
            let node = &mut self.nodes[nid as usize];
            if node.deleted {
                continue;
            }
            node.deleted = true;
            stack.extend(node.children.iter().copied());
        }

        let group_indices: Vec<usize> = self
            .groups
            .iter()
            .enumerate()
            .filter(|(_, g)| g.root == id || self.is_ancestor(id, g.root))
            .map(|(i, _)| i)
            .collect();
        for gi in group_indices {
            self.groups[gi].deleted = true;
        }

        // Active ancestor groups shrink by the removed bytes/files.
        let group_roots: Vec<(usize, NodeId)> = self
            .groups
            .iter()
            .enumerate()
            .filter(|(_, g)| !g.deleted)
            .map(|(i, g)| (i, g.root))
            .collect();
        for (gi, groot) in group_roots {
            if self.is_ancestor(groot, id) {
                let g = &mut self.groups[gi];
                g.size = g.size.saturating_sub(removal.bytes);
                g.files = g.files.saturating_sub(removal.files);
            }
        }

        Ok(removal)
    }

    /// Remove a node only if it is a file or an empty directory. Used by tests and
    /// by future "prune empty folders" features.
    pub fn remove_leaf(&mut self, id: NodeId) -> Result<Removal, TreeError> {
        let node = self
            .nodes
            .get(id as usize)
            .ok_or(TreeError::InvalidNode(id))?;
        if node.kind == NodeKind::Dir && !node.children.is_empty() {
            return Err(TreeError::InvalidNode(id));
        }
        self.remove_subtree(id)
    }
}

/// True when `child` is inside `parent` (Windows case-insensitive, separator-aware).
pub fn path_is_under(parent: &str, child: &str) -> bool {
    let p = normalize_path(parent);
    let c = normalize_path(child);
    if p.is_empty() || c.is_empty() {
        return false;
    }
    if p == c {
        return true;
    }
    let prefix = if p.ends_with('\\') {
        p
    } else {
        format!("{p}\\")
    };
    c.starts_with(&prefix)
}

fn normalize_path(p: &str) -> String {
    let mut s = p.replace('/', "\\").to_lowercase();
    while s.len() > 3 && s.ends_with('\\') {
        s.pop();
    }
    s
}

/// Build a `Path` from a display string.
pub fn to_path(s: &str) -> PathBuf {
    Path::new(s).to_path_buf()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_tree() -> Tree {
        let mut tree = Tree::new("root", "C:\\root");
        let a = tree.push_dir(0, "a", "C:\\root\\a", None).unwrap();
        let b = tree.push_dir(a, "b", "C:\\root\\a\\b", None).unwrap();
        tree.push_file(a, "one.bin", 100, None, Category::Other)
            .unwrap();
        tree.push_file(b, "two.bin", 50, None, Category::Other)
            .unwrap();
        tree.push_file(0, "three.bin", 25, None, Category::Other)
            .unwrap();
        tree.finalize();
        tree
    }

    #[test]
    fn aggregates_sizes_and_counts() {
        let tree = sample_tree();
        assert_eq!(tree.total_bytes(), 175);
        assert_eq!(tree.total_files(), 3);
        assert_eq!(tree.total_dirs(), 2);
        assert_eq!(tree.node(0).unwrap().children.len(), 2);
    }

    #[test]
    fn reconstructs_paths() {
        let tree = sample_tree();
        let file = tree
            .nodes
            .iter()
            .position(|n| n.name.as_ref() == "two.bin")
            .unwrap() as NodeId;
        assert_eq!(tree.path_string(file), "C:\\root\\a\\b\\two.bin");
    }

    #[test]
    fn removal_updates_ancestors() {
        let mut tree = sample_tree();
        let a = tree
            .nodes
            .iter()
            .position(|n| n.name.as_ref() == "a")
            .unwrap() as NodeId;
        let removed = tree.remove_subtree(a).unwrap();
        assert_eq!(removed.bytes, 150);
        assert_eq!(tree.total_bytes(), 25);
        assert_eq!(tree.total_files(), 1);
        assert!(tree.node(a).unwrap().deleted);
    }

    #[test]
    fn root_is_protected() {
        let mut tree = sample_tree();
        assert!(matches!(
            tree.remove_subtree(0),
            Err(TreeError::RootProtected)
        ));
    }

    #[test]
    fn path_prefix_is_separator_aware() {
        assert!(path_is_under("C:\\Users\\A", "c:\\users\\a\\file.txt"));
        assert!(!path_is_under("C:\\Users\\A", "C:\\Users\\AB\\file.txt"));
        assert!(path_is_under("C:\\", "C:\\Windows"));
    }

    #[test]
    fn category_totals_cover_all_files() {
        let tree = sample_tree();
        let total: u64 = tree.category_stats().iter().map(|s| s.bytes).sum();
        assert_eq!(total, tree.total_bytes());
    }
}
