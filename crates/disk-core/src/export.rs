//! Self-contained SVG export of the treemap (documentation, sharing, verification).
//!
//! The builder intentionally uses `write!` with raw strings that end in a newline;
//! clippy's `write_with_newline` suggestion would make the markup harder to read.
#![allow(clippy::write_with_newline)]

use std::fmt::Write as _;
use std::fs;
use std::io;
use std::path::Path;

use crate::category::Category;
use crate::format;
use crate::model::Tree;
use crate::treemap::{self, TreemapOptions};

pub fn treemap_svg(tree: &Tree, root: u32, opts: TreemapOptions) -> String {
    let layout = treemap::layout(tree, root, opts);
    let stats = tree.category_stats();
    let present: Vec<_> = stats.iter().filter(|s| s.bytes > 0).collect();
    let width = opts.width.max(200.0);
    let per_row = (((width - 36.0) / 140.0).floor() as usize).max(1);
    let rows = present.len().div_ceil(per_row).max(1);
    let legend_h = 42.0f32 + rows as f32 * 18.0;
    let height = opts.height.max(150.0) + legend_h;

    let mut s = String::with_capacity(layout.tiles.len() * 180 + 2048);
    let _ = write!(
        s,
        r##"<svg xmlns="http://www.w3.org/2000/svg" width="{width:.0}" height="{height:.0}" viewBox="0 0 {width:.0} {height:.0}">
<rect width="100%" height="100%" fill="#0A0B0D"/>
<g font-family="Inter, Segoe UI, sans-serif">
"##
    );

    for tile in &layout.tiles {
        let node = match tree.node(tile.id) {
            Some(n) => n,
            None => continue,
        };
        let color = node.category.color();
        let rx = if tile.rect.area() > 2000.0 { 2.0 } else { 0.0 };
        let opacity = if tile.depth % 2 == 0 { 0.96 } else { 0.88 };
        let _ = write!(
            s,
            r##"<rect x="{:.2}" y="{:.2}" width="{:.2}" height="{:.2}" rx="{rx:.1}" fill="{color}" fill-opacity="{opacity:.2}" stroke="#000000" stroke-opacity="0.35" stroke-width="0.7"><title>{}</title></rect>
"##,
            tile.rect.x,
            tile.rect.y,
            tile.rect.width.max(0.0),
            tile.rect.height.max(0.0),
            escape(&format!(
                "{} - {} ({})",
                node.name,
                format::bytes(node.size),
                node.category.label()
            ))
        );
    }

    for label in &layout.labels {
        let Some(node) = tree.node(label.id) else {
            continue;
        };
        if label.rect.width < 54.0 || label.rect.height < 18.0 {
            continue;
        }
        let max_chars = (label.rect.width / 6.2).floor().max(4.0) as usize;
        let text = truncate(&node.name, max_chars);
        let _ = write!(
            s,
            r##"<g><rect x="{:.1}" y="{:.1}" width="{:.1}" height="15" rx="3" fill="#000000" fill-opacity="0.45"/><text x="{:.1}" y="{:.1}" fill="#FFFFFF" fill-opacity="0.86" font-size="9.5" font-weight="500">{}</text></g>
"##,
            label.rect.x + 3.0,
            label.rect.y + 3.0,
            (text.len() as f32 * 5.6 + 10.0).min(label.rect.width - 4.0),
            label.rect.x + 7.0,
            label.rect.y + 14.0,
            escape(&text)
        );
    }

    // Legend
    let total = tree.total_bytes().max(1);
    let y0 = opts.height.max(150.0) + 26.0;
    let _ = write!(
        s,
        r##"<text x="18" y="{:.1}" fill="#8B929C" font-size="10" letter-spacing="0.8">DISK MANAGER - {}</text>
"##,
        y0 - 12.0,
        escape(&format!(
            "{} - {} files - {}",
            format::bytes(tree.total_bytes()),
            format::count(tree.total_files()),
            tree.root_name()
        ))
    );
    for (i, stat) in present.iter().enumerate() {
        let col = i % per_row;
        let row = i / per_row;
        let x = 18.0 + col as f32 * 140.0;
        let y = y0 + row as f32 * 18.0;
        let _ = write!(
            s,
            r##"<circle cx="{:.1}" cy="{:.1}" r="3.5" fill="{}"/><text x="{:.1}" y="{:.1}" fill="#C9CED6" font-size="10">{} {}</text>
"##,
            x,
            y,
            stat.category.color(),
            x + 8.0,
            y + 3.5,
            escape(stat.category.label()),
            escape(&format!("{:.1}%", stat.bytes as f64 * 100.0 / total as f64))
        );
    }

    s.push_str("</g>\n</svg>\n");
    s
}

pub fn write_svg(path: &Path, svg: &str) -> io::Result<()> {
    fs::write(path, svg)
}

fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn truncate(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        return s.to_string();
    }
    let mut out: String = s.chars().take(max_chars.saturating_sub(1)).collect();
    out.push_str("...");
    out
}

#[allow(dead_code)]
fn category_color(c: Category) -> &'static str {
    c.color()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::category::Category;
    use crate::model::Tree;

    #[test]
    fn svg_is_well_formed_enough() {
        let mut tree = Tree::new("root", "C:\\root");
        let a = tree.push_dir(0, "a & b", "C:\\root\\a & b", None).unwrap();
        tree.push_file(a, "file <1>.bin", 100, None, Category::Other)
            .unwrap();
        tree.finalize();
        let svg = treemap_svg(
            &tree,
            0,
            TreemapOptions {
                width: 400.0,
                height: 300.0,
                ..Default::default()
            },
        );
        assert!(svg.starts_with("<svg"));
        assert!(svg.contains("</svg>"));
        assert!(svg.contains("a &amp; b"));
        assert!(!svg.contains("a & b\""));
        assert!(svg.contains("#6B7280"));
    }
}
