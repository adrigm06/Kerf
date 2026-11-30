//! Disk health: NVMe SMART/Health log and ATA SMART attributes.
//!
//! Parsing and status evaluation are pure and unit-tested on every platform.
//! The Win32 calls live in [`crate::disk_health_win`].

use serde::{Deserialize, Serialize};

/// Overall health, ordered from unknown/least severe to critical.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HealthStatus {
    Unknown,
    Good,
    Caution,
    Bad,
}

impl HealthStatus {
    fn severity(self) -> u8 {
        match self {
            Self::Unknown => 0,
            Self::Good => 1,
            Self::Caution => 2,
            Self::Bad => 3,
        }
    }

    /// Worst known status; all-unknown stays unknown.
    pub fn worst(statuses: impl IntoIterator<Item = HealthStatus>) -> Self {
        let mut worst = Self::Unknown;
        for status in statuses {
            if status == Self::Unknown {
                continue;
            }
            if worst == Self::Unknown || status.severity() > worst.severity() {
                worst = status;
            }
        }
        worst
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HealthProtocol {
    Nvme,
    Ata,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AttributeUnit {
    None,
    Count,
    Percent,
    Celsius,
    Hours,
    Minutes,
    Bytes,
    Bitfield,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartAttribute {
    /// Display id, e.g. `"05"` for ATA or `"0x00"` for NVMe.
    pub id: String,
    /// English source key; the UI translates it.
    pub name: String,
    pub value: Option<u8>,
    pub worst: Option<u8>,
    pub threshold: Option<u8>,
    pub raw: Option<u64>,
    pub unit: AttributeUnit,
    pub status: HealthStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskHealth {
    pub disk_number: u32,
    pub model: String,
    pub firmware: String,
    pub serial: String,
    /// `NVMe`, `SATA`, `USB`, `RAID`, `Storage Space`, ...
    pub bus: String,
    pub protocol: HealthProtocol,
    pub status: HealthStatus,
    pub temperature_c: Option<i16>,
    pub temperature_max_c: Option<i16>,
    /// Remaining life, 0-100.
    pub life_percent: Option<u8>,
    pub power_on_hours: Option<u64>,
    pub power_cycles: Option<u64>,
    pub unsafe_shutdowns: Option<u64>,
    pub media_errors: Option<u64>,
    pub error_log_entries: Option<u64>,
    pub data_read_bytes: Option<u64>,
    pub data_written_bytes: Option<u64>,
    pub available_spare: Option<u8>,
    pub spare_threshold: Option<u8>,
    pub percentage_used: Option<u8>,
    pub critical_warning: Option<u8>,
    pub attributes: Vec<SmartAttribute>,
    /// English source key for a human-readable limitation, if any.
    pub note: Option<String>,
}

impl DiskHealth {
    pub fn unknown(disk_number: u32, note: impl Into<String>) -> Self {
        Self {
            disk_number,
            model: String::new(),
            firmware: String::new(),
            serial: String::new(),
            bus: String::new(),
            protocol: HealthProtocol::None,
            status: HealthStatus::Unknown,
            temperature_c: None,
            temperature_max_c: None,
            life_percent: None,
            power_on_hours: None,
            power_cycles: None,
            unsafe_shutdowns: None,
            media_errors: None,
            error_log_entries: None,
            data_read_bytes: None,
            data_written_bytes: None,
            available_spare: None,
            spare_threshold: None,
            percentage_used: None,
            critical_warning: None,
            attributes: Vec::new(),
            note: Some(note.into()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskHealthReport {
    pub volume: String,
    pub disks: Vec<DiskHealth>,
    pub note: Option<String>,
}

impl DiskHealthReport {
    pub fn status(&self) -> HealthStatus {
        HealthStatus::worst(self.disks.iter().map(|disk| disk.status))
    }
}

#[derive(Debug, Clone, Default)]
pub struct NvmeSmart {
    pub critical_warning: u8,
    pub temperature_kelvin: u16,
    pub available_spare: u8,
    pub available_spare_threshold: u8,
    pub percentage_used: u8,
    pub data_units_read: u128,
    pub data_units_written: u128,
    pub host_read_commands: u128,
    pub host_write_commands: u128,
    pub controller_busy_minutes: u128,
    pub power_cycles: u128,
    pub power_on_hours: u128,
    pub unsafe_shutdowns: u128,
    pub media_errors: u128,
    pub error_log_entries: u128,
    pub warning_temp_minutes: u32,
    pub critical_temp_minutes: u32,
    pub temp_sensors: Vec<u16>,
}

impl NvmeSmart {
    pub fn temperature_c(&self) -> Option<i16> {
        temperature_celsius(self.temperature_kelvin)
    }

    pub fn life_percent(&self) -> u8 {
        100u8.saturating_sub(self.percentage_used.min(100))
    }
}

pub(crate) fn temperature_celsius(kelvin: u16) -> Option<i16> {
    if kelvin == 0 || kelvin == u16::MAX {
        return None;
    }
    let celsius = i32::from(kelvin) - 273;
    if (0..=150).contains(&celsius) {
        Some(celsius as i16)
    } else {
        None
    }
}

fn le16(data: &[u8], offset: usize) -> u16 {
    u16::from_le_bytes([data[offset], data[offset + 1]])
}

fn le128(data: &[u8], offset: usize) -> u128 {
    let mut bytes = [0u8; 16];
    bytes.copy_from_slice(&data[offset..offset + 16]);
    u128::from_le_bytes(bytes)
}

fn le48(data: &[u8], offset: usize) -> u64 {
    let mut value = 0u64;
    for index in 0..6 {
        value |= u64::from(data[offset + index]) << (8 * index);
    }
    value
}

/// Parse the 512-byte NVMe SMART/Health Information log page.
pub fn parse_nvme_smart(data: &[u8]) -> Option<NvmeSmart> {
    if data.len() < 512 {
        return None;
    }
    let mut temp_sensors = Vec::new();
    for index in 0..8 {
        let sensor = le16(data, 200 + index * 2);
        if sensor != 0 {
            temp_sensors.push(sensor);
        }
    }
    Some(NvmeSmart {
        critical_warning: data[0],
        temperature_kelvin: le16(data, 1),
        available_spare: data[3],
        available_spare_threshold: data[4],
        percentage_used: data[5],
        data_units_read: le128(data, 32),
        data_units_written: le128(data, 48),
        host_read_commands: le128(data, 64),
        host_write_commands: le128(data, 80),
        controller_busy_minutes: le128(data, 96),
        power_cycles: le128(data, 112),
        power_on_hours: le128(data, 128),
        unsafe_shutdowns: le128(data, 144),
        media_errors: le128(data, 160),
        error_log_entries: le128(data, 176),
        warning_temp_minutes: u32::from_le_bytes([data[192], data[193], data[194], data[195]]),
        critical_temp_minutes: u32::from_le_bytes([data[196], data[197], data[198], data[199]]),
        temp_sensors,
    })
}

fn units_to_bytes(units: u128) -> Option<u64> {
    units
        .checked_mul(512_000)
        .and_then(|bytes| u64::try_from(bytes).ok())
}

fn u128_to_u64(value: u128) -> Option<u64> {
    u64::try_from(value).ok()
}

fn nvme_attribute(
    id: &str,
    name: &str,
    raw: Option<u64>,
    unit: AttributeUnit,
    status: HealthStatus,
) -> SmartAttribute {
    SmartAttribute {
        id: id.to_string(),
        name: name.to_string(),
        value: None,
        worst: None,
        threshold: None,
        raw,
        unit,
        status,
    }
}

/// Evaluate an NVMe health log and build the attribute rows shown in the UI.
pub fn evaluate_nvme(smart: &NvmeSmart) -> (HealthStatus, Vec<SmartAttribute>) {
    let mut attributes = Vec::new();
    let critical_warning_status = if smart.critical_warning == 0 {
        HealthStatus::Good
    } else {
        HealthStatus::Bad
    };
    attributes.push(nvme_attribute(
        "0x00",
        "Critical warning",
        Some(u64::from(smart.critical_warning)),
        AttributeUnit::Bitfield,
        critical_warning_status,
    ));

    let temperature = smart.temperature_c();
    let temperature_status = match temperature {
        Some(value) if value >= 80 => HealthStatus::Bad,
        Some(value) if value >= 70 => HealthStatus::Caution,
        Some(_) => HealthStatus::Good,
        None => HealthStatus::Unknown,
    };
    attributes.push(nvme_attribute(
        "0x01",
        "Composite temperature",
        temperature.map(|value| value as u64),
        AttributeUnit::Celsius,
        temperature_status,
    ));

    let spare_status = if !(1..=100).contains(&smart.available_spare_threshold) {
        HealthStatus::Unknown
    } else if smart.available_spare < smart.available_spare_threshold {
        HealthStatus::Bad
    } else if smart.available_spare == smart.available_spare_threshold
        && smart.available_spare_threshold != 100
    {
        HealthStatus::Caution
    } else {
        HealthStatus::Good
    };
    attributes.push(SmartAttribute {
        id: "0x03".into(),
        name: "Available spare".into(),
        value: Some(smart.available_spare),
        worst: None,
        threshold: Some(smart.available_spare_threshold),
        raw: Some(u64::from(smart.available_spare)),
        unit: AttributeUnit::Percent,
        status: spare_status,
    });

    let life = smart.life_percent();
    let life_status = if smart.percentage_used >= 100 {
        HealthStatus::Bad
    } else if smart.percentage_used >= 90 {
        HealthStatus::Caution
    } else {
        HealthStatus::Good
    };
    attributes.push(SmartAttribute {
        id: "0x05".into(),
        name: "Percentage used".into(),
        value: Some(smart.percentage_used),
        worst: None,
        threshold: None,
        raw: Some(u64::from(smart.percentage_used)),
        unit: AttributeUnit::Percent,
        status: life_status,
    });

    let media_status = if smart.media_errors == 0 {
        HealthStatus::Good
    } else {
        HealthStatus::Caution
    };
    attributes.push(nvme_attribute(
        "0xA0",
        "Media and data integrity errors",
        u128_to_u64(smart.media_errors),
        AttributeUnit::Count,
        media_status,
    ));
    attributes.push(nvme_attribute(
        "0x80",
        "Power-on hours",
        u128_to_u64(smart.power_on_hours),
        AttributeUnit::Hours,
        HealthStatus::Good,
    ));
    attributes.push(nvme_attribute(
        "0x70",
        "Power cycles",
        u128_to_u64(smart.power_cycles),
        AttributeUnit::Count,
        HealthStatus::Good,
    ));
    attributes.push(nvme_attribute(
        "0x90",
        "Unsafe shutdowns",
        u128_to_u64(smart.unsafe_shutdowns),
        AttributeUnit::Count,
        HealthStatus::Good,
    ));
    attributes.push(nvme_attribute(
        "0x20",
        "Data units read",
        units_to_bytes(smart.data_units_read),
        AttributeUnit::Bytes,
        HealthStatus::Good,
    ));
    attributes.push(nvme_attribute(
        "0x30",
        "Data units written",
        units_to_bytes(smart.data_units_written),
        AttributeUnit::Bytes,
        HealthStatus::Good,
    ));
    attributes.push(nvme_attribute(
        "0xB0",
        "Error information log entries",
        u128_to_u64(smart.error_log_entries),
        AttributeUnit::Count,
        HealthStatus::Unknown,
    ));
    attributes.push(nvme_attribute(
        "0xC0",
        "Warning composite temperature time",
        Some(u64::from(smart.warning_temp_minutes)),
        AttributeUnit::Minutes,
        HealthStatus::Good,
    ));
    attributes.push(nvme_attribute(
        "0xC4",
        "Critical composite temperature time",
        Some(u64::from(smart.critical_temp_minutes)),
        AttributeUnit::Minutes,
        HealthStatus::Good,
    ));

    let status = HealthStatus::worst([
        critical_warning_status,
        temperature_status,
        spare_status,
        life_status,
        media_status,
    ]);

    let _ = life;
    (status, attributes)
}

/// One raw ATA SMART attribute.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AtaAttribute {
    pub id: u8,
    pub flags: u16,
    pub value: u8,
    pub worst: u8,
    pub raw: [u8; 6],
    pub threshold: Option<u8>,
}

impl AtaAttribute {
    pub fn raw_value(&self) -> u64 {
        match self.id {
            // Power-on hours and power-cycle count use the low 32 bits.
            0x09 | 0x0C => {
                u32::from_le_bytes([self.raw[0], self.raw[1], self.raw[2], self.raw[3]]) as u64
            }
            // Temperature attributes put the current temperature in byte 0.
            0xC2 | 0xBE => u64::from(self.raw[0]),
            _ => le48(&self.raw, 0),
        }
    }

    pub fn unit(&self) -> AttributeUnit {
        match self.id {
            0x09 => AttributeUnit::Hours,
            0xC2 | 0xBE => AttributeUnit::Celsius,
            0xF1 | 0xF2 => AttributeUnit::Bytes,
            _ => AttributeUnit::Count,
        }
    }
}

/// Parse SMART READ DATA (512 bytes) and optional SMART READ THRESHOLDS.
pub fn parse_ata_smart(data: &[u8], thresholds: Option<&[u8]>) -> Vec<AtaAttribute> {
    if data.len() < 362 {
        return Vec::new();
    }
    let mut threshold_map = [None; 256];
    if let Some(thresholds) = thresholds {
        if thresholds.len() >= 362 {
            for index in 0..30 {
                let offset = 2 + index * 12;
                let id = thresholds[offset];
                if id != 0 {
                    threshold_map[id as usize] = Some(thresholds[offset + 1]);
                }
            }
        }
    }

    let mut attributes = Vec::new();
    for index in 0..30 {
        let offset = 2 + index * 12;
        let id = data[offset];
        if id == 0 {
            continue;
        }
        let mut raw = [0u8; 6];
        raw.copy_from_slice(&data[offset + 5..offset + 11]);
        attributes.push(AtaAttribute {
            id,
            flags: u16::from_le_bytes([data[offset + 1], data[offset + 2]]),
            value: data[offset + 3],
            worst: data[offset + 4],
            raw,
            threshold: threshold_map[id as usize],
        });
    }
    attributes
}

pub fn ata_attribute_name(id: u8) -> &'static str {
    match id {
        0x01 => "Read error rate",
        0x03 => "Spin-up time",
        0x04 => "Start/stop count",
        0x05 => "Reallocated sectors",
        0x07 => "Seek error rate",
        0x09 => "Power-on hours",
        0x0A => "Spin retry count",
        0x0C => "Power cycle count",
        0xB5 => "Program fail count",
        0xB6 => "Erase fail count",
        0xB7 => "Runtime bad block",
        0xB8 => "End-to-end error",
        0xBB => "Reported uncorrectable errors",
        0xBC => "Command timeout",
        0xBD => "High fly writes",
        0xBE => "Airflow temperature",
        0xBF => "G-sense error rate",
        0xC0 => "Power-off retract count",
        0xC1 => "Load/unload cycle count",
        0xC2 => "Temperature",
        0xC5 => "Current pending sectors",
        0xC6 => "Uncorrectable sectors",
        0xC7 => "UDMA CRC error count",
        0xE6 => "Remaining life",
        0xE7 => "Remaining life",
        0xE9 => "Remaining life",
        0xF0 => "Head flying hours",
        0xF1 => "Total host writes",
        0xF2 => "Total host reads",
        0xFE => "Free-fall sensor",
        _ => "Vendor attribute",
    }
}

fn ata_status(attribute: &AtaAttribute) -> HealthStatus {
    if let Some(threshold) = attribute.threshold {
        if threshold > 0 && attribute.value < threshold {
            return HealthStatus::Bad;
        }
    }
    match attribute.id {
        0xB5..=0xB7 if attribute.raw_value() > 0 => HealthStatus::Bad,
        0x05 | 0x0A | 0xBB | 0xBC | 0xBD | 0xC5 | 0xC6 | 0xC7 if attribute.raw_value() > 0 => {
            HealthStatus::Caution
        }
        0xC2 | 0xBE => {
            let temp = attribute.raw_value() as i16;
            if temp >= 80 {
                HealthStatus::Bad
            } else if temp >= 70 {
                HealthStatus::Caution
            } else {
                HealthStatus::Good
            }
        }
        0xE6 | 0xE7 | 0xE9 => {
            if attribute.value == 0 {
                HealthStatus::Bad
            } else if attribute.value <= 10 {
                HealthStatus::Caution
            } else {
                HealthStatus::Good
            }
        }
        _ => HealthStatus::Unknown,
    }
}

/// Evaluate ATA SMART attributes and build the rows shown in the UI.
pub fn evaluate_ata(attributes: &[AtaAttribute]) -> (HealthStatus, Vec<SmartAttribute>) {
    let rows = attributes
        .iter()
        .map(|attribute| {
            let raw = attribute.raw_value();
            let raw = if matches!(attribute.id, 0xF1 | 0xF2) {
                raw.saturating_mul(512)
            } else {
                raw
            };
            SmartAttribute {
                id: format!("{:02X}", attribute.id),
                name: ata_attribute_name(attribute.id).to_string(),
                value: Some(attribute.value),
                worst: Some(attribute.worst),
                threshold: attribute.threshold,
                raw: Some(raw),
                unit: attribute.unit(),
                status: ata_status(attribute),
            }
        })
        .collect::<Vec<_>>();

    let mut statuses = Vec::new();
    for attribute in attributes {
        let raw = attribute.raw_value();
        match attribute.id {
            0x05 | 0xC5 | 0xC6 | 0xBB if raw > 0 => statuses.push(HealthStatus::Caution),
            0xB5..=0xB7 if raw > 0 => statuses.push(HealthStatus::Bad),
            0xC2 | 0xBE => statuses.push(ata_status(attribute)),
            0xE6 | 0xE7 | 0xE9 => statuses.push(ata_status(attribute)),
            _ => {
                if let Some(threshold) = attribute.threshold {
                    if threshold > 0 && attribute.value < threshold {
                        statuses.push(HealthStatus::Bad);
                    }
                }
            }
        }
    }
    let status = if statuses.is_empty() {
        HealthStatus::Good
    } else {
        HealthStatus::worst(statuses)
    };
    (status, rows)
}

pub fn ata_temperature(attributes: &[AtaAttribute]) -> Option<i16> {
    attributes
        .iter()
        .find(|attribute| matches!(attribute.id, 0xC2 | 0xBE))
        .map(|attribute| attribute.raw_value() as i16)
        .filter(|value| (0..=150).contains(value))
}

pub fn ata_life(attributes: &[AtaAttribute]) -> Option<u8> {
    for id in [0xE7, 0xE6, 0xCA, 0xE9, 0xF1, 0xB1] {
        if let Some(attribute) = attributes.iter().find(|attribute| attribute.id == id) {
            if attribute.value <= 100 {
                return Some(attribute.value);
            }
        }
    }
    None
}

pub fn ata_power_on_hours(attributes: &[AtaAttribute]) -> Option<u64> {
    attributes
        .iter()
        .find(|attribute| attribute.id == 0x09)
        .map(AtaAttribute::raw_value)
}

pub fn ata_power_cycles(attributes: &[AtaAttribute]) -> Option<u64> {
    attributes
        .iter()
        .find(|attribute| attribute.id == 0x0C)
        .map(AtaAttribute::raw_value)
}

pub fn ata_media_errors(attributes: &[AtaAttribute]) -> Option<u64> {
    let ids = [0x05, 0xC5, 0xC6];
    let mut found = false;
    let mut total = 0u64;
    for attribute in attributes {
        if ids.contains(&attribute.id) {
            found = true;
            total = total.saturating_add(attribute.raw_value());
        }
    }
    found.then_some(total)
}

pub fn ata_data_written(attributes: &[AtaAttribute]) -> Option<u64> {
    attributes
        .iter()
        .find(|attribute| attribute.id == 0xF1)
        .map(|attribute| attribute.raw_value().saturating_mul(512))
}

pub fn ata_data_read(attributes: &[AtaAttribute]) -> Option<u64> {
    attributes
        .iter()
        .find(|attribute| attribute.id == 0xF2)
        .map(|attribute| attribute.raw_value().saturating_mul(512))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn nvme_sample() -> [u8; 512] {
        let mut data = [0u8; 512];
        data[0] = 0;
        data[1..3].copy_from_slice(&320u16.to_le_bytes());
        data[3] = 100;
        data[4] = 10;
        data[5] = 6;
        data[32..48].copy_from_slice(&1_000u128.to_le_bytes());
        data[48..64].copy_from_slice(&2_000u128.to_le_bytes());
        data[112..128].copy_from_slice(&321u128.to_le_bytes());
        data[128..144].copy_from_slice(&10_715u128.to_le_bytes());
        data[144..160].copy_from_slice(&12u128.to_le_bytes());
        data[160..176].copy_from_slice(&0u128.to_le_bytes());
        data[176..192].copy_from_slice(&4u128.to_le_bytes());
        data
    }

    #[test]
    fn parses_nvme_health() {
        let smart = parse_nvme_smart(&nvme_sample()).expect("valid log");
        assert_eq!(smart.temperature_c(), Some(47));
        assert_eq!(smart.available_spare, 100);
        assert_eq!(smart.percentage_used, 6);
        assert_eq!(smart.power_on_hours, 10_715);
        assert_eq!(smart.power_cycles, 321);
        assert_eq!(smart.life_percent(), 94);
        assert_eq!(smart.data_units_written, 2_000);
    }

    #[test]
    fn evaluates_nvme_good_and_bad() {
        let smart = parse_nvme_smart(&nvme_sample()).unwrap();
        let (status, rows) = evaluate_nvme(&smart);
        assert_eq!(status, HealthStatus::Good);
        assert!(rows.iter().any(|row| row.name == "Composite temperature"));

        let mut bad = nvme_sample();
        bad[0] = 0x01;
        let (status, _) = evaluate_nvme(&parse_nvme_smart(&bad).unwrap());
        assert_eq!(status, HealthStatus::Bad);

        let mut spare = nvme_sample();
        spare[3] = 5;
        let (status, _) = evaluate_nvme(&parse_nvme_smart(&spare).unwrap());
        assert_eq!(status, HealthStatus::Bad);

        let mut used = nvme_sample();
        used[5] = 95;
        let (status, _) = evaluate_nvme(&parse_nvme_smart(&used).unwrap());
        assert_eq!(status, HealthStatus::Caution);
    }

    fn ata_sample(attributes: &[(u8, u8, u8, [u8; 6])]) -> [u8; 512] {
        let mut data = [0u8; 512];
        data[0..2].copy_from_slice(&0x000Au16.to_le_bytes());
        for (index, (id, value, worst, raw)) in attributes.iter().enumerate() {
            let offset = 2 + index * 12;
            data[offset] = *id;
            data[offset + 3] = *value;
            data[offset + 4] = *worst;
            data[offset + 5..offset + 11].copy_from_slice(raw);
        }
        data
    }

    fn raw48(value: u64) -> [u8; 6] {
        let mut raw = [0u8; 6];
        for (index, byte) in raw.iter_mut().enumerate() {
            *byte = ((value >> (index * 8)) & 0xFF) as u8;
        }
        raw
    }

    #[test]
    fn parses_and_evaluates_ata_health() {
        let data = ata_sample(&[
            (0x05, 100, 100, raw48(0)),
            (0x09, 90, 90, raw48(9_089)),
            (0x0C, 97, 97, raw48(3_281)),
            (0xC2, 28, 55, [28, 0, 0, 0, 11, 0]),
            (0xC5, 100, 100, raw48(0)),
            (0xC6, 100, 100, raw48(0)),
            (0xE7, 92, 92, raw48(0)),
        ]);
        let attributes = parse_ata_smart(&data, None);
        assert_eq!(attributes.len(), 7);
        let (status, rows) = evaluate_ata(&attributes);
        assert_eq!(status, HealthStatus::Good);
        assert_eq!(ata_power_on_hours(&attributes), Some(9_089));
        assert_eq!(ata_power_cycles(&attributes), Some(3_281));
        assert_eq!(ata_temperature(&attributes), Some(28));
        assert_eq!(ata_life(&attributes), Some(92));
        assert!(rows.iter().any(|row| row.id == "05"));
    }

    #[test]
    fn warns_on_ata_reallocated_and_pending() {
        let data = ata_sample(&[
            (0x05, 100, 100, raw48(2)),
            (0xC5, 100, 100, raw48(1)),
            (0xC6, 100, 100, raw48(0)),
            (0xC7, 200, 200, raw48(9)),
        ]);
        let attributes = parse_ata_smart(&data, None);
        let (status, _) = evaluate_ata(&attributes);
        assert_eq!(status, HealthStatus::Caution);
        assert_eq!(ata_media_errors(&attributes), Some(3));
    }

    #[test]
    fn reads_ata_thresholds() {
        let mut thresholds = [0u8; 512];
        thresholds[2] = 0x05;
        thresholds[3] = 10;
        let data = ata_sample(&[(0x05, 8, 8, raw48(0))]);
        let attributes = parse_ata_smart(&data, Some(&thresholds));
        assert_eq!(attributes[0].threshold, Some(10));
        let (status, _) = evaluate_ata(&attributes);
        assert_eq!(status, HealthStatus::Bad);
    }

    #[test]
    fn command_timeouts_and_crc_do_not_fail_the_drive() {
        let data = ata_sample(&[(0xBC, 100, 100, raw48(4)), (0xC7, 200, 200, raw48(9))]);
        let attributes = parse_ata_smart(&data, None);
        let (status, rows) = evaluate_ata(&attributes);
        assert_eq!(status, HealthStatus::Good);
        assert!(rows.iter().any(|row| row.status == HealthStatus::Caution));
    }
}
