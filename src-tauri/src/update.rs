//! Release notification.
//!
//! Kerf ships as a portable executable, so this module never downloads or replaces a
//! file. It asks the GitHub releases endpoint one question - is there a newer stable
//! release? - and the dialog sends the user to the release page.
//!
//! The request is the only outbound call the app makes on its own, it runs at most once
//! per day, and the setting can turn it off.

use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::state::AppState;

/// Where the dialog sends the user. Never taken from the HTTP response, so a tampered
/// payload cannot make the app open an arbitrary URL.
pub const RELEASES_URL: &str = "https://github.com/adrigm06/Kerf/releases/latest";

const API_URL: &str = "https://api.github.com/repos/adrigm06/Kerf/releases/latest";
const CHECK_INTERVAL_HOURS: i64 = 24;
const REQUEST_TIMEOUT_SECS: u64 = 10;

/// What the dialog needs to render a release.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current: String,
    pub latest: String,
    pub notes: String,
    pub published_at: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GithubRelease {
    tag_name: String,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
}

/// Map a `releases/latest` payload to an update, or `None` when there is nothing to say.
///
/// Drafts and prereleases are ignored, and so are tags that are not newer than the
/// running build.
pub fn parse_release(json: &str, current: &str) -> Option<UpdateInfo> {
    let release: GithubRelease = serde_json::from_str(json).ok()?;
    if release.draft || release.prerelease {
        return None;
    }
    let latest = kerf_core::update::Version::parse(&release.tag_name)?;
    if !kerf_core::update::is_newer(current, &release.tag_name) {
        return None;
    }
    Some(UpdateInfo {
        current: current.to_string(),
        latest: latest.to_string(),
        notes: kerf_core::update::summarize_notes(release.body.as_deref().unwrap_or("")),
        published_at: release.published_at,
    })
}

/// True when the last check is missing, unreadable or older than the interval.
pub fn should_check(last: Option<&str>, now: DateTime<Utc>) -> bool {
    let Some(last) = last else {
        return true;
    };
    match DateTime::parse_from_rfc3339(last) {
        Ok(checked) => {
            now.signed_duration_since(checked.with_timezone(&Utc))
                >= Duration::hours(CHECK_INTERVAL_HOURS)
        }
        Err(_) => true,
    }
}

async fn fetch_release(current: &str) -> Result<Option<UpdateInfo>, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(REQUEST_TIMEOUT_SECS))
        .build()
        .map_err(|error| format!("Could not start the update check: {error}"))?;
    let response = client
        .get(API_URL)
        .header("User-Agent", format!("Kerf/{current}"))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|error| format!("Could not reach GitHub: {error}"))?;
    let status = response.status();
    if status == reqwest::StatusCode::NOT_FOUND {
        // No published release yet: nothing to announce.
        return Ok(None);
    }
    if !status.is_success() {
        return Err(format!("GitHub returned {status}"));
    }
    let body = response
        .text()
        .await
        .map_err(|error| format!("Could not read the GitHub response: {error}"))?;
    Ok(parse_release(&body, current))
}

fn remember_check(inner: &crate::state::Inner) {
    if let Ok(mut guard) = inner.settings.lock() {
        guard.last_update_check = Some(Utc::now().to_rfc3339());
    }
    let _ = inner.save_settings();
}

/// Check GitHub for a newer release.
///
/// `force` is the manual "check now" button: it ignores the daily interval, the dismissed
/// version and the setting. The startup call uses `false` and stays silent when anything
/// goes wrong.
#[tauri::command]
pub async fn check_update(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    force: bool,
) -> Result<Option<UpdateInfo>, String> {
    let inner = state.inner.clone();
    let settings = inner.settings();

    if !force {
        if !settings.check_updates {
            return Ok(None);
        }
        if !should_check(settings.last_update_check.as_deref(), Utc::now()) {
            return Ok(None);
        }
    }

    let current = app.package_info().version.to_string();
    let outcome = fetch_release(&current).await;
    remember_check(&inner);

    let info = outcome?;
    if !force {
        if let (Some(info), Some(dismissed)) =
            (info.as_ref(), settings.dismissed_version.as_deref())
        {
            if info.latest == dismissed {
                return Ok(None);
            }
        }
    }
    Ok(info)
}

/// Open the release page with the default browser.
#[tauri::command]
pub fn open_release_page() -> Result<(), String> {
    open_url(RELEASES_URL)
}

fn open_url(url: &str) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Only HTTPS links can be opened".to_string());
    }
    let mut command = std::process::Command::new("rundll32.exe");
    command.args(["url.dll,FileProtocolHandler", url]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    command
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Could not open the browser: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    const NEWER: &str = r###"{
        "tag_name": "v2.3.0",
        "body": "## New\n\n- Scan changes",
        "published_at": "2026-12-01T10:00:00Z",
        "draft": false,
        "prerelease": false
    }"###;

    #[test]
    fn reports_a_newer_stable_release() {
        let info = parse_release(NEWER, "2.2.0").expect("update");
        assert_eq!(info.latest, "2.3.0");
        assert_eq!(info.current, "2.2.0");
        assert_eq!(info.notes, "New\n\n- Scan changes");
        assert_eq!(info.published_at.as_deref(), Some("2026-12-01T10:00:00Z"));
    }

    #[test]
    fn ignores_the_running_version_and_older_tags() {
        assert_eq!(parse_release(NEWER, "2.3.0"), None);
        assert_eq!(parse_release(NEWER, "2.4.0"), None);
    }

    #[test]
    fn ignores_drafts_prereleases_and_junk() {
        let draft = NEWER.replace("\"draft\": false", "\"draft\": true");
        assert_eq!(parse_release(&draft, "2.2.0"), None);
        let pre = NEWER.replace("\"prerelease\": false", "\"prerelease\": true");
        assert_eq!(parse_release(&pre, "2.2.0"), None);
        assert_eq!(parse_release("not json", "2.2.0"), None);
        assert_eq!(parse_release(r#"{"tag_name": "nightly"}"#, "2.2.0"), None);
    }

    #[test]
    fn missing_fields_do_not_break_the_dialog() {
        let info = parse_release(r#"{"tag_name": "v9.0.0"}"#, "2.2.0").expect("update");
        assert_eq!(info.notes, "");
        assert_eq!(info.published_at, None);
    }

    #[test]
    fn checks_at_most_once_per_day() {
        let now = Utc.with_ymd_and_hms(2026, 12, 1, 12, 0, 0).unwrap();
        assert!(should_check(None, now));
        assert!(should_check(Some("garbage"), now));
        let fresh = (now - Duration::hours(23)).to_rfc3339();
        assert!(!should_check(Some(&fresh), now));
        let stale = (now - Duration::hours(25)).to_rfc3339();
        assert!(should_check(Some(&stale), now));
    }
}
