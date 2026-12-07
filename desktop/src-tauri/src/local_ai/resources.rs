//! Live host memory, quota-aware volume free space, read probes, and drive health telemetry.
//! Kept separate from `hardware.rs` so changing free space or RAM pressure never alters the host fingerprint.

use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;
use sysinfo::{Disks, Pid, ProcessesToUpdate, System};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveHealth {
    pub available: bool,
    pub status_label: String,
    pub temperature_c: Option<u32>,
    pub wear_percent: Option<u32>,
    pub read_errors: Option<u64>,
    pub write_errors: Option<u64>,
    pub media_errors: Option<u64>,
    pub critical_warning: bool,
}

impl Default for DriveHealth {
    fn default() -> Self {
        Self {
            available: false,
            status_label: "Drive health unavailable".into(),
            temperature_c: None,
            wear_percent: None,
            read_errors: None,
            write_errors: None,
            media_errors: None,
            critical_warning: false,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VolumeInfo {
    pub path: String,
    pub mount_point: String,
    pub total_bytes: u64,
    pub free_bytes_available: u64,
    pub recommended_floor_bytes: u64,
    pub health: DriveHealth,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostResources {
    pub ram_total_mib: u64,
    pub ram_available_mib: u64,
    pub commit_total_mib: Option<u64>,
    pub commit_limit_mib: Option<u64>,
    pub cpu_threads: usize,
    pub model_volume: VolumeInfo,
    pub cache_volume: Option<VolumeInfo>,
    pub share_physical_device: Option<bool>,
    pub sampled_at_ms: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadProbeResult {
    pub bytes_read: u64,
    pub elapsed_ms: u64,
    pub read_mib_per_sec: f64,
    pub cancelled: bool,
}

pub fn recommended_volume_floor_bytes(total_bytes: u64) -> u64 {
    let eight_gib = 8u64 * 1024 * 1024 * 1024;
    let ten_percent = total_bytes / 10;
    eight_gib.max(ten_percent)
}

/// Heuristic for integrated / unified-memory GPUs whose "VRAM" is carved from system RAM.
pub fn is_shared_memory_gpu(device_name: &str) -> bool {
    let lower = device_name.to_ascii_lowercase();
    lower.contains("radeon(tm) graphics")
        || lower.contains("radeon graphics")
        || lower.contains("intel(r) uhd")
        || lower.contains("intel(r) iris")
        || lower.contains("intel(r) hd graphics")
        || lower.contains("apple m")
        || lower.contains("integrated")
}

#[cfg(windows)]
pub fn commit_info_mib() -> Option<(u64, u64)> {
    #[repr(C)]
    #[allow(non_snake_case)]
    struct PerformanceInformation {
        cb: u32,
        commit_total: usize,
        commit_limit: usize,
        commit_peak: usize,
        physical_total: usize,
        physical_available: usize,
        system_cache: usize,
        kernel_total: usize,
        kernel_paged: usize,
        kernel_nonpaged: usize,
        page_size: usize,
        handle_count: u32,
        process_count: u32,
        thread_count: u32,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn K32GetPerformanceInfo(pPerformanceInformation: *mut PerformanceInformation, cb: u32) -> i32;
    }

    let mut info = PerformanceInformation {
        cb: std::mem::size_of::<PerformanceInformation>() as u32,
        commit_total: 0,
        commit_limit: 0,
        commit_peak: 0,
        physical_total: 0,
        physical_available: 0,
        system_cache: 0,
        kernel_total: 0,
        kernel_paged: 0,
        kernel_nonpaged: 0,
        page_size: 0,
        handle_count: 0,
        process_count: 0,
        thread_count: 0,
    };
    // SAFETY: `info` is a stack-allocated PERFORMANCE_INFORMATION with `cb` initialized to its exact size.
    if unsafe { K32GetPerformanceInfo(&mut info, info.cb) } == 0 {
        return None;
    }
    let page = info.page_size as u64;
    let total_mib = (info.commit_total as u64).saturating_mul(page) >> 20;
    let limit_mib = (info.commit_limit as u64).saturating_mul(page) >> 20;
    Some((total_mib, limit_mib))
}

#[cfg(not(windows))]
pub fn commit_info_mib() -> Option<(u64, u64)> {
    None
}

/// Quota-aware free bytes available to the current user and total volume bytes.
#[cfg(windows)]
pub fn volume_space_for_path(path: &Path) -> Option<(u64, u64)> {
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "kernel32")]
    extern "system" {
        fn GetDiskFreeSpaceExW(
            lpDirectoryName: *const u16,
            lpFreeBytesAvailableToCaller: *mut u64,
            lpTotalNumberOfBytes: *mut u64,
            lpTotalNumberOfFreeBytes: *mut u64,
        ) -> i32;
    }

    // Walk up until an existing directory is found (for not-yet-created subdirectories).
    let mut probe = path;
    while !probe.exists() {
        probe = probe.parent()?;
    }
    let mut wide: Vec<u16> = probe.as_os_str().encode_wide().collect();
    wide.push(0);

    let mut free_avail = 0u64;
    let mut total_bytes = 0u64;
    let mut total_free = 0u64;
    // SAFETY: `wide` is a valid NUL-terminated UTF-16 path and the three u64 out-pointers are valid.
    let ok = unsafe {
        GetDiskFreeSpaceExW(
            wide.as_ptr(),
            &mut free_avail,
            &mut total_bytes,
            &mut total_free,
        )
    };
    if ok == 0 {
        return None;
    }
    Some((free_avail, total_bytes))
}

#[cfg(not(windows))]
pub fn volume_space_for_path(path: &Path) -> Option<(u64, u64)> {
    let disks = Disks::new_with_refreshed_list();
    let best = disks
        .iter()
        .filter(|d| path.starts_with(d.mount_point()))
        .max_by_key(|d| d.mount_point().as_os_str().len())?;
    Some((best.available_space(), best.total_space()))
}

pub fn mount_point_for_path(path: &Path) -> String {
    let disks = Disks::new_with_refreshed_list();
    let canonical = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    disks
        .iter()
        .filter(|d| {
            let mp = d.mount_point().to_string_lossy().to_ascii_lowercase();
            let target = canonical.to_string_lossy().to_ascii_lowercase();
            // Strip \\?\ prefix on Windows if present
            let target_clean = target.strip_prefix(r"\\?\").unwrap_or(&target);
            target_clean.starts_with(&mp)
        })
        .max_by_key(|d| d.mount_point().as_os_str().len())
        .map(|d| d.mount_point().to_string_lossy().into_owned())
        .unwrap_or_else(|| {
            path.components()
                .next()
                .map(|c| c.as_os_str().to_string_lossy().into_owned())
                .unwrap_or_default()
        })
}

pub fn volume_info(path: &Path) -> VolumeInfo {
    let (free_bytes_available, total_bytes) = volume_space_for_path(path).unwrap_or((0, 0));
    let mount_point = mount_point_for_path(path);
    VolumeInfo {
        path: path.to_string_lossy().into_owned(),
        mount_point,
        total_bytes,
        free_bytes_available,
        recommended_floor_bytes: recommended_volume_floor_bytes(total_bytes),
        health: DriveHealth::default(),
    }
}

#[cfg(windows)]
fn physical_disk_number(mount_point: &str) -> Option<u32> {
    use std::os::windows::ffi::OsStrExt;
    const FILE_SHARE_READ: u32 = 1;
    const FILE_SHARE_WRITE: u32 = 2;
    const OPEN_EXISTING: u32 = 3;
    const IOCTL_STORAGE_GET_DEVICE_NUMBER: u32 = 0x002D_1080;
    const INVALID_HANDLE_VALUE: isize = -1;

    #[repr(C)]
    struct StorageDeviceNumber {
        device_type: u32,
        device_number: u32,
        partition_number: u32,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateFileW(
            lpFileName: *const u16,
            dwDesiredAccess: u32,
            dwShareMode: u32,
            lpSecurityAttributes: *const std::ffi::c_void,
            dwCreationDisposition: u32,
            dwFlagsAndAttributes: u32,
            hTemplateFile: isize,
        ) -> isize;
        fn DeviceIoControl(
            hDevice: isize,
            dwIoControlCode: u32,
            lpInBuffer: *const std::ffi::c_void,
            nInBufferSize: u32,
            lpOutBuffer: *mut std::ffi::c_void,
            nOutBufferSize: u32,
            lpBytesReturned: *mut u32,
            lpOverlapped: *mut std::ffi::c_void,
        ) -> i32;
        fn CloseHandle(hObject: isize) -> i32;
    }

    let letter = mount_point.chars().next().filter(|c| c.is_ascii_alphabetic())?;
    let dev_path = format!(r"\\.\{}:", letter.to_ascii_uppercase());
    let mut wide: Vec<u16> = std::ffi::OsStr::new(&dev_path).encode_wide().collect();
    wide.push(0);
    // SAFETY: `wide` is NUL-terminated UTF-16 and desired access is 0 (metadata query only).
    let handle = unsafe {
        CreateFileW(
            wide.as_ptr(),
            0,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            std::ptr::null(),
            OPEN_EXISTING,
            0,
            0,
        )
    };
    if handle == INVALID_HANDLE_VALUE {
        return None;
    }
    let mut sdn = StorageDeviceNumber {
        device_type: 0,
        device_number: 0,
        partition_number: 0,
    };
    let mut returned = 0u32;
    // SAFETY: `sdn` is valid and sized to `StorageDeviceNumber`, and `handle` is open.
    let ok = unsafe {
        DeviceIoControl(
            handle,
            IOCTL_STORAGE_GET_DEVICE_NUMBER,
            std::ptr::null(),
            0,
            (&mut sdn as *mut StorageDeviceNumber).cast(),
            std::mem::size_of::<StorageDeviceNumber>() as u32,
            &mut returned,
            std::ptr::null_mut(),
        )
    };
    unsafe { CloseHandle(handle) };
    (ok != 0).then_some(sdn.device_number)
}

#[cfg(not(windows))]
fn physical_disk_number(_mount_point: &str) -> Option<u32> {
    None
}

pub fn snapshot(model_dir: &Path, cache_dir: Option<&Path>) -> HostResources {
    let mut sys = System::new();
    sys.refresh_memory();
    let ram_total_mib = sys.total_memory() >> 20;
    let ram_available_mib = sys.available_memory() >> 20;
    let cpu_threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);
    let (commit_total_mib, commit_limit_mib) = match commit_info_mib() {
        Some((t, l)) => (Some(t), Some(l)),
        None => (None, None),
    };
    let model_volume = volume_info(model_dir);
    let cache_volume = cache_dir.map(volume_info);
    let share_physical_device = cache_volume.as_ref().map(|cv| {
        if let (Some(a), Some(b)) = (
            physical_disk_number(&model_volume.mount_point),
            physical_disk_number(&cv.mount_point),
        ) {
            return a == b;
        }
        !model_volume.mount_point.is_empty()
            && model_volume
                .mount_point
                .eq_ignore_ascii_case(&cv.mount_point)
    });
    let sampled_at_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    HostResources {
        ram_total_mib,
        ram_available_mib,
        commit_total_mib,
        commit_limit_mib,
        cpu_threads,
        model_volume,
        cache_volume,
        share_physical_device,
        sampled_at_ms,
    }
}

/// Returns `(working_set_bytes, virtual_bytes)` for a running child PID, if visible.
pub fn child_memory_bytes(pid: u32) -> Option<(u64, u64)> {
    let mut sys = System::new();
    let sys_pid = Pid::from_u32(pid);
    sys.refresh_processes(ProcessesToUpdate::Some(&[sys_pid]), true);
    let proc = sys.process(sys_pid)?;
    Some((proc.memory(), proc.virtual_memory()))
}

/// Bounded, cancellable sequential read probe on an existing model file.
pub fn run_read_probe(
    path: &Path,
    max_bytes: u64,
    max_ms: u64,
    cancel: &AtomicBool,
) -> Result<ReadProbeResult, String> {
    use std::io::Read;
    let mut file = std::fs::File::open(path).map_err(|e| format!("Cannot open model for read probe: {e}"))?;
    let mut buf = vec![0u8; 1024 * 1024]; // 1 MiB chunks
    let mut total_read = 0u64;
    let start = Instant::now();

    while total_read < max_bytes {
        if cancel.load(Ordering::Relaxed) {
            let elapsed_ms = start.elapsed().as_millis().max(1) as u64;
            let mib_s = (total_read as f64 / 1_048_576.0) / (elapsed_ms as f64 / 1000.0);
            return Ok(ReadProbeResult {
                bytes_read: total_read,
                elapsed_ms,
                read_mib_per_sec: mib_s,
                cancelled: true,
            });
        }
        if start.elapsed().as_millis() as u64 >= max_ms && total_read > 0 {
            break;
        }
        let to_read = (max_bytes - total_read).min(buf.len() as u64) as usize;
        let n = file
            .read(&mut buf[..to_read])
            .map_err(|e| format!("Read probe error: {e}"))?;
        if n == 0 {
            break;
        }
        total_read += n as u64;
    }

    let elapsed_ms = start.elapsed().as_millis().max(1) as u64;
    let mib_s = (total_read as f64 / 1_048_576.0) / (elapsed_ms as f64 / 1000.0);
    Ok(ReadProbeResult {
        bytes_read: total_read,
        elapsed_ms,
        read_mib_per_sec: mib_s,
        cancelled: false,
    })
}

/// Best-effort Windows storage reliability counter query (no elevation required when supported,
/// returns "Drive health unavailable" gracefully if unsupported or denied).
#[cfg(windows)]
pub fn query_drive_health_best_effort(mount_point: &str) -> DriveHealth {
    let letter = mount_point
        .chars()
        .next()
        .filter(|c| c.is_ascii_alphabetic());
    let Some(drive_letter) = letter else {
        return DriveHealth::default();
    };
    let script = format!(
        "$p = Get-Partition -DriveLetter '{}' -ErrorAction SilentlyContinue | Select-Object -First 1; \
         if ($p) {{ $d = Get-PhysicalDisk | Where-Object {{ $_.DeviceId -eq $p.DiskNumber }} | Select-Object -First 1; \
         if ($d) {{ $r = $d | Get-StorageReliabilityCounter -ErrorAction SilentlyContinue; \
         if ($r) {{ [PSCustomObject]@{{ Health=$d.HealthStatus; Temp=$r.Temperature; Wear=$r.Wear; ReadErr=$r.ReadErrorsTotal; WriteErr=$r.WriteErrorsTotal }} | ConvertTo-Json -Compress }} }} }}",
        drive_letter
    );
    use std::os::windows::process::CommandExt;
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .creation_flags(0x0800_0000)
        .output();
    let Ok(out) = out else {
        return DriveHealth::default();
    };
    if !out.status.success() {
        return DriveHealth::default();
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return DriveHealth::default();
    }
    let Ok(v) = serde_json::from_str::<serde_json::Value>(trimmed) else {
        return DriveHealth::default();
    };
    let health_str = v["Health"].as_str().unwrap_or("Unknown");
    let critical = !health_str.eq_ignore_ascii_case("Healthy") && !health_str.eq_ignore_ascii_case("Unknown");
    DriveHealth {
        available: true,
        status_label: health_str.to_string(),
        temperature_c: v["Temp"].as_u64().and_then(|n| u32::try_from(n).ok()),
        wear_percent: v["Wear"].as_u64().and_then(|n| u32::try_from(n).ok()),
        read_errors: v["ReadErr"].as_u64(),
        write_errors: v["WriteErr"].as_u64(),
        media_errors: None,
        critical_warning: critical,
    }
}

#[cfg(not(windows))]
pub fn query_drive_health_best_effort(_mount_point: &str) -> DriveHealth {
    DriveHealth::default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_memory_gpu_detection_works() {
        assert!(is_shared_memory_gpu("AMD Radeon(TM) Graphics"));
        assert!(is_shared_memory_gpu("Intel(R) UHD Graphics 770"));
        assert!(!is_shared_memory_gpu("NVIDIA GeForce RTX 3050 Laptop GPU"));
    }

    #[test]
    fn volume_floor_respects_8gib_and_10_percent() {
        let gib = 1024 * 1024 * 1024;
        assert_eq!(recommended_volume_floor_bytes(64 * gib), 8 * gib);
        assert_eq!(recommended_volume_floor_bytes(120 * gib), 12 * gib);
    }

    #[test]
    fn snapshot_and_read_probe_work_on_host() {
        let dir = std::env::temp_dir();
        let snap = snapshot(&dir, None);
        assert!(snap.ram_total_mib > 0);
        assert!(snap.model_volume.total_bytes > 0);

        let probe_file = dir.join(format!("volcore-probe-{}.bin", uuid::Uuid::new_v4()));
        std::fs::write(&probe_file, vec![0xABu8; 2 * 1024 * 1024]).unwrap();
        let cancel = AtomicBool::new(false);
        let res = run_read_probe(&probe_file, 2 * 1024 * 1024, 5000, &cancel).unwrap();
        assert_eq!(res.bytes_read, 2 * 1024 * 1024);
        assert!(!res.cancelled);
        let _ = std::fs::remove_file(&probe_file);
    }
}
