//! Squarified treemap layout.
//!
//! Geometry is computed in Rust so the UI only paints what is visible. The layout is
//! deterministic, bounded by a tile cap and an area threshold, and collapses smart
//! group roots into a single tile when grouping is enabled.

use serde::Serialize;

use crate::model::{NodeId, NodeKind, Tree};

#[derive(Debug, Clone, Copy, Default, Serialize)]
pub struct TileRect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

impl TileRect {
    pub fn area(&self) -> f32 {
        self.width.max(0.0) * self.height.max(0.0)
    }

    pub fn contains(&self, x: f32, y: f32) -> bool {
        x >= self.x && y >= self.y && x <= self.x + self.width && y <= self.y + self.height
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Tile {
    pub id: NodeId,
    pub rect: TileRect,
    pub depth: u16,
    pub group: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct Label {
    pub id: NodeId,
    pub rect: TileRect,
    pub depth: u16,
}

#[derive(Debug, Clone, Serialize)]
pub struct Container {
    pub id: NodeId,
    pub rect: TileRect,
    pub depth: u16,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct TreemapLayout {
    pub tiles: Vec<Tile>,
    pub labels: Vec<Label>,
    pub containers: Vec<Container>,
    pub hidden_bytes: u64,
    pub hidden_nodes: u64,
}

#[derive(Debug, Clone, Copy)]
pub struct TreemapOptions {
    pub width: f32,
    pub height: f32,
    pub grouping: bool,
    pub max_tiles: usize,
    pub min_area: f64,
    pub padding: f64,
    pub max_depth: u16,
}

impl Default for TreemapOptions {
    fn default() -> Self {
        Self {
            width: 1200.0,
            height: 800.0,
            grouping: true,
            max_tiles: 12_000,
            min_area: 6.0,
            padding: 1.5,
            max_depth: 40,
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct FRect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

impl FRect {
    fn area(&self) -> f64 {
        self.w.max(0.0) * self.h.max(0.0)
    }

    fn shrink(&self, px: f64) -> FRect {
        let px = px.min(self.w / 3.0).min(self.h / 3.0).max(0.0);
        FRect {
            x: self.x + px,
            y: self.y + px,
            w: (self.w - px * 2.0).max(0.0),
            h: (self.h - px * 2.0).max(0.0),
        }
    }

    fn to_rect(self) -> TileRect {
        TileRect {
            x: self.x as f32,
            y: self.y as f32,
            width: self.w.max(0.0) as f32,
            height: self.h.max(0.0) as f32,
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct Weighted {
    id: NodeId,
    weight: f64,
}

pub fn layout(tree: &Tree, root: NodeId, opts: TreemapOptions) -> TreemapLayout {
    let out = TreemapLayout::default();
    if opts.width <= 1.0 || opts.height <= 1.0 || opts.max_tiles == 0 {
        return out;
    }
    let Some(node) = tree.node(root) else {
        return out;
    };
    if node.deleted {
        return out;
    }

    let full = FRect {
        x: 0.0,
        y: 0.0,
        w: opts.width as f64,
        h: opts.height as f64,
    };
    let mut ctx = LayoutCtx { tree, opts, out };
    if node.kind == NodeKind::File {
        ctx.push_tile(root, full, 0, false);
        return ctx.out;
    }
    ctx.layout_dir(root, full, 0);
    ctx.out
}

struct LayoutCtx<'a> {
    tree: &'a Tree,
    opts: TreemapOptions,
    out: TreemapLayout,
}

impl<'a> LayoutCtx<'a> {
    fn layout_dir(&mut self, id: NodeId, rect: FRect, depth: u16) {
        if rect.area() < self.opts.min_area {
            self.hide(id);
            return;
        }
        if self.out.tiles.len() >= self.opts.max_tiles {
            self.hide(id);
            return;
        }
        if depth >= self.opts.max_depth {
            self.hide(id);
            return;
        }

        let Some(node) = self.tree.node(id) else {
            return;
        };
        if node.deleted {
            return;
        }

        if id != self.tree.root() && self.tree.group_for(id).is_some() && self.opts.grouping {
            self.push_tile(id, rect, depth, true);
            self.push_label(id, rect, depth);
            return;
        }
        if depth > 0 && rect.area() > 700.0 && self.out.containers.len() < 500 {
            self.out.containers.push(Container {
                id,
                rect: rect.to_rect(),
                depth,
            });
        }

        let children: Vec<Weighted> = node
            .children
            .iter()
            .copied()
            .filter(|&c| self.tree.node(c).is_some_and(|n| !n.deleted && n.size > 0))
            .map(|c| Weighted {
                id: c,
                weight: self.tree.node(c).map(|n| n.size).unwrap_or(0) as f64,
            })
            .collect();

        if children.is_empty() {
            return;
        }

        let mut rects = Vec::with_capacity(children.len());
        squarify(&children, rect, &mut rects);

        for (child, child_rect) in rects {
            let Some(child_node) = self.tree.node(child) else {
                continue;
            };
            let pad = if child_node.kind == NodeKind::Dir {
                self.opts.padding
            } else {
                self.opts.padding * 0.2
            };
            let inner = child_rect.shrink(pad);
            if inner.area() < self.opts.min_area {
                self.hide(child);
                continue;
            }
            if child_node.kind == NodeKind::Dir {
                self.layout_dir(child, inner, depth + 1);
            } else {
                self.push_tile(child, inner, depth + 1, false);
            }
        }

        if depth > 0 && rect.w > 64.0 && rect.h > 22.0 {
            self.push_label(id, rect, depth);
        }
    }

    fn push_tile(&mut self, id: NodeId, rect: FRect, depth: u16, group: bool) {
        if self.out.tiles.len() >= self.opts.max_tiles {
            self.hide(id);
            return;
        }
        self.out.tiles.push(Tile {
            id,
            rect: rect.to_rect(),
            depth,
            group,
        });
    }

    fn push_label(&mut self, id: NodeId, rect: FRect, depth: u16) {
        if self.out.labels.len() < 300 && rect.w > 48.0 && rect.h > 18.0 {
            self.out.labels.push(Label {
                id,
                rect: rect.to_rect(),
                depth,
            });
        }
    }

    fn hide(&mut self, id: NodeId) {
        if let Some(node) = self.tree.node(id) {
            self.out.hidden_bytes = self.out.hidden_bytes.saturating_add(node.size);
            self.out.hidden_nodes += 1;
        }
    }
}

/// Classic squarified treemap. `items` must be sorted by descending weight.
fn squarify(items: &[Weighted], rect: FRect, out: &mut Vec<(NodeId, FRect)>) {
    let total: f64 = items.iter().map(|i| i.weight).sum();
    if total <= 0.0 || rect.area() <= 0.0 {
        return;
    }
    let scale = rect.area() / total;
    let mut remaining = rect;
    let mut row: Vec<usize> = Vec::new();
    let mut i = 0;

    while i < items.len() {
        let side = remaining.w.min(remaining.h);
        if side <= 0.0001 {
            break;
        }
        if row.is_empty() {
            row.push(i);
            i += 1;
            continue;
        }
        let current = worst_ratio(&row, items, side, scale);
        let mut candidate = row.clone();
        candidate.push(i);
        let next = worst_ratio(&candidate, items, side, scale);
        if next <= current {
            row = candidate;
            i += 1;
        } else {
            layout_row(&row, items, &mut remaining, scale, out);
            row.clear();
        }
    }
    if !row.is_empty() {
        layout_row(&row, items, &mut remaining, scale, out);
    }
}

fn worst_ratio(row: &[usize], items: &[Weighted], side: f64, scale: f64) -> f64 {
    let mut sum = 0.0f64;
    let mut max = f64::MIN;
    let mut min = f64::MAX;
    for &idx in row {
        let area = items[idx].weight * scale;
        sum += area;
        max = max.max(area);
        min = min.min(area);
    }
    if sum <= 0.0 || min <= 0.0 {
        return f64::INFINITY;
    }
    let s2 = side * side;
    let sum2 = sum * sum;
    (s2 * max / sum2).max(sum2 / (s2 * min))
}

fn layout_row(
    row: &[usize],
    items: &[Weighted],
    rect: &mut FRect,
    scale: f64,
    out: &mut Vec<(NodeId, FRect)>,
) {
    if row.is_empty() || rect.w <= 0.0 || rect.h <= 0.0 {
        return;
    }
    let row_area: f64 = row.iter().map(|&i| items[i].weight * scale).sum();
    if row_area <= 0.0 {
        return;
    }

    if rect.w >= rect.h {
        // Vertical column along the shorter side (height).
        let col_w = (row_area / rect.h).min(rect.w).max(0.0);
        if col_w <= 0.0 {
            return;
        }
        let mut y = rect.y;
        for &idx in row {
            let area = items[idx].weight * scale;
            let h = (area / col_w).min(rect.y + rect.h - y).max(0.0);
            out.push((
                items[idx].id,
                FRect {
                    x: rect.x,
                    y,
                    w: col_w,
                    h,
                },
            ));
            y += h;
        }
        rect.x += col_w;
        rect.w = (rect.w - col_w).max(0.0);
    } else {
        // Horizontal band along the shorter side (width).
        let row_h = (row_area / rect.w).min(rect.h).max(0.0);
        if row_h <= 0.0 {
            return;
        }
        let mut x = rect.x;
        for &idx in row {
            let area = items[idx].weight * scale;
            let w = (area / row_h).min(rect.x + rect.w - x).max(0.0);
            out.push((
                items[idx].id,
                FRect {
                    x,
                    y: rect.y,
                    w,
                    h: row_h,
                },
            ));
            x += w;
        }
        rect.y += row_h;
        rect.h = (rect.h - row_h).max(0.0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::category::Category;
    use crate::groups::{GroupKind, GroupOptions};
    use std::fs;

    fn synthetic() -> (Tree, NodeId) {
        let mut tree = Tree::new("root", "C:\\root");
        let a = tree.push_dir(0, "a", "C:\\root\\a", None).unwrap();
        let b = tree.push_dir(0, "b", "C:\\root\\b", None).unwrap();
        for i in 0..20 {
            tree.push_file(
                a,
                &format!("a{i}.bin"),
                (20 - i) * 1000,
                None,
                Category::Other,
            )
            .unwrap();
        }
        for i in 0..10 {
            tree.push_file(
                b,
                &format!("b{i}.bin"),
                (10 - i) * 700,
                None,
                Category::Other,
            )
            .unwrap();
        }
        tree.finalize();
        (tree, a)
    }

    #[test]
    fn squarify_covers_area_without_overlap() {
        let items: Vec<Weighted> = [100.0, 60.0, 40.0, 30.0, 20.0, 10.0]
            .iter()
            .enumerate()
            .map(|(i, w)| Weighted {
                id: i as NodeId,
                weight: *w,
            })
            .collect();
        let rect = FRect {
            x: 0.0,
            y: 0.0,
            w: 400.0,
            h: 300.0,
        };
        let mut out = Vec::new();
        squarify(&items, rect, &mut out);
        assert_eq!(out.len(), items.len());
        let total_area: f64 = out.iter().map(|(_, r)| r.area()).sum();
        assert!((total_area - rect.area()).abs() < 0.01);
        for (_, r) in &out {
            assert!(r.x >= -0.001 && r.y >= -0.001);
            assert!(r.x + r.w <= 400.001 && r.y + r.h <= 300.001);
        }
        for i in 0..out.len() {
            for j in (i + 1)..out.len() {
                let a = out[i].1;
                let b = out[j].1;
                let overlap_w = (a.x + a.w).min(b.x + b.w) - a.x.max(b.x);
                let overlap_h = (a.y + a.h).min(b.y + b.h) - a.y.max(b.y);
                assert!(overlap_w <= 0.01 || overlap_h <= 0.01);
            }
        }
    }

    #[test]
    fn layout_is_deterministic_and_bounded() {
        let (tree, _) = synthetic();
        let opts = TreemapOptions {
            width: 800.0,
            height: 600.0,
            ..Default::default()
        };
        let a = layout(&tree, 0, opts);
        let b = layout(&tree, 0, opts);
        assert_eq!(a.tiles.len(), b.tiles.len());
        assert!(a.tiles.len() > 5);
        assert!(a.tiles.len() <= opts.max_tiles);
        for t in &a.tiles {
            assert!(t.rect.x >= 0.0 && t.rect.y >= 0.0);
            assert!(t.rect.x + t.rect.width <= 800.01);
            assert!(t.rect.y + t.rect.height <= 600.01);
        }
    }

    #[test]
    fn tile_cap_is_respected() {
        let (tree, _) = synthetic();
        let opts = TreemapOptions {
            width: 1200.0,
            height: 800.0,
            max_tiles: 4,
            ..Default::default()
        };
        let out = layout(&tree, 0, opts);
        assert!(out.tiles.len() <= 4);
        assert!(out.hidden_bytes > 0);
    }

    #[test]
    fn group_roots_collapse_when_enabled() {
        let dir = tempfile::tempdir().unwrap();
        let game = dir.path().join("SteamLibrary/steamapps/common/Game");
        fs::create_dir_all(&game).unwrap();
        fs::write(game.join("data.pak"), vec![0u8; 2000]).unwrap();
        let mut tree = Tree::new("D:", "D:\\");
        let lib = tree
            .push_dir(
                0,
                "SteamLibrary",
                &format!("{}\\SteamLibrary", dir.path().display()),
                None,
            )
            .unwrap();
        let apps = tree
            .push_dir(
                lib,
                "steamapps",
                &format!("{}\\SteamLibrary\\steamapps", dir.path().display()),
                None,
            )
            .unwrap();
        let common = tree
            .push_dir(
                apps,
                "common",
                &format!("{}\\SteamLibrary\\steamapps\\common", dir.path().display()),
                None,
            )
            .unwrap();
        let g = tree
            .push_dir(
                common,
                "Game",
                &format!(
                    "{}\\SteamLibrary\\steamapps\\common\\Game",
                    dir.path().display()
                ),
                None,
            )
            .unwrap();
        tree.push_file(g, "data.pak", 2000, None, Category::Other)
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
        assert_eq!(tree.groups().count(), 1);
        assert_eq!(tree.groups().next().unwrap().kind, GroupKind::Steam);

        let grouped = layout(
            &tree,
            0,
            TreemapOptions {
                grouping: true,
                width: 400.0,
                height: 300.0,
                ..Default::default()
            },
        );
        assert!(grouped.tiles.iter().any(|t| t.id == g && t.group));

        let expanded = layout(
            &tree,
            0,
            TreemapOptions {
                grouping: false,
                width: 400.0,
                height: 300.0,
                ..Default::default()
            },
        );
        assert!(!expanded.tiles.iter().any(|t| t.group));
        let file = tree.node(g).unwrap().children[0];
        assert!(expanded.tiles.iter().any(|t| t.id == file));
    }
}
