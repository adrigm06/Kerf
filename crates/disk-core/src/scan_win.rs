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

use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, INVALID_HANDLE_VALUE};
use windows_sys::Win32::Storage::FileSystem::{
    CreateFileW, FindClose, FindExInfoBasic, FindExSearchNameMatch, FindFirstFileExW,
    FindNextFileW, GetCompressedFileSizeW, GetDiskFreeSpaceW, GetFileInformationByHandle,
    BY_HANDLE_FILE_INFORMATION, FILE_FLAG_BACKUP_SEMANTICS, FILE_READ_ATTRIBUTES,
    FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE, FIND_FIRST_EX_LARGE_FETCH, OPEN_EXISTING,
    WIN32_FIND_DATAW,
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
    /// Local logical bytes. Cloud placeholders are reported as 0.
    pub size: u64,
    /// Logical size even for cloud placeholders.
    pub logical_size: u64,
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
            let logical_size = if is_dir {
                0
            } else {
                (u64::from(data.nFileSizeHigh) << 32) | u64::from(data.nFileSizeLow)
            };
            let size = if is_dir || is_cloud { 0 } else { logical_size };
            entries.push(RawEntry {
                name,
                is_dir,
                is_reparse,
                size,
                logical_size,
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

/// Cluster size of the volume containing `path` (fallback 4096).
pub fn cluster_size(path: &Path) -> u64 {
    let root = volume_root(path);
    let wide = wide_path(&root);
    let mut sectors: u32 = 0;
    let mut bytes_per_sector: u32 = 0;
    let mut free: u32 = 0;
    let mut total: u32 = 0;
    let ok = unsafe {
        GetDiskFreeSpaceW(
            wide.as_ptr(),
            &mut sectors,
            &mut bytes_per_sector,
            &mut free,
            &mut total,
        )
    };
    if ok == 0 {
        return 4096;
    }
    let cluster = u64::from(sectors) * u64::from(bytes_per_sector);
    if cluster == 0 {
        4096
    } else {
        cluster
    }
}

/// Allocated/compressed size reported by the filesystem.
pub fn compressed_file_size(path: &Path) -> Option<u64> {
    let wide = wide_path(path);
    let mut high: u32 = 0;
    let low = unsafe { GetCompressedFileSizeW(wide.as_ptr(), &mut high) };
    if low == u32::MAX {
        let error = unsafe { GetLastError() };
        if error != 0 {
            return None;
        }
    }
    Some((u64::from(high) << 32) | u64::from(low))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FileIdentity {
    pub volume: u32,
    pub index: u64,
    pub links: u32,
}

/// Identity of a file for hard-link deduplication.
pub fn file_identity(path: &Path) -> Option<FileIdentity> {
    let wide = wide_path(path);
    let handle = unsafe {
        CreateFileW(
            wide.as_ptr(),
            FILE_READ_ATTRIBUTES,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            std::ptr::null(),
            OPEN_EXISTING,
            FILE_FLAG_BACKUP_SEMANTICS,
            std::ptr::null_mut(),
        )
    };
    if handle == INVALID_HANDLE_VALUE {
        return None;
    }
    let mut info: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
    let ok = unsafe { GetFileInformationByHandle(handle, &mut info) };
    unsafe {
        let _ = CloseHandle(handle);
    }
    if ok == 0 {
        return None;
    }
    Some(FileIdentity {
        volume: info.dwVolumeSerialNumber,
        index: (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow),
        links: info.nNumberOfLinks,
    })
}

pub fn round_up(value: u64, cluster: u64) -> u64 {
    if value == 0 || cluster == 0 {
        return 0;
    }
    value.div_ceil(cluster).saturating_mul(cluster)
}

fn volume_root(path: &Path) -> std::path::PathBuf {
    let mut components = path.components();
    if let Some(std::path::Component::Prefix(prefix)) = components.next() {
        let mut root = std::path::PathBuf::from(prefix.as_os_str());
        root.push("\\");
        return root;
    }
    path.to_path_buf()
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

    #[test]
    fn rounding_allocates_whole_clusters() {
        assert_eq!(round_up(0, 4096), 0);
        assert_eq!(round_up(1, 4096), 4096);
        assert_eq!(round_up(4096, 4096), 4096);
        assert_eq!(round_up(4097, 4096), 8192);
    }

    #[test]
    fn cluster_size_is_plausible() {
        let cluster = cluster_size(Path::new("C:\\"));
        assert!((512..=2 * 1024 * 1024).contains(&cluster));
    }

    #[test]
    fn compressed_size_matches_a_small_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("size.bin");
        std::fs::write(&path, b"hello").unwrap();
        assert_eq!(compressed_file_size(&path), Some(5));
    }
}
