use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::process::Command;
use sysinfo::{Disks, System};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct HardwareInfo {
    pub cpu_name: String,
    pub cpu_cores: usize,
    pub ram_total_gb: f64,
    pub gpu_name: String,
    pub gpu_memory_gb: Option<f64>,
    pub storage_total_gb: f64,
    pub os: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct HardwareFingerprint {
    pub fingerprint: String,
    pub hardware: HardwareInfo,
}

/// sysinfo has no GPU API; nvidia-smi ships with every NVIDIA driver (and is
/// what WSL GPU jobs need anyway).
#[cfg(not(target_os = "macos"))]
fn detect_gpu() -> Option<(String, Option<f64>)> {
    let mut cmd = Command::new("nvidia-smi");
    cmd.args(["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let line = text.lines().next()?;
    let (name, mem_mib) = line.rsplit_once(',')?;
    Some((name.trim().to_string(), Some(mem_mib.trim().parse::<f64>().ok()? / 1024.0)))
}

#[cfg(target_os = "macos")]
fn detect_gpu() -> Option<(String, Option<f64>)> {
    let out = Command::new("/usr/sbin/system_profiler")
        .args(["-json", "SPDisplaysDataType"])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let report: serde_json::Value = serde_json::from_slice(&out.stdout).ok()?;
    let gpu = report.get("SPDisplaysDataType")?.as_array()?.first()?;
    let name = gpu.get("sppci_model").or_else(|| gpu.get("_name"))?.as_str()?;
    // Unified memory has no dedicated VRAM capacity to report here.
    let vram = gpu.get("spdisplays_vram").and_then(|v| v.as_str()).and_then(|text| {
        let (value, units) = text.split_once(' ')?;
        let value = value.parse::<f64>().ok()?;
        match units {
            "GB" => Some(value),
            "MB" => Some(value / 1024.0),
            _ => None,
        }
    });
    Some((name.into(), vram))
}

pub fn collect() -> HardwareInfo {
    let mut sys = System::new_all();
    sys.refresh_all();

    let cpu_name = sys
        .cpus()
        .first()
        .map(|c| c.brand().trim().to_string())
        .unwrap_or_else(|| "Unknown CPU".into());
    let cpu_cores = sys.cpus().len();
    let ram_total_gb = sys.total_memory() as f64 / 1024f64.powi(3);
    // Removable drives (USB sticks, SD cards) come and go; counting them would
    // flag a hardware change every time one is plugged in.
    let storage_total_gb = Disks::new_with_refreshed_list()
        .iter()
        .filter(|d| !d.is_removable())
        .map(|d| d.total_space() as f64 / 1024f64.powi(3))
        .sum();
    let (gpu_name, gpu_memory_gb) = detect_gpu().unwrap_or_else(|| ("No GPU detected".into(), None));
    let os = match (System::name(), System::os_version()) {
        (Some(n), Some(v)) => format!("{n} {v}"),
        (Some(n), None) => n,
        _ => "Unknown".into(),
    };

    HardwareInfo { cpu_name, cpu_cores, ram_total_gb, gpu_name, gpu_memory_gb, storage_total_gb, os }
}

/// Identifies the physical machine. The OS version is deliberately left out:
/// it changes with every Windows feature update, which is not a hardware change.
pub fn fingerprint(info: &HardwareInfo) -> String {
    let canonical = format!(
        "{}|{}|{}|{}|{}|{}",
        info.cpu_name,
        info.cpu_cores,
        info.ram_total_gb as u64,
        info.gpu_name,
        info.gpu_memory_gb.unwrap_or(0.0) as u64,
        info.storage_total_gb as u64,
    );
    Sha256::digest(canonical.as_bytes())[..16].iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> HardwareInfo {
        HardwareInfo {
            cpu_name: "Test CPU".into(),
            cpu_cores: 8,
            ram_total_gb: 32.0,
            gpu_name: "Test GPU".into(),
            gpu_memory_gb: Some(8.0),
            storage_total_gb: 500.0,
            os: "Windows 11 24H2".into(),
        }
    }

    #[test]
    fn os_update_does_not_change_fingerprint() {
        let mut updated = sample();
        updated.os = "Windows 11 25H2".into();
        assert_eq!(fingerprint(&sample()), fingerprint(&updated));
    }

    #[test]
    fn gpu_swap_changes_fingerprint() {
        let mut swapped = sample();
        swapped.gpu_name = "Other GPU".into();
        assert_ne!(fingerprint(&sample()), fingerprint(&swapped));
    }
}
