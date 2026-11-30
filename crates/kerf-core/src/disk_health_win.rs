//! Win32 implementation of disk health reads.
//!
//! All handles are opened read-only unless the legacy ATA SMART IOCTL requires
//! write access. No data is written to the device.

#![cfg(windows)]

use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::ptr;

use windows_sys::Win32::Foundation::{
    CloseHandle, GetLastError, ERROR_ACCESS_DENIED, ERROR_INSUFFICIENT_BUFFER, ERROR_MORE_DATA,
    ERROR_NOT_SUPPORTED, GENERIC_READ, GENERIC_WRITE, HANDLE, INVALID_HANDLE_VALUE,
};
use windows_sys::Win32::Storage::FileSystem::{
    BusTypeNvme, BusTypeRAID, BusTypeSata, BusTypeSpaces, BusTypeUsb, CreateFileW,
    GetVolumePathNameW, FILE_ATTRIBUTE_NORMAL, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
};
use windows_sys::Win32::System::Ioctl::{
    STORAGE_DEVICE_DESCRIPTOR, STORAGE_PROPERTY_QUERY, STORAGE_PROTOCOL_SPECIFIC_DATA,
};
use windows_sys::Win32::System::IO::DeviceIoControl;

use crate::disk_health::{
    ata_data_read, ata_data_written, ata_life, ata_media_errors, ata_power_cycles,
    ata_power_on_hours, ata_temperature, evaluate_ata, evaluate_nvme, parse_ata_smart,
    parse_nvme_smart, DiskHealth, DiskHealthReport, HealthProtocol, HealthStatus,
};

const IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS: u32 = 0x0056_0000;
const IOCTL_STORAGE_GET_DEVICE_NUMBER: u32 = 0x002D_1080;
const IOCTL_STORAGE_QUERY_PROPERTY: u32 = 0x002D_1400;
const IOCTL_SMART_RCV_DRIVE_DATA_EX: u32 = 0x0007_008C;
const IOCTL_SMART_RCV_DRIVE_DATA: u32 = 0x0007_C088;

const STORAGE_DEVICE_PROPERTY: i32 = 0;
const STORAGE_ADAPTER_PROTOCOL_SPECIFIC_PROPERTY: i32 = 49;
const STORAGE_DEVICE_PROTOCOL_SPECIFIC_PROPERTY: i32 = 50;
const PROPERTY_STANDARD_QUERY: i32 = 0;
const PROTOCOL_TYPE_NVME: i32 = 3;
const NVME_DATA_TYPE_LOG_PAGE: u32 = 2;
const NVME_SMART_HEALTH_LOG: u32 = 2;

#[derive(Debug, Clone)]
struct Identity {
    model: String,
    firmware: String,
    serial: String,
    bus: String,
    bus_type: i32,
}

fn wide(value: &str) -> Vec<u16> {
    OsStr::new(value)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

unsafe fn open_device(path: &str, access: u32) -> Result<HANDLE, u32> {
    let path = wide(path);
    let handle = CreateFileW(
        path.as_ptr(),
        access,
        FILE_SHARE_READ | FILE_SHARE_WRITE,
        ptr::null(),
        OPEN_EXISTING,
        FILE_ATTRIBUTE_NORMAL,
        ptr::null_mut(),
    );
    if handle == INVALID_HANDLE_VALUE {
        Err(GetLastError())
    } else {
        Ok(handle)
    }
}

unsafe fn ioctl(
    handle: HANDLE,
    code: u32,
    input: *const std::ffi::c_void,
    input_len: u32,
    output: *mut std::ffi::c_void,
    output_len: u32,
) -> Result<u32, u32> {
    let mut returned = 0u32;
    let ok = DeviceIoControl(
        handle,
        code,
        input,
        input_len,
        output,
        output_len,
        &mut returned,
        ptr::null_mut(),
    );
    if ok == 0 {
        Err(GetLastError())
    } else {
        Ok(returned)
    }
}

fn volume_mount(root: &Path) -> Result<String, String> {
    let text = root.to_string_lossy();
    let bytes = text.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' {
        return Ok(format!("{}:\\", bytes[0] as char));
    }
    let source = wide(&text);
    let mut buffer = [0u16; 260];
    let ok =
        unsafe { GetVolumePathNameW(source.as_ptr(), buffer.as_mut_ptr(), buffer.len() as u32) };
    if ok == 0 {
        return Err(format!(
            "Could not resolve the volume for {text} (error {}).",
            unsafe { GetLastError() }
        ));
    }
    let length = buffer.iter().position(|value| *value == 0).unwrap_or(0);
    Ok(String::from_utf16_lossy(&buffer[..length]))
}

fn volume_device_path(mount: &str) -> String {
    let bytes = mount.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' {
        return format!("\\\\.\\{}:", bytes[0] as char);
    }
    if mount.starts_with("\\\\?\\") {
        return mount.to_string();
    }
    format!("\\\\.\\{mount}")
}

fn disk_numbers(mount: &str) -> Result<Vec<u32>, String> {
    let path = volume_device_path(mount);
    unsafe {
        let handle = open_device(&path, 0)
            .map_err(|error| format!("Could not open {path} (error {error})."))?;
        let mut buffer = [0u8; 1024];
        let result = ioctl(
            handle,
            IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS,
            ptr::null(),
            0,
            buffer.as_mut_ptr() as *mut _,
            buffer.len() as u32,
        );
        if let Err(code) = result {
            if code == ERROR_MORE_DATA || code == ERROR_INSUFFICIENT_BUFFER {
                let mut larger = vec![0u8; 8192];
                let retried = ioctl(
                    handle,
                    IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS,
                    ptr::null(),
                    0,
                    larger.as_mut_ptr() as *mut _,
                    larger.len() as u32,
                );
                CloseHandle(handle);
                retried.map_err(|error| {
                    format!("Could not read the volume extents (error {error}).")
                })?;
                return parse_disk_extents(&larger);
            }
            CloseHandle(handle);
            return fallback_device_number(&path);
        }
        CloseHandle(handle);
        result.map_err(|error| format!("Could not read the volume extents (error {error})."))?;
        parse_disk_extents(&buffer)
    }
}

fn parse_disk_extents(buffer: &[u8]) -> Result<Vec<u32>, String> {
    if buffer.len() < 8 {
        return Err("The volume extent response was too short.".into());
    }
    let count = u32::from_ne_bytes([buffer[0], buffer[1], buffer[2], buffer[3]]) as usize;
    if count == 0 {
        return Err("The volume has no disk extents.".into());
    }
    let extent_size = std::mem::size_of::<windows_sys::Win32::System::Ioctl::DISK_EXTENT>();
    let mut disks = Vec::new();
    for index in 0..count {
        let offset = 8 + index * extent_size;
        if offset + 4 > buffer.len() {
            break;
        }
        let disk = u32::from_ne_bytes([
            buffer[offset],
            buffer[offset + 1],
            buffer[offset + 2],
            buffer[offset + 3],
        ]);
        if !disks.contains(&disk) {
            disks.push(disk);
        }
    }
    if disks.is_empty() {
        Err("The volume has no usable disk extents.".into())
    } else {
        Ok(disks)
    }
}

fn fallback_device_number(path: &str) -> Result<Vec<u32>, String> {
    unsafe {
        let handle = open_device(path, 0)
            .map_err(|error| format!("Could not open {path} (error {error})."))?;
        let mut buffer = [0u8; 16];
        let result = ioctl(
            handle,
            IOCTL_STORAGE_GET_DEVICE_NUMBER,
            ptr::null(),
            0,
            buffer.as_mut_ptr() as *mut _,
            buffer.len() as u32,
        );
        CloseHandle(handle);
        result.map_err(|error| format!("Could not identify the physical disk (error {error})."))?;
        let disk = u32::from_ne_bytes([buffer[4], buffer[5], buffer[6], buffer[7]]);
        Ok(vec![disk])
    }
}

fn bus_label(bus_type: i32) -> String {
    if bus_type == BusTypeNvme {
        "NVMe".into()
    } else if bus_type == BusTypeSata {
        "SATA".into()
    } else if bus_type == BusTypeUsb {
        "USB".into()
    } else if bus_type == BusTypeRAID {
        "RAID".into()
    } else if bus_type == BusTypeSpaces {
        "Storage Space".into()
    } else {
        "Unknown".into()
    }
}

fn read_string(buffer: &[u8], offset: u32) -> String {
    if offset == 0 || offset as usize >= buffer.len() {
        return String::new();
    }
    let start = offset as usize;
    let end = buffer[start..]
        .iter()
        .position(|byte| *byte == 0)
        .map(|position| start + position)
        .unwrap_or(buffer.len());
    String::from_utf8_lossy(&buffer[start..end])
        .trim()
        .to_string()
}

fn identity(disk: u32) -> Result<Identity, u32> {
    unsafe {
        let path = format!("\\\\.\\PhysicalDrive{disk}");
        let handle = open_device(&path, 0)?;
        let query = STORAGE_PROPERTY_QUERY {
            PropertyId: STORAGE_DEVICE_PROPERTY,
            QueryType: PROPERTY_STANDARD_QUERY,
            AdditionalParameters: [0],
        };
        let mut buffer = [0u8; 1024];
        let result = ioctl(
            handle,
            IOCTL_STORAGE_QUERY_PROPERTY,
            &query as *const _ as *const _,
            std::mem::size_of::<STORAGE_PROPERTY_QUERY>() as u32,
            buffer.as_mut_ptr() as *mut _,
            buffer.len() as u32,
        );
        CloseHandle(handle);
        result?;
        let descriptor = ptr::read_unaligned(buffer.as_ptr() as *const STORAGE_DEVICE_DESCRIPTOR);
        let vendor = read_string(&buffer, descriptor.VendorIdOffset);
        let product = read_string(&buffer, descriptor.ProductIdOffset);
        let model = match (vendor.trim(), product.trim()) {
            ("", product) => product.to_string(),
            (vendor, "") => vendor.to_string(),
            (vendor, product) => format!("{vendor} {product}"),
        };
        Ok(Identity {
            model,
            firmware: read_string(&buffer, descriptor.ProductRevisionOffset),
            serial: read_string(&buffer, descriptor.SerialNumberOffset),
            bus: bus_label(descriptor.BusType),
            bus_type: descriptor.BusType,
        })
    }
}

#[repr(C)]
struct Query8 {
    property_id: i32,
    query_type: i32,
}

#[repr(C)]
struct NvmeQuery {
    query: Query8,
    protocol: STORAGE_PROTOCOL_SPECIFIC_DATA,
    data: [u8; 4096],
}

fn nvme_smart(disk: u32) -> Result<[u8; 512], u32> {
    unsafe {
        let path = format!("\\\\.\\PhysicalDrive{disk}");
        let handle = open_device(&path, 0)?;
        let mut query = NvmeQuery {
            query: Query8 {
                property_id: STORAGE_ADAPTER_PROTOCOL_SPECIFIC_PROPERTY,
                query_type: PROPERTY_STANDARD_QUERY,
            },
            protocol: STORAGE_PROTOCOL_SPECIFIC_DATA {
                ProtocolType: PROTOCOL_TYPE_NVME,
                DataType: NVME_DATA_TYPE_LOG_PAGE,
                ProtocolDataRequestValue: NVME_SMART_HEALTH_LOG,
                ProtocolDataRequestSubValue: 0,
                ProtocolDataOffset: std::mem::size_of::<STORAGE_PROTOCOL_SPECIFIC_DATA>() as u32,
                ProtocolDataLength: 4096,
                FixedProtocolReturnData: 0,
                ProtocolDataRequestSubValue2: 0,
                ProtocolDataRequestSubValue3: 0,
                ProtocolDataRequestSubValue4: 0,
            },
            data: [0; 4096],
        };
        let mut result = ioctl(
            handle,
            IOCTL_STORAGE_QUERY_PROPERTY,
            &query as *const _ as *const _,
            std::mem::size_of::<NvmeQuery>() as u32,
            &mut query as *mut _ as *mut _,
            std::mem::size_of::<NvmeQuery>() as u32,
        );
        if result.is_err() {
            query.query.property_id = STORAGE_DEVICE_PROTOCOL_SPECIFIC_PROPERTY;
            query.protocol.ProtocolDataRequestSubValue = 0xFFFF_FFFF;
            result = ioctl(
                handle,
                IOCTL_STORAGE_QUERY_PROPERTY,
                &query as *const _ as *const _,
                std::mem::size_of::<NvmeQuery>() as u32,
                &mut query as *mut _ as *mut _,
                std::mem::size_of::<NvmeQuery>() as u32,
            );
        }
        CloseHandle(handle);
        result?;
        let mut data = [0u8; 512];
        data.copy_from_slice(&query.data[..512]);
        Ok(data)
    }
}

#[repr(C)]
struct IdeRegs {
    features: u8,
    sector_count: u8,
    sector_number: u8,
    cyl_low: u8,
    cyl_high: u8,
    drive_head: u8,
    command: u8,
    reserved: u8,
}

#[repr(C)]
struct SendCmdIn {
    buffer_size: u32,
    regs: IdeRegs,
    drive_number: u8,
    reserved: [u8; 3],
    dw_reserved: [u32; 4],
    buffer: [u8; 512],
}

#[repr(C, packed(1))]
#[derive(Clone, Copy)]
struct DriverStatus {
    driver_error: u8,
    ide_error: u8,
    reserved: [u8; 2],
    dw_reserved: [u32; 2],
}

#[repr(C, packed(1))]
struct SendCmdOut {
    buffer_size: u32,
    status: DriverStatus,
    buffer: [u8; 512],
}

fn smart_command(handle: HANDLE, code: u32, features: u8) -> Result<[u8; 512], u32> {
    unsafe {
        let input = SendCmdIn {
            buffer_size: 512,
            regs: IdeRegs {
                features,
                sector_count: 1,
                sector_number: 1,
                cyl_low: 0x4F,
                cyl_high: 0xC2,
                drive_head: 0xA0,
                command: 0xB0,
                reserved: 0,
            },
            drive_number: 0,
            reserved: [0; 3],
            dw_reserved: [0; 4],
            buffer: [0; 512],
        };
        let mut output = SendCmdOut {
            buffer_size: 512,
            status: DriverStatus {
                driver_error: 0,
                ide_error: 0,
                reserved: [0; 2],
                dw_reserved: [0; 2],
            },
            buffer: [0; 512],
        };
        ioctl(
            handle,
            code,
            &input as *const _ as *const _,
            std::mem::size_of::<SendCmdIn>() as u32,
            &mut output as *mut _ as *mut _,
            std::mem::size_of::<SendCmdOut>() as u32,
        )?;
        let status = output.status;
        if status.driver_error != 0 {
            return Err(u32::from(status.driver_error));
        }
        Ok(output.buffer)
    }
}

fn ata_smart(disk: u32) -> Result<([u8; 512], Option<[u8; 512]>), u32> {
    unsafe {
        let path = format!("\\\\.\\PhysicalDrive{disk}");
        // SMART_RCV_DRIVE_DATA_EX is FILE_ANY_ACCESS and works without elevation.
        let handle = open_device(&path, 0)?;
        let data = smart_command(handle, IOCTL_SMART_RCV_DRIVE_DATA_EX, 0xD0);
        if let Ok(data) = data {
            let thresholds = smart_command(handle, IOCTL_SMART_RCV_DRIVE_DATA_EX, 0xD1).ok();
            CloseHandle(handle);
            return Ok((data, thresholds));
        }
        CloseHandle(handle);

        // Older systems only expose the legacy IOCTL, which needs write access.
        let handle = open_device(&path, GENERIC_READ | GENERIC_WRITE)?;
        let data = smart_command(handle, IOCTL_SMART_RCV_DRIVE_DATA, 0xD0);
        let thresholds = if data.is_ok() {
            smart_command(handle, IOCTL_SMART_RCV_DRIVE_DATA, 0xD1).ok()
        } else {
            None
        };
        CloseHandle(handle);
        data.map(|data| (data, thresholds))
    }
}

fn nvme_health(identity: Identity, disk: u32) -> Result<DiskHealth, String> {
    let data = nvme_smart(disk).map_err(|error| match error {
        ERROR_ACCESS_DENIED => "SMART access was denied.".to_string(),
        ERROR_NOT_SUPPORTED => "The NVMe controller does not expose a SMART log.".to_string(),
        other => format!("NVMe SMART query failed (error {other})."),
    })?;
    let smart = parse_nvme_smart(&data).ok_or("The NVMe SMART log was too short.")?;
    let (status, attributes) = evaluate_nvme(&smart);
    let temperature_max_c = smart
        .temp_sensors
        .iter()
        .filter_map(|sensor| crate::disk_health::temperature_celsius(*sensor))
        .max();
    Ok(DiskHealth {
        disk_number: disk,
        model: identity.model,
        firmware: identity.firmware,
        serial: identity.serial,
        bus: identity.bus,
        protocol: HealthProtocol::Nvme,
        status,
        temperature_c: smart.temperature_c(),
        temperature_max_c,
        life_percent: Some(smart.life_percent()),
        power_on_hours: u128_to_u64(smart.power_on_hours),
        power_cycles: u128_to_u64(smart.power_cycles),
        unsafe_shutdowns: u128_to_u64(smart.unsafe_shutdowns),
        media_errors: u128_to_u64(smart.media_errors),
        error_log_entries: u128_to_u64(smart.error_log_entries),
        data_read_bytes: units_to_bytes(smart.data_units_read),
        data_written_bytes: units_to_bytes(smart.data_units_written),
        available_spare: Some(smart.available_spare),
        spare_threshold: Some(smart.available_spare_threshold),
        percentage_used: Some(smart.percentage_used),
        critical_warning: Some(smart.critical_warning),
        attributes,
        note: None,
    })
}

fn u128_to_u64(value: u128) -> Option<u64> {
    u64::try_from(value).ok()
}

fn units_to_bytes(units: u128) -> Option<u64> {
    units
        .checked_mul(512_000)
        .and_then(|bytes| u64::try_from(bytes).ok())
}

fn ata_health(identity: Identity, disk: u32) -> Result<DiskHealth, String> {
    let (data, thresholds) = ata_smart(disk).map_err(|error| match error {
        ERROR_ACCESS_DENIED => "SMART access was denied.".to_string(),
        ERROR_NOT_SUPPORTED => "The controller does not expose ATA SMART.".to_string(),
        other => format!("ATA SMART query failed (error {other})."),
    })?;
    let attributes = parse_ata_smart(&data, thresholds.as_ref().map(|value| value.as_slice()));
    if attributes.is_empty() {
        return Err("The ATA SMART response contained no attributes.".into());
    }
    let (status, rows) = evaluate_ata(&attributes);
    Ok(DiskHealth {
        disk_number: disk,
        model: identity.model,
        firmware: identity.firmware,
        serial: identity.serial,
        bus: identity.bus,
        protocol: HealthProtocol::Ata,
        status,
        temperature_c: ata_temperature(&attributes),
        temperature_max_c: None,
        life_percent: ata_life(&attributes),
        power_on_hours: ata_power_on_hours(&attributes),
        power_cycles: ata_power_cycles(&attributes),
        unsafe_shutdowns: None,
        media_errors: ata_media_errors(&attributes),
        error_log_entries: None,
        data_read_bytes: ata_data_read(&attributes),
        data_written_bytes: ata_data_written(&attributes),
        available_spare: None,
        spare_threshold: None,
        percentage_used: None,
        critical_warning: None,
        attributes: rows,
        note: None,
    })
}

fn read_disk(disk: u32) -> DiskHealth {
    let identity = match identity(disk) {
        Ok(identity) => identity,
        Err(ERROR_ACCESS_DENIED) => {
            return DiskHealth::unknown(disk, "SMART access was denied.");
        }
        Err(error) => {
            return DiskHealth::unknown(
                disk,
                format!("Disk identity query failed (error {error})."),
            );
        }
    };
    let spaces = identity.bus_type == BusTypeSpaces;
    if spaces {
        return DiskHealth {
            disk_number: disk,
            model: identity.model,
            firmware: identity.firmware,
            serial: identity.serial,
            bus: identity.bus,
            protocol: HealthProtocol::None,
            note: Some("Storage Spaces does not expose SMART data.".into()),
            ..DiskHealth::unknown(disk, "")
        };
    }

    let nvme = if identity.bus_type == BusTypeNvme {
        nvme_health(identity.clone(), disk)
    } else {
        Err("not NVMe".into())
    };
    if let Ok(health) = nvme {
        return health;
    }
    match ata_health(identity.clone(), disk) {
        Ok(health) => health,
        Err(error) => {
            let note = if error.contains("denied") {
                "SMART access was denied. Run Kerf with administrator rights and try again."
            } else {
                "SMART data is not available for this device."
            };
            DiskHealth {
                disk_number: disk,
                model: identity.model,
                firmware: identity.firmware,
                serial: identity.serial,
                bus: identity.bus,
                protocol: HealthProtocol::None,
                status: HealthStatus::Unknown,
                note: Some(note.into()),
                ..DiskHealth::unknown(disk, "")
            }
        }
    }
}

/// Read health for the volume that contains `root`.
pub fn read_for_path(root: &Path) -> Result<DiskHealthReport, String> {
    let mount = volume_mount(root)?;
    let disks = disk_numbers(&mount)?;
    let mut health = Vec::new();
    let mut notes = Vec::new();
    for disk in &disks {
        let entry = read_disk(*disk);
        if let Some(note) = &entry.note {
            notes.push(note.clone());
        }
        health.push(entry);
    }
    let report_note = if disks.len() > 1 {
        Some("This volume spans multiple disks.".to_string())
    } else {
        None
    };
    let note = report_note.or_else(|| notes.into_iter().find(|note| !note.is_empty()));
    Ok(DiskHealthReport {
        volume: mount,
        disks: health,
        note,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_the_current_system_volume() {
        let root = std::env::current_dir().unwrap_or_else(|_| Path::new("C:\\").to_path_buf());
        let report = read_for_path(&root).expect("volume should resolve");
        assert!(!report.volume.is_empty());
        assert!(!report.disks.is_empty());
        assert!(report.disks.iter().any(|disk| !disk.model.is_empty()));
        for disk in &report.disks {
            if disk.protocol == HealthProtocol::Nvme {
                assert!(disk.temperature_c.is_some());
                assert!(disk.life_percent.is_some());
                assert!(!disk.attributes.is_empty());
            }
        }
    }
}
