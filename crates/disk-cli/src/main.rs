use std::io::{IsTerminal, Write};
use std::path::PathBuf;
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use anyhow::{anyhow, Context, Result};
use clap::{Parser, Subcommand};
use disk_core::category::Category;
use disk_core::export;
use disk_core::format;
use disk_core::groups::GroupOptions;
use disk_core::model::{NodeId, SizeMeasure, Tree};
use disk_core::rules::Rules;
use disk_core::scan::{scan, ScanOptions, ScanProgress};
use disk_core::treemap::TreemapOptions;
use serde_json::json;

#[derive(Parser)]
#[command(
    name = "disk-cli",
    version,
    about = "Headless Disk Manager scanner, report and SVG exporter"
)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Scan a folder or drive and print a report.
    Scan(ScanArgs),
}

#[derive(Parser)]
struct ScanArgs {
    /// Folder or drive to scan.
    path: PathBuf,
    /// Worker threads (default: half the logical CPUs).
    #[arg(long)]
    threads: Option<usize>,
    /// Lower thread priority and throttle lightly.
    #[arg(long)]
    gentle: bool,
    /// Measure allocated bytes (cluster-rounded/compressed) instead of logical bytes.
    #[arg(long)]
    allocated: bool,
    /// Do not deduplicate hard-linked files.
    #[arg(long)]
    no_dedupe: bool,
    /// Print a machine-readable JSON report.
    #[arg(long)]
    json: bool,
    /// Write a compressed snapshot that the app can reopen instantly.
    #[arg(long)]
    snapshot: bool,
    /// Write a treemap SVG to this path.
    #[arg(long)]
    svg: Option<PathBuf>,
    /// Number of largest files to print.
    #[arg(long, default_value_t = 20)]
    top: usize,
    /// Disable smart group detection.
    #[arg(long)]
    no_group: bool,
    /// Directory containing categories.toml, groups.toml, protected.toml and cleanup.toml.
    #[arg(long)]
    rules: Option<PathBuf>,
    /// SVG width in pixels.
    #[arg(long, default_value_t = 1400.0)]
    width: f32,
    /// SVG height in pixels.
    #[arg(long, default_value_t = 900.0)]
    height: f32,
}

fn main() {
    if let Err(err) = run() {
        eprintln!("error: {err:#}");
        std::process::exit(1);
    }
}

fn run() -> Result<()> {
    let cli = Cli::parse();
    match cli.command {
        Command::Scan(args) => scan_command(args),
    }
}

fn scan_command(args: ScanArgs) -> Result<()> {
    let rules_load = match &args.rules {
        Some(dir) => Rules::load_from(dir),
        None => Rules::load(),
    };
    for error in &rules_load.errors {
        eprintln!("rules: {error}");
    }
    let (compiled, compile_errors) = rules_load.rules.compile();
    for error in &compile_errors {
        eprintln!("rules: {error}");
    }
    let compiled = Arc::new(compiled);
    let opts = ScanOptions {
        threads: args.threads.unwrap_or(0),
        gentle: args.gentle,
        rules: compiled.clone(),
        measure: if args.allocated {
            SizeMeasure::Allocated
        } else {
            SizeMeasure::Logical
        },
        dedupe_hardlinks: !args.no_dedupe,
        compressed_threshold: 1024 * 1024,
    };
    let progress = Arc::new(ScanProgress::new());
    let progress_worker = Arc::clone(&progress);
    let root = args.path.clone();

    let handle = thread::spawn(move || scan(&root, &opts, progress_worker));

    let show_progress = std::io::stderr().is_terminal() && !args.json;
    let mut spin = 0usize;
    while !handle.is_finished() {
        if show_progress {
            let snap = progress.snapshot();
            let frames = ['|', '/', '-', '\\'];
            let path = middle_truncate(&snap.current_path, 78);
            eprint!(
                "\r{} {} files · {} · {} dirs · {}",
                frames[spin % 4],
                format::count(snap.files),
                format::bytes(snap.bytes),
                format::count(snap.dirs),
                path
            );
            let _ = std::io::stderr().flush();
            spin += 1;
        }
        thread::sleep(Duration::from_millis(150));
    }
    if show_progress {
        eprint!("\r{}\r", " ".repeat(140));
        let _ = std::io::stderr().flush();
    }

    let result = handle
        .join()
        .map_err(|_| anyhow!("scanner thread panicked"))?
        .context("scan failed")?;
    let mut tree = result;
    if !args.no_group {
        tree.detect_groups_with_rules(&[], GroupOptions::default(), &compiled);
    }

    if args.snapshot {
        match disk_core::snapshot::save(&tree) {
            Ok(path) => eprintln!("snapshot written to {}", path.display()),
            Err(error) => eprintln!("snapshot failed: {error}"),
        }
    }

    if let Some(svg_path) = &args.svg {
        let svg = export::treemap_svg(
            &tree,
            tree.root(),
            TreemapOptions {
                width: args.width,
                height: args.height,
                grouping: !args.no_group,
                ..Default::default()
            },
        );
        export::write_svg(svg_path, &svg).context("writing SVG")?;
        eprintln!("SVG written to {}", svg_path.display());
    }

    if args.json {
        print_json(&tree, args.top)?;
    } else {
        print_human(&tree, args.top);
    }
    Ok(())
}

fn print_human(tree: &Tree, top: usize) {
    println!("Disk Manager scan");
    println!("  root      {}", tree.root_path());
    println!(
        "  total     {} · {} files · {} folders",
        format::bytes(tree.total_bytes()),
        format::count(tree.total_files()),
        format::count(tree.total_dirs())
    );
    println!("  mode      {}", tree.measure.label());
    println!(
        "  time      {} · {} errors · {} skipped",
        format::duration_ms(tree.elapsed_ms),
        tree.errors,
        tree.skipped
    );
    let speed = if tree.elapsed_ms > 0 {
        tree.total_files() as f64 * 1000.0 / tree.elapsed_ms as f64
    } else {
        0.0
    };
    println!("  speed     {:.0} files/s", speed);

    let stats = tree.category_stats();
    let total = tree.total_bytes().max(1);
    println!("\nCategories");
    for stat in stats.iter().filter(|s| s.bytes > 0) {
        println!(
            "  {:<14} {:>10}  {:>5.1}%  {} files",
            stat.category.label(),
            format::bytes(stat.bytes),
            stat.bytes as f64 * 100.0 / total as f64,
            format::count(stat.files)
        );
    }

    let groups: Vec<_> = tree.groups().collect();
    if !groups.is_empty() {
        println!("\nSmart groups");
        for group in groups.iter().take(20) {
            println!(
                "  {:<14} {:>10}  {}  ({})",
                group.kind.label(),
                format::bytes(group.size),
                group.name,
                group.path
            );
        }
    }

    println!("\nLargest files");
    for id in tree.top_files(top, None, None) {
        let node = tree.node(id).unwrap();
        println!(
            "  {:>10}  {}  [{}]",
            format::bytes(node.size),
            tree.path_string(id),
            node.category.label()
        );
    }
}

fn print_json(tree: &Tree, top: usize) -> Result<()> {
    let stats = tree.category_stats();
    let groups: Vec<_> = tree.groups().collect();
    let largest: Vec<_> = tree
        .top_files(top, None, None)
        .into_iter()
        .map(|id| file_json(tree, id))
        .collect();

    let report = json!({
        "summary": {
            "root": tree.root_path(),
            "rootName": tree.root_name(),
            "totalBytes": tree.total_bytes(),
            "files": tree.total_files(),
            "dirs": tree.total_dirs(),
            "errors": tree.errors,
            "skipped": tree.skipped,
            "elapsedMs": tree.elapsed_ms,
            "scannedAt": format::unix_ms(tree.scanned_at),
            "measure": tree.measure.as_str(),
        },
        "categories": stats.iter().map(|s| json!({
            "category": s.category,
            "label": s.category.label(),
            "color": s.category.color(),
            "bytes": s.bytes,
            "files": s.files,
        })).collect::<Vec<_>>(),
        "groups": groups.iter().map(|g| json!({
            "id": g.root,
            "name": g.name,
            "kind": g.kind,
            "path": g.path,
            "size": g.size,
            "files": g.files,
            "category": g.category,
        })).collect::<Vec<_>>(),
        "largest": largest,
    });
    println!("{}", serde_json::to_string_pretty(&report)?);
    Ok(())
}

fn file_json(tree: &Tree, id: NodeId) -> serde_json::Value {
    let node = tree.node(id).unwrap();
    json!({
        "id": id,
        "name": node.name,
        "path": tree.path_string(id),
        "size": node.size,
        "category": node.category,
        "modified": node.modified.and_then(format::unix_ms),
        "kind": "file",
    })
}

fn middle_truncate(s: &str, max: usize) -> String {
    let count = s.chars().count();
    if count <= max {
        return s.to_string();
    }
    let keep = max.saturating_sub(3);
    let left = keep / 2;
    let right = keep - left;
    let start: String = s.chars().take(left).collect();
    let end: String = s.chars().skip(count - right).collect();
    format!("{start}...{end}")
}

#[allow(dead_code)]
fn category_label(c: Category) -> &'static str {
    c.label()
}
