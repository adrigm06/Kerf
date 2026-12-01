//! Release version comparison for the update notification.
//!
//! The app is a portable executable, so nothing here downloads or replaces files. It
//! only answers one question: is the release published on GitHub newer than the build
//! that is running?
//!
//! Only stable `MAJOR.MINOR.PATCH` tags count. A `nightly`, `2.3.0-rc1` or unparsable
//! tag never triggers a notification, because announcing a pre-release as an update is
//! worse than staying quiet.

use std::fmt;

/// Characters kept from a release body before truncating it for the dialog.
pub const MAX_NOTES_CHARS: usize = 1400;

/// A stable `MAJOR.MINOR.PATCH` version.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct Version {
    pub major: u64,
    pub minor: u64,
    pub patch: u64,
}

impl Version {
    /// Parse `2.3.0` or `v2.3.0`. Pre-release and build suffixes are rejected.
    pub fn parse(text: &str) -> Option<Self> {
        let trimmed = text.trim();
        let body = trimmed
            .strip_prefix('v')
            .or_else(|| trimmed.strip_prefix('V'))
            .unwrap_or(trimmed);
        if body.is_empty() || body.contains('-') || body.contains('+') {
            return None;
        }
        let mut parts = body.split('.');
        let major = parts.next()?.parse().ok()?;
        let minor = parts.next()?.parse().ok()?;
        let patch = parts.next()?.parse().ok()?;
        if parts.next().is_some() {
            return None;
        }
        Some(Self {
            major,
            minor,
            patch,
        })
    }
}

impl fmt::Display for Version {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}.{}.{}", self.major, self.minor, self.patch)
    }
}

/// True when `latest` is a stable release newer than the running `current` version.
pub fn is_newer(current: &str, latest: &str) -> bool {
    match (Version::parse(current), Version::parse(latest)) {
        (Some(current), Some(latest)) => latest > current,
        _ => false,
    }
}

/// Release notes trimmed to something a dialog can show.
///
/// GitHub bodies are Markdown with headings, links and HTML comments. The dialog renders
/// them as plain text, so the summary collapses blank-line runs and drops the comment
/// blocks that would otherwise leak into the copy.
pub fn summarize_notes(notes: &str) -> String {
    let mut lines: Vec<&str> = Vec::new();
    let mut in_comment = false;
    for raw in notes.lines() {
        let mut line = raw.trim_end();
        if in_comment || line.trim_start().starts_with("<!--") {
            in_comment = !line.contains("-->");
            continue;
        }
        if line.trim().is_empty() {
            if lines.last().is_none_or(|last| last.is_empty()) {
                continue;
            }
            lines.push("");
            continue;
        }
        while line.starts_with('#') || line.starts_with('>') {
            line = line[1..].trim_start();
        }
        lines.push(line);
    }
    while lines.last().is_some_and(|last| last.is_empty()) {
        lines.pop();
    }
    // Release notes usually start with "Kerf v2.3.0", which the dialog title already says.
    if lines
        .first()
        .is_some_and(|first| first.trim().starts_with("Kerf v"))
    {
        lines.remove(0);
        while lines.first().is_some_and(|first| first.is_empty()) {
            lines.remove(0);
        }
    }
    let text = lines.join("\n");
    truncate(&text, MAX_NOTES_CHARS)
}

fn truncate(text: &str, limit: usize) -> String {
    if text.chars().count() <= limit {
        return text.to_string();
    }
    let cut: String = text.chars().take(limit).collect();
    // Prefer ending on a whole line so the ellipsis does not split a word mid-sentence.
    let trimmed = match cut.rfind('\n') {
        Some(index) if index > limit / 2 => &cut[..index],
        _ => cut.trim_end(),
    };
    format!("{trimmed}…")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_prefixed_and_plain_versions() {
        assert_eq!(
            Version::parse("v2.3.0"),
            Some(Version {
                major: 2,
                minor: 3,
                patch: 0
            })
        );
        assert_eq!(Version::parse("2.2.0").unwrap().to_string(), "2.2.0");
        assert_eq!(Version::parse("V10.0.12").unwrap().major, 10);
    }

    #[test]
    fn rejects_suffixes_and_malformed_tags() {
        assert_eq!(Version::parse("2.3.0-beta.1"), None);
        assert_eq!(Version::parse("2.3.0+build"), None);
        assert_eq!(Version::parse("nightly"), None);
        assert_eq!(Version::parse("2.3"), None);
        assert_eq!(Version::parse("2.3.0.1"), None);
        assert_eq!(Version::parse(""), None);
    }

    #[test]
    fn compares_numerically_not_lexically() {
        assert!(is_newer("2.2.0", "v2.10.0"));
        assert!(is_newer("2.2.0", "2.2.1"));
        assert!(!is_newer("2.2.0", "2.2.0"));
        assert!(!is_newer("2.2.0", "2.1.9"));
        assert!(!is_newer("2.2.0", "2.2.0-rc1"));
        assert!(!is_newer("2.2.0", "nightly"));
    }

    #[test]
    fn an_unreadable_current_version_never_announces_an_update() {
        assert!(!is_newer("dev", "2.3.0"));
    }

    #[test]
    fn drops_comments_and_heading_marks() {
        let notes = "## New\n\n<!-- internal note -->\n- Scan changes\n\n\n- Duplicates";
        assert_eq!(
            summarize_notes(notes),
            "New\n\n- Scan changes\n\n- Duplicates"
        );
    }

    #[test]
    fn drops_the_release_title_the_dialog_already_shows() {
        let notes = "# Kerf v2.3.0\n\n## New\n\n- Scan changes";
        assert_eq!(summarize_notes(notes), "New\n\n- Scan changes");
    }

    #[test]
    fn truncates_long_notes_on_a_line_boundary() {
        let notes = "line\n".repeat(800);
        let summary = summarize_notes(&notes);
        assert!(summary.chars().count() <= MAX_NOTES_CHARS + 1);
        assert!(summary.ends_with('…'));
    }

    #[test]
    fn keeps_short_notes_untouched() {
        assert_eq!(summarize_notes("Fixed the icon."), "Fixed the icon.");
        assert_eq!(summarize_notes(""), "");
    }
}
