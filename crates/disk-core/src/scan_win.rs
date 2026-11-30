//! Fast Win32 directory enumeration.
//!
//! `std::fs::read_dir` followed by a metadata call per entry costs one syscall
//! per file. `FindFirstFileExW` with `FIND_FIRST_EX_LARGE_FETCH` returns the
//! name, attributes, size and last-write time in the enumeration itself. That is
//! the single biggest scan-speed win on Windows.
//!
//! All calls are read-only. Reparse points are reported but never followed.

#![cfg(windows)]
#![allow(unsafe_code)]

use std::ffi::c_void;
use std::path::Path;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use windows_sys::Win32::Foundation::{GetLastError, INVALID_HANDLE_VALUE};
use windows_sys::Win32::Storage::FileSystem::{
    FindClose, FindExInfoBasic, FindExSearchNameMatch, FindFirstFileExW, FindNextFileW,
    FIND_FIRST_EX_LARGE_FETCH, WIN32_FIND_DATAW,
};

const FILE_ATTRIBUTE_DIRECTORY: u32 = 0x10;
const FILE_ATTRIBUTE_OFFLINE: u32 = 0x1000;
const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
const FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS: u32 = 0x0040_0000;

/// One raw directory entry.
#[derive(Debug, Clone)]
pub struct RawEntry {
    pub name: String,
    pub is_dir: bool,
    pub is_reparse: bool,
    /// Local bytes. Cloud placeholders are reported as 0.
    pub size: u64,
    pub modified: Option<SystemTime>,
}

/// Error opening or reading a directory.
#[derive(Debug, Clone, Copy)]
pub struct ListError(pub u32);

/// Convert a path to a NUL-terminated wide string, using the extended-length
/// prefix for long or UNC paths.
fn wide_path(path: &Path) -> Vec<u16> {
    let text = path.as_os_str().to_string_lossy();
    let extended = if text.starts_with(r"\\?\") {
        text.into_owned()
    } else if let Some(rest) = text.strip_prefix(r"\\") {
        format!(r"\\?\UNC\{rest}")
    } else if text.len() > 240 {
        format!(r"\\?\{text}")
    } else {
        text.into_owned()
    };
    let mut wide: Vec<u16> = extended.encode_utf16().collect();
    wide.push(0);
    wide
}

fn wide_to_string(buffer: &[u16]) -> String {
    let end = buffer.iter().position(|&c| c == 0).unwrap_or(buffer.len());
    String::from_utf16_lossy(&buffer[..end])
}

/// Enumerate one directory. The returned entries exclude `.` and `..`.
pub fn list_directory(path: &Path) -> Result<Vec<RawEntry>, ListError> {
    let search = path.join("*");
    let wide = wide_path(&search);
    let mut data: WIN32_FIND_DATAW = unsafe { std::mem::zeroed() };
    let handle = unsafe {
        FindFirstFileExW(
            wide.as_ptr(),
            FindExInfoBasic,
            std::ptr::addr_of_mut!(data).cast::<c_void>(),
            FindExSearchNameMatch,
            std::ptr::null(),
            FIND_FIRST_EX_LARGE_FETCH,
        )
    };
    if handle == INVALID_HANDLE_VALUE {
        return Err(ListError(unsafe { GetLastError() }));
    }

    let mut entries = Vec::with_capacity(64);
    loop {
        let name = wide_to_string(&data.cFileName);
        if name != "." && name != ".." {
            let attributes = data.dwFileAttributes;
            let is_dir = attributes & FILE_ATTRIBUTE_DIRECTORY != 0;
            let is_reparse = attributes & FILE_ATTRIBUTE_REPARSE_POINT != 0;
            let is_cloud =
                attributes & (FILE_ATTRIBUTE_OFFLINE | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS) != 0;
            let size = if is_dir || is_cloud {
                0
            } else {
                (u64::from(data.nFileSizeHigh) << 32) | u64::from(data.nFileSizeLow)
            };
            entries.push(RawEntry {
                name,
                is_dir,
                is_reparse,
                size,
                modified: filetime_to_systemtime(
                    data.ftLastWriteTime.dwHighDateTime,
                    data.ftLastWriteTime.dwLowDateTime,
                ),
            });
        }
        if unsafe { FindNextFileW(handle, &mut data) } == 0 {
            break;
        }
    }
    unsafe {
        let _ = FindClose(handle);
    }
    Ok(entries)
}

fn filetime_to_systemtime(high: u32, low: u32) -> Option<SystemTime> {
    let ticks = (u64::from(high) << 32) | u64::from(low);
    if ticks == 0 {
        return None;
    }
    const EPOCH_DIFFERENCE_SECS: u64 = 11_644_473_600;
    let seconds = ticks / 10_000_000;
    let nanos = ((ticks % 10_000_000) * 100) as u32;
    if seconds >= EPOCH_DIFFERENCE_SECS {
        UNIX_EPOCH.checked_add(Duration::new(seconds - EPOCH_DIFFERENCE_SECS, nanos))
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_real_entries_without_metadata_calls() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("hello.txt"), b"hello").unwrap();
        std::fs::create_dir(dir.path().join("sub")).unwrap();
        let entries = list_directory(dir.path()).unwrap();
        let file = entries.iter().find(|e| e.name == "hello.txt").unwrap();
        assert_eq!(file.size, 5);
        assert!(!file.is_dir);
        assert!(entries.iter().any(|e| e.name == "sub" && e.is_dir));
    }

    #[test]
    fn converts_windows_epoch() {
        // 1970-01-01 00:00:00 UTC in FILETIME ticks.
        let ticks: u64 = 116_444_736_000_000_000;
        let time = filetime_to_systemtime((ticks >> 32) as u32, ticks as u32).unwrap();
        assert_eq!(time.duration_since(UNIX_EPOCH).unwrap().as_secs(), 0);
    }

    #[test]
    fn long_paths_are_prefixed() {
        let path = std::path::PathBuf::from(format!("C:\\{}", "a".repeat(300)));
        let wide = wide_path(&path);
        let text = String::from_utf16_lossy(&wide[..wide.len() - 1]);
        assert!(text.starts_with(r"\\?\C:\"));
    }
}
