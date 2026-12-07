//! Live host metrics for the provider dashboard.
//!
//! Host figures are measured: CPU, memory, disk and network come from sysinfo,
//! and the GPU comes from nvidia-smi. Volcore's own share is the allocation of
//! the running job, not a measurement. WSL2 runs every distro in one shared VM,
//! so Windows cannot separate Volcore's CPU and memory from the other distros
//! (Salad, Docker, ...). While a GPU job runs, the GPU figure is the whole GPU,
//! because the driver does not split utilisation per job.

use serde::Serialize;
use std::process::Command;
use std::sync::Mutex;
use std::time::Instant;
use sysinfo::{Components, Disks, Networks, System};

/// What a running job is allowed to use (from its signed manifest).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Allocation {
    pub cpus_milli: u32,
    pub memory_mb: u32,
    pub gpu: bool,
}

/// One row of `nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GpuReading {
    pub util: f32,
    pub mem_used_mib: f32,
    pub mem_total_mib: f32,
    pub temp: Option<f32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HostMetrics {
    pub cpu_total: f32,
    pub cpu_volcore: f32,
    pub ram_total: f32,
    pub ram_volcore: f32,
    pub gpu_total: Option<f32>,
    pub gpu_volcore: Option<f32>,
    pub gpu_memory: Option<f32>,
    /// Share of the non-removable disks in use, in percent.
    pub disk: f32,
    /// Network traffic since the last sample, in megabits per second.
    pub network: f32,
    pub gpu_temp: Option<f32>,
    pub cpu_temp: Option<f32>,
}

pub struct Sampler {
    system: Mutex<System>,
    networks: Mutex<(Networks, Instant)>,
}

impl Sampler {
    pub fn new() -> Self {
        let mut system = System::new();
        // The first CPU refresh only starts the baseline; later samples are accurate.
        system.refresh_cpu_usage();
        system.refresh_memory();
        Self {
            system: Mutex::new(system),
            networks: Mutex::new((Networks::new_with_refreshed_list(), Instant::now())),
        }
    }

    /// Takes one sample. Blocking (runs nvidia-smi), so call it off the UI thread.
    pub fn sample(&self, running: &[Allocation]) -> HostMetrics {
        let (cpu_total, cores, ram_total, ram_used) = {
            let mut sys = self.system.lock().unwrap_or_else(|p| p.into_inner());
            sys.refresh_cpu_usage();
            sys.refresh_memory();
            (sys.global_cpu_usage(), sys.cpus().len().max(1), sys.total_memory(), sys.used_memory())
        };

        let network = {
            let mut guard = self.networks.lock().unwrap_or_else(|p| p.into_inner());
            let elapsed = guard.1.elapsed().as_secs_f32().max(0.001);
            guard.0.refresh(true);
            let bytes: u64 = guard.0.iter().map(|(_, data)| data.received() + data.transmitted()).sum();
            guard.1 = Instant::now();
            bytes as f32 * 8.0 / 1_000_000.0 / elapsed
        };

        let disk = disk_used_percent();
        let cpu_temp = cpu_temperature();
        let gpu = read_gpu();
        let gpu_util = gpu.map(|g| percent(g.util));
        let (cpu_volcore, ram_volcore, gpu_volcore) =
            volcore_share(running, cores, ram_total, gpu_util);

        HostMetrics {
            cpu_total: round1(percent(cpu_total)),
            cpu_volcore: round1(cpu_volcore),
            ram_total: round1(percent(ratio(ram_used as f32, ram_total as f32))),
            ram_volcore: round1(ram_volcore),
            gpu_total: gpu_util.map(round1),
            gpu_volcore: gpu_volcore.map(round1),
            gpu_memory: gpu.map(|g| round1(percent(ratio(g.mem_used_mib, g.mem_total_mib)))),
            disk: round1(disk),
            network: round1(network),
            gpu_temp: gpu.and_then(|g| g.temp).map(round1),
            cpu_temp: cpu_temp.map(round1),
        }
    }
}

fn round1(value: f32) -> f32 {
    if value.is_finite() { (value * 10.0).round() / 10.0 } else { 0.0 }
}

fn percent(value: f32) -> f32 {
    if value.is_finite() { value.clamp(0.0, 100.0) } else { 0.0 }
}

fn ratio(part: f32, whole: f32) -> f32 {
    if whole > 0.0 { part / whole * 100.0 } else { 0.0 }
}

/// Volcore's share, from the allocations of the running jobs. Returns
/// (cpu %, ram %, gpu %). The GPU is None when the machine has no NVIDIA GPU.
pub fn volcore_share(
    running: &[Allocation],
    cores: usize,
    ram_total_bytes: u64,
    gpu_util: Option<f32>,
) -> (f32, f32, Option<f32>) {
    let cpu_milli: u64 = running.iter().map(|a| a.cpus_milli as u64).sum();
    let cpu = percent(cpu_milli as f32 / 1000.0 / cores.max(1) as f32 * 100.0);

    let mem_bytes: u64 = running.iter().map(|a| a.memory_mb as u64 * 1024 * 1024).sum();
    let ram = percent(ratio(mem_bytes as f32, ram_total_bytes as f32));

    // While a GPU job runs, the driver's figure for the whole GPU is shown.
    let gpu_busy = running.iter().any(|a| a.gpu);
    let gpu = gpu_util.map(|total| if gpu_busy { percent(total) } else { 0.0 });
    (cpu, ram, gpu)
}

/// Parses the first GPU row. Returns None when the output is empty or the
/// utilisation or memory fields are not numbers. Temperature may be missing.
pub fn parse_gpu(csv: &str) -> Option<GpuReading> {
    let line = csv.lines().find(|l| !l.trim().is_empty())?;
    let fields: Vec<&str> = line.split(',').map(str::trim).collect();
    if fields.len() < 4 {
        return None;
    }
    Some(GpuReading {
        util: fields[0].parse().ok()?,
        mem_used_mib: fields[1].parse().ok()?,
        mem_total_mib: fields[2].parse().ok()?,
        temp: fields[3].parse().ok(),
    })
}

fn read_gpu() -> Option<GpuReading> {
    let mut cmd = Command::new("nvidia-smi");
    cmd.args([
        "--query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu",
        "--format=csv,noheader,nounits",
    ]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    parse_gpu(&String::from_utf8_lossy(&out.stdout))
}

/// Used space across non-removable disks, in percent.
fn disk_used_percent() -> f32 {
    let (total, available) = Disks::new_with_refreshed_list()
        .iter()
        .filter(|d| !d.is_removable())
        .fold((0u64, 0u64), |(t, a), d| (t + d.total_space(), a + d.available_space()));
    percent(ratio(total.saturating_sub(available) as f32, total as f32))
}

/// Hottest CPU sensor, if Windows exposes one without admin rights (often none).
fn cpu_temperature() -> Option<f32> {
    Components::new_with_refreshed_list()
        .iter()
        .filter(|c| {
            let label = c.label().to_lowercase();
            label.contains("cpu") || label.contains("core") || label.contains("package")
        })
        .filter_map(|c| c.temperature())
        .fold(None, |hottest: Option<f32>, t| Some(hottest.map_or(t, |h| h.max(t))))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_the_first_gpu_row() {
        let reading = parse_gpu("37, 2048, 8192, 54\n10, 100, 8192, 40\n").unwrap();
        assert_eq!(reading, GpuReading { util: 37.0, mem_used_mib: 2048.0, mem_total_mib: 8192.0, temp: Some(54.0) });
    }

    #[test]
    fn a_missing_temperature_is_none_not_an_error() {
        let reading = parse_gpu("12, 512, 8192, [N/A]").unwrap();
        assert_eq!(reading.util, 12.0);
        assert_eq!(reading.temp, None);
    }

    #[test]
    fn rejects_empty_or_unreadable_output() {
        assert_eq!(parse_gpu(""), None);
        assert_eq!(parse_gpu("   \n"), None);
        assert_eq!(parse_gpu("NVIDIA-SMI has failed"), None);
        assert_eq!(parse_gpu("abc, 1, 2, 3"), None);
    }

    #[test]
    fn idle_machine_shows_no_volcore_share() {
        let (cpu, ram, gpu) = volcore_share(&[], 8, 32 * 1024 * 1024 * 1024, Some(60.0));
        assert_eq!((cpu, ram, gpu), (0.0, 0.0, Some(0.0)));
    }

    #[test]
    fn a_running_job_shows_its_allocation() {
        // 4 of 8 cores and 8 GiB of 32 GiB.
        let job = Allocation { cpus_milli: 4000, memory_mb: 8192, gpu: false };
        let (cpu, ram, gpu) = volcore_share(&[job], 8, 32 * 1024 * 1024 * 1024, Some(60.0));
        assert_eq!(cpu, 50.0);
        assert_eq!(ram, 25.0);
        assert_eq!(gpu, Some(0.0), "a CPU-only job does not show GPU use");
    }

    #[test]
    fn a_gpu_job_shows_the_gpu_and_no_gpu_means_none() {
        let job = Allocation { cpus_milli: 1000, memory_mb: 1024, gpu: true };
        let (_, _, gpu) = volcore_share(&[job], 8, 32 * 1024 * 1024 * 1024, Some(60.0));
        assert_eq!(gpu, Some(60.0));
        let (_, _, none) = volcore_share(&[job], 8, 32 * 1024 * 1024 * 1024, None);
        assert_eq!(none, None);
    }

    #[test]
    fn shares_never_exceed_100_and_zero_totals_do_not_divide() {
        let big = Allocation { cpus_milli: 64_000, memory_mb: 1_000_000, gpu: false };
        let (cpu, ram, _) = volcore_share(&[big], 8, 1024 * 1024 * 1024, None);
        assert_eq!((cpu, ram), (100.0, 100.0));
        // A zero total (unreadable memory) reports 0 rather than dividing by zero.
        let (_, ram_zero, _) = volcore_share(&[big], 8, 0, None);
        assert_eq!(ram_zero, 0.0);
    }

    #[test]
    fn the_live_sampler_reports_numbers_in_range() {
        // Runs against this machine: no admin rights or running job needed.
        let sampler = Sampler::new();
        std::thread::sleep(std::time::Duration::from_millis(300));
        let m = sampler.sample(&[]);
        for v in [m.cpu_total, m.ram_total, m.disk] {
            assert!((0.0..=100.0).contains(&v), "percentage out of range: {v}");
        }
        assert!(m.ram_total > 0.0, "memory use should be above zero");
        assert!(m.network >= 0.0 && m.network.is_finite());
        assert_eq!((m.cpu_volcore, m.ram_volcore), (0.0, 0.0), "no job is running");
    }

    #[test]
    fn serialises_with_the_names_the_frontend_reads() {
        let json = serde_json::to_value(HostMetrics {
            cpu_total: 1.0, cpu_volcore: 2.0, ram_total: 3.0, ram_volcore: 4.0,
            gpu_total: None, gpu_volcore: None, gpu_memory: None, disk: 5.0, network: 6.0,
            gpu_temp: None, cpu_temp: None,
        })
        .unwrap();
        assert_eq!(json["cpuVolcore"], 2.0);
        assert!(json.get("gpuTotal").is_some());
    }
}
