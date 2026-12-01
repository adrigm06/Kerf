//! Explorer integration and the `--scan <path>` entry point.
//!
//! The context menu lives in `HKCU`, so it never needs administrator rights and
//! disappears when the user turns it off. The registry is the source of truth;
//! nothing is stored in the settings file.

use std::path::{Path, PathBuf};

use serde::Serialize;

const LABEL: &str = "Analizar con Kerf";

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ContextMenuStatus {
    /// "enabled", "disabled" or "stale".
    pub state: String,
    pub exe: Option<String>,
}

impl ContextMenuStatus {
    fn disabled() -> Self {
        Self {
            state: "disabled".to_string(),
            exe: None,
        }
    }
}

/// Command line written to the registry. `%1` is the selected folder.
pub fn command_line(exe: &Path, target: &str) -> String {
    format!("\"{}\" --scan \"{target}\"", exe.display())
}

/// Path after `--scan` in the given arguments, if any.
pub fn parse_scan_args<I>(args: I) -> Option<String>
where
    I: IntoIterator<Item = String>,
{
    let mut iter = args.into_iter();
    while let Some(arg) = iter.next() {
        if arg == "--scan" {
            return iter
                .next()
                .map(|value| value.trim_matches('"').trim().to_string())
                .filter(|value| !value.is_empty());
        }
        if let Some(rest) = arg.strip_prefix("--scan=") {
            let value = rest.trim_matches('"').trim();
            if !value.is_empty() {
                return Some(value.to_string());
            }
        }
    }
    None
}

/// Executable quoted at the start of a registry command.
pub fn exe_from_command(command: &str) -> Option<PathBuf> {
    let trimmed = command.trim_start();
    if let Some(rest) = trimmed.strip_prefix('"') {
        let end = rest.find('"')?;
        if end == 0 {
            return None;
        }
        return Some(PathBuf::from(&rest[..end]));
    }
    trimmed
        .split_whitespace()
        .next()
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
}

/// Current executable, or `None` if the platform cannot report it.
pub fn current_exe() -> Option<PathBuf> {
    std::env::current_exe().ok()
}

#[cfg(windows)]
mod platform {
    use super::*;
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    const DIRECTORY_KEY: &str = r"Software\Classes\Directory\shell\Kerf";
    const DRIVE_KEY: &str = r"Software\Classes\Drive\shell\Kerf";

    fn read_command(key: &str) -> Option<String> {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let command = hkcu.open_subkey(format!("{key}\\command")).ok()?;
        command.get_value("").ok()
    }

    fn write_key(key: &str, exe: &Path) -> std::io::Result<()> {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (shell, _) = hkcu.create_subkey(key)?;
        shell.set_value("", &LABEL)?;
        shell.set_value("Icon", &format!("\"{}\",0", exe.display()))?;
        let (command, _) = hkcu.create_subkey(format!("{key}\\command"))?;
        command.set_value("", &command_line(exe, "%1"))?;
        Ok(())
    }

    pub fn status() -> ContextMenuStatus {
        let Some(exe) = current_exe() else {
            return ContextMenuStatus::disabled();
        };
        let Some(directory) = read_command(DIRECTORY_KEY) else {
            return ContextMenuStatus::disabled();
        };
        let Some(drive) = read_command(DRIVE_KEY) else {
            return ContextMenuStatus {
                state: "stale".to_string(),
                exe: exe_from_command(&directory).map(|path| path.to_string_lossy().into_owned()),
            };
        };
        let registered = exe_from_command(&directory);
        let same = registered
            .as_ref()
            .map(|path| paths_equal(path, &exe))
            .unwrap_or(false);
        let drive_same = exe_from_command(&drive)
            .map(|path| paths_equal(&path, &exe))
            .unwrap_or(false);
        let state = if same && drive_same && exe.exists() {
            "enabled"
        } else {
            "stale"
        };
        ContextMenuStatus {
            state: state.to_string(),
            exe: registered.map(|path| path.to_string_lossy().into_owned()),
        }
    }

    pub fn install() -> Result<(), String> {
        let exe =
            current_exe().ok_or_else(|| "Could not resolve the executable path".to_string())?;
        write_key(DIRECTORY_KEY, &exe).map_err(|error| error.to_string())?;
        write_key(DRIVE_KEY, &exe).map_err(|error| error.to_string())?;
        Ok(())
    }

    pub fn remove() -> Result<(), String> {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        for key in [DIRECTORY_KEY, DRIVE_KEY] {
            match hkcu.delete_subkey_all(key) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => return Err(error.to_string()),
            }
        }
        Ok(())
    }

    fn paths_equal(a: &Path, b: &Path) -> bool {
        a.to_string_lossy()
            .eq_ignore_ascii_case(&b.to_string_lossy())
    }
}

#[cfg(not(windows))]
mod platform {
    use super::*;

    pub fn status() -> ContextMenuStatus {
        ContextMenuStatus::disabled()
    }

    pub fn install() -> Result<(), String> {
        Err("The Explorer integration is only available on Windows".to_string())
    }

    pub fn remove() -> Result<(), String> {
        Ok(())
    }
}

pub use platform::{install, remove, status};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn command_line_quotes_both_paths() {
        let exe = Path::new(r"C:\Program Files\Kerf\Kerf.exe");
        assert_eq!(
            command_line(exe, "%1"),
            "\"C:\\Program Files\\Kerf\\Kerf.exe\" --scan \"%1\""
        );
    }

    #[test]
    fn parses_the_scan_argument() {
        let args = vec![
            "Kerf.exe".to_string(),
            "--scan".to_string(),
            "C:\\Users\\Adri\\Videos".to_string(),
        ];
        assert_eq!(
            parse_scan_args(args).as_deref(),
            Some("C:\\Users\\Adri\\Videos")
        );

        let args = vec!["Kerf.exe".to_string(), "--scan=D:\\Games".to_string()];
        assert_eq!(parse_scan_args(args).as_deref(), Some("D:\\Games"));

        let args = vec!["Kerf.exe".to_string()];
        assert_eq!(parse_scan_args(args), None);
    }

    #[test]
    fn extracts_the_executable_from_a_registry_command() {
        let command = "\"C:\\Program Files\\Kerf\\Kerf.exe\" --scan \"%1\"";
        assert_eq!(
            exe_from_command(command).unwrap(),
            PathBuf::from(r"C:\Program Files\Kerf\Kerf.exe")
        );
        assert_eq!(exe_from_command(""), None);
    }

    #[test]
    fn ignores_an_empty_scan_argument() {
        let args = vec!["Kerf.exe".to_string(), "--scan".to_string()];
        assert_eq!(parse_scan_args(args), None);
    }
}
