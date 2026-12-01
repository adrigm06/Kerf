//! Kerf core: scanning, categorization, smart groups and treemap layout.
//!
//! The crate has no UI dependencies and is shared by the Tauri app and the CLI.

pub mod actions;
#[cfg(windows)]
pub mod apps;
pub mod category;
pub mod changes;
pub mod cleanup;
pub mod dedup;
pub mod disk_health;
#[cfg(windows)]
pub mod disk_health_win;
pub mod export;
pub mod format;
pub mod groups;
pub mod model;
pub mod paths;
pub mod risk;
pub mod rules;
pub mod scan;
#[cfg(windows)]
pub mod scan_win;
pub mod snapshot;
pub mod treemap;
pub mod update;
pub mod vdf;

pub use category::{Category, PathContext};
pub use groups::{Group, GroupKind, GroupOptions};
pub use model::{CategoryStat, Node, NodeId, NodeKind, Removal, SizeMeasure, Tree, TreeError};
pub use risk::{assess, RiskAssessment, RiskInput, RiskLevel};
pub use scan::{scan, ProgressSnapshot, ScanError, ScanOptions, ScanProgress};
pub use treemap::{layout, TileRect, TreemapLayout, TreemapOptions};

/// Test-only temporary directory outside the system temp folder.
///
/// On Windows %TEMP% usually lives under AppData, which changes the
/// path-based category of every file in a test fixture. Keeping test data under
/// a neutral workspace folder makes the fixtures stable on every machine.
#[cfg(test)]
pub(crate) mod test_support {
    use std::path::PathBuf;

    pub fn tempdir() -> tempfile::TempDir {
        let base = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join(".test-tmp");
        std::fs::create_dir_all(&base).expect("test temporary directory");
        tempfile::Builder::new()
            .prefix("kerf-")
            .tempdir_in(&base)
            .expect("temporary directory next to the workspace")
    }
}
