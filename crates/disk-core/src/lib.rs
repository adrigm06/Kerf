//! Disk Manager core: scanning, categorization, smart groups and treemap layout.
//!
//! The crate has no UI dependencies and is shared by the Tauri app and the CLI.

pub mod category;
pub mod export;
pub mod format;
pub mod groups;
pub mod model;
pub mod risk;
pub mod scan;
#[cfg(windows)]
pub mod scan_win;
pub mod snapshot;
pub mod treemap;
pub mod vdf;

pub use category::{Category, PathContext};
pub use groups::{Group, GroupKind, GroupOptions};
pub use model::{CategoryStat, Node, NodeId, NodeKind, Removal, Tree, TreeError};
pub use risk::{assess, RiskAssessment, RiskInput, RiskLevel};
pub use scan::{scan, ProgressSnapshot, ScanError, ScanOptions, ScanProgress};
pub use treemap::{layout, TileRect, TreemapLayout, TreemapOptions};
