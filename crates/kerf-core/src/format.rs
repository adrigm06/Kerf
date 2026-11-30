//! Human-readable formatting shared by the CLI and the app.

use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub fn bytes(n: u64) -> String {
    const UNITS: [&str; 5] = ["B", "KB", "MB", "GB", "TB"];
    if n < 1024 {
        return format!("{n} B");
    }
    let mut value = n as f64;
    let mut unit = 0;
    while value >= 1024.0 && unit < UNITS.len() - 1 {
        value /= 1024.0;
        unit += 1;
    }
    if value >= 100.0 {
        format!("{value:.0} {}", UNITS[unit])
    } else if value >= 10.0 {
        format!("{value:.1} {}", UNITS[unit])
    } else {
        format!("{value:.2} {}", UNITS[unit])
    }
}

pub fn bytes_short(n: u64) -> String {
    bytes(n)
}

pub fn count(n: u64) -> String {
    let s = n.to_string();
    let mut out = String::with_capacity(s.len() + s.len() / 3);
    for (i, ch) in s.chars().enumerate() {
        if i > 0 && (s.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(ch);
    }
    out
}

pub fn duration_ms(ms: u64) -> String {
    if ms < 1000 {
        format!("{ms} ms")
    } else if ms < 60_000 {
        format!("{:.1} s", ms as f64 / 1000.0)
    } else {
        let total = ms / 1000;
        format!("{}m {:02}s", total / 60, total % 60)
    }
}

pub fn relative_time(t: SystemTime, now: SystemTime) -> String {
    let secs = now
        .duration_since(t)
        .map(|d| d.as_secs())
        .unwrap_or_else(|_| t.duration_since(now).map(|d| d.as_secs()).unwrap_or(0));
    let future = t > now;
    if secs < 60 {
        return if future {
            "in a moment".into()
        } else {
            "just now".into()
        };
    }
    let (value, unit) = if secs < 3600 {
        (secs / 60, "min")
    } else if secs < 86_400 {
        (secs / 3600, "h")
    } else if secs < 7 * 86_400 {
        (secs / 86_400, "d")
    } else if secs < 30 * 86_400 {
        (secs / (7 * 86_400), "w")
    } else if secs < 365 * 86_400 {
        (secs / (30 * 86_400), "mo")
    } else {
        (secs / (365 * 86_400), "y")
    };
    if future {
        format!("in {value}{unit}")
    } else {
        format!("{value}{unit} ago")
    }
}

pub fn absolute_time(t: SystemTime) -> String {
    let dt: chrono::DateTime<chrono::Local> = t.into();
    dt.format("%Y-%m-%d %H:%M").to_string()
}

pub fn unix_ms(t: SystemTime) -> Option<i64> {
    t.duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|d| i64::try_from(d.as_millis()).ok())
}

pub fn duration_from_ms(ms: u64) -> Duration {
    Duration::from_millis(ms)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn formats_bytes() {
        assert_eq!(bytes(0), "0 B");
        assert_eq!(bytes(999), "999 B");
        assert_eq!(bytes(1024), "1.00 KB");
        assert_eq!(bytes(1024 * 1024), "1.00 MB");
        assert_eq!(bytes(233 * 1024 * 1024 * 1024), "233 GB");
    }

    #[test]
    fn formats_counts() {
        assert_eq!(count(0), "0");
        assert_eq!(count(831_723), "831,723");
    }

    #[test]
    fn formats_relative_time() {
        let now = SystemTime::now();
        assert_eq!(
            relative_time(now - Duration::from_secs(30), now),
            "just now"
        );
        assert_eq!(
            relative_time(now - Duration::from_secs(3 * 3600), now),
            "3h ago"
        );
    }
}
