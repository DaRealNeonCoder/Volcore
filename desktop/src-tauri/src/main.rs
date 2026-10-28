#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::collections::{hash_map::DefaultHasher, HashMap};
use std::hash::{Hash, Hasher};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use sysinfo::{System, DiskExt, NetworkExt, CpuExt, ComponentExt, GpuExt};
use tauri::{AppHandle, Manager, State};

#[derive(Debug, Serialize)]
struct NativeStatus {
    provider: &'static str,
    hardware_metrics: &'static str,
    backend: &'static str,
}

#[tauri::command]
fn native_status() -> NativeStatus {
    NativeStatus {
        provider: "demo",
        hardware_metrics: "phase-2",
        backend: "not-configured",
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
struct HardwareInfo {
    cpu_name: String,
    cpu_cores: usize,
    ram_total_gb: f64,
    gpu_name: String,
    gpu_memory_gb: Option<f64>,
    storage_total_gb: f64,
    os: String,
}

fn collect_hardware_info() -> HardwareInfo {
    let mut sys = System::new_all();
    sys.refresh_all();
    std::thread::sleep(std::time::Duration::from_millis(200));
    sys.refresh_cpu_all();
    sys.refresh_memory();
    sys.refresh_gpu_list();
    sys.refresh_disks_list();

    // CPU info
    let cpu_name = sys.cpus().first()
        .map(|c| c.brand().to_string())
        .unwrap_or_else(|| "Unknown CPU".to_string());
    let cpu_cores = sys.cpus().len();

    // RAM info (in GB)
    let ram_total_gb = sys.total_memory() as f64 / 1024.0 / 1024.0 / 1024.0;

    // GPU info
    let gpu_name = sys.gpus().first()
        .map(|g| g.name().to_string())
        .unwrap_or_else(|| "No GPU detected".to_string());
    let gpu_memory_gb = sys.gpus().first()
        .map(|g| g.memory_total() as f64 / 1024.0 / 1024.0 / 1024.0);

    // Storage info (sum of all disks in GB)
    let storage_total_gb: f64 = sys.disks().iter()
        .map(|d| d.total_space() as f64 / 1024.0 / 1024.0 / 1024.0)
        .sum();

    // OS info
    let os = System::name().unwrap_or_else(|| "Unknown".to_string());
    let os_version = System::os_version().unwrap_or_else(|| "".to_string());
    let os_full = if os_version.is_empty() { os } else { format!("{} {}", os, os_version) };

    HardwareInfo {
        cpu_name,
        cpu_cores,
        ram_total_gb,
        gpu_name,
        gpu_memory_gb,
        storage_total_gb,
        os: os_full,
    }
}

#[tauri::command]
fn detect_hardware() -> HardwareInfo {
    collect_hardware_info()
}

#[tauri::command]
fn reverify_hardware() -> HardwareInfo {
    collect_hardware_info()
}

#[derive(Debug, Serialize, Deserialize)]
struct HardwareFingerprint {
    fingerprint: String,
    hardware: HardwareInfo,
}

fn compute_fingerprint(info: &HardwareInfo) -> String {
    let mut hasher = DefaultHasher::new();
    info.cpu_name.hash(&mut hasher);
    info.cpu_cores.hash(&mut hasher);
    (info.ram_total_gb as u64).hash(&mut hasher);
    info.gpu_name.hash(&mut hasher);
    (info.gpu_memory_gb.unwrap_or(0.0) as u64).hash(&mut hasher);
    (info.storage_total_gb as u64).hash(&mut hasher);
    info.os.hash(&mut hasher);
    format!("{:x}", hasher.finish())
}

#[tauri::command]
fn get_hardware_fingerprint() -> HardwareFingerprint {
    let hardware = collect_hardware_info();
    let fingerprint = compute_fingerprint(&hardware);
    HardwareFingerprint { fingerprint, hardware }
}

// Job Management
#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "lowercase")]
enum JobStatus {
    Pending,
    Running,
    Completed,
    Failed,
    Cancelled,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
struct Job {
    id: String,
    name: String,
    script: String,
    status: JobStatus,
    created_at: u64,
    started_at: Option<u64>,
    completed_at: Option<u64>,
    stdout: String,
    stderr: String,
    exit_code: Option<i32>,
    gpu_enabled: bool,
    cpu_limit: u32,
    memory_limit_mb: u32,
    payout_amount: f64,
    billed_amount: f64,
}

struct JobManager {
    jobs: Arc<Mutex<HashMap<String, Job>>>,
}

impl JobManager {
    fn new() -> Self {
        Self {
            jobs: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    fn generate_job_id() -> String {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis();
        format!("job_{:x}", now)
    }

    fn create_job(&self, name: String, script: String, gpu_enabled: bool, cpu_limit: u32, memory_limit_mb: u32, payout_amount: f64) -> Job {
        let job = Job {
            id: Self::generate_job_id(),
            name,
            script,
            status: JobStatus::Pending,
            created_at: SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs(),
            started_at: None,
            completed_at: None,
            stdout: String::new(),
            stderr: String::new(),
            exit_code: None,
            gpu_enabled,
            cpu_limit,
            memory_limit_mb,
            payout_amount,
            billed_amount: 0.0,
        };
        self.jobs.lock().unwrap().insert(job.id.clone(), job.clone());
        job
    }

    fn get_job(&self, id: &str) -> Option<Job> {
        self.jobs.lock().unwrap().get(id).cloned()
    }

    fn list_jobs(&self) -> Vec<Job> {
        self.jobs.lock().unwrap().values().cloned().collect()
    }

    fn update_job<F>(&self, id: &str, f: F) -> Option<Job>
    where
        F: FnOnce(&mut Job),
    {
        let mut jobs = self.jobs.lock().unwrap();
        if let Some(job) = jobs.get_mut(id) {
            f(job);
            Some(job.clone())
        } else {
            None
        }
    }

    fn start_job_execution(&self, job_id: String, app_handle: AppHandle) {
        let jobs = self.jobs.clone();
        thread::spawn(move || {
            // Update job status to running
            {
                let mut jobs_lock = jobs.lock().unwrap();
                if let Some(job) = jobs_lock.get_mut(&job_id) {
                    job.status = JobStatus::Running;
                    job.started_at = Some(SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs());
                }
            }

            // Get the job script
            let (script, gpu_enabled) = {
                let jobs_lock = jobs.lock().unwrap();
                let job = jobs_lock.get(&job_id).cloned();
                match job {
                    Some(j) => (j.script, j.gpu_enabled),
                    None => return,
                }
            };

            // Create a temporary Python file
            let temp_dir = std::env::temp_dir();
            let script_path = temp_dir.join(format!("{}.py", job_id));
            if let Err(e) = std::fs::write(&script_path, &script) {
                Self::finish_job(&jobs, &job_id, JobStatus::Failed, Some(-1), String::new(), format!("Failed to write script: {}", e));
                return;
            }

            // Build the Python command
            let mut cmd = Command::new("python");
            cmd.arg(&script_path);

            // Set environment variables for GPU if enabled
            if gpu_enabled {
                cmd.env("CUDA_VISIBLE_DEVICES", "0");
            }

            // Set resource limits (basic - would need more sophisticated handling for production)
            cmd.stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());

            // Execute the command
            let mut child = match cmd.spawn() {
                Ok(c) => c,
                Err(e) => {
                    Self::finish_job(&jobs, &job_id, JobStatus::Failed, Some(-1), String::new(), format!("Failed to start process: {}", e));
                    let _ = std::fs::remove_file(&script_path);
                    return;
                }
            };

            // Read stdout and stderr
            let stdout = child.stdout.take();
            let stderr = child.stderr.take();

            let stdout_clone = stdout.map(|s| std::io::read_to_string(s).unwrap_or_default());
            let stderr_clone = stderr.map(|s| std::io::read_to_string(s).unwrap_or_default());

            let output = child.wait_with_output().ok();
            let exit_code = output.as_ref().map(|o| o.status.code().unwrap_or(-1));

            let stdout_str = stdout_clone.unwrap_or_default();
            let stderr_str = stderr_clone.unwrap_or_default();

            // Determine final status
            let status = match exit_code {
                Some(0) => JobStatus::Completed,
                _ => JobStatus::Failed,
            };

            // Calculate billed amount based on execution time
            let billed_amount = {
                let jobs_lock = jobs.lock().unwrap();
                if let Some(job) = jobs_lock.get(&job_id) {
                    if let Some(started) = job.started_at {
                        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs();
                        let duration_hours = (now - started) as f64 / 3600.0;
                        // Simple billing: $0.50 per hour for GPU jobs, $0.10 per hour for CPU jobs
                        if job.gpu_enabled {
                            duration_hours * 0.50
                        } else {
                            duration_hours * 0.10
                        }
                    } else {
                        0.0
                    }
                } else {
                    0.0
                }
            };

            Self::finish_job(&jobs, &job_id, status, exit_code, stdout_str, stderr_str);

            // Update billed amount
            {
                let mut jobs_lock = jobs.lock().unwrap();
                if let Some(job) = jobs_lock.get_mut(&job_id) {
                    job.billed_amount = billed_amount;
                }
            }

            // Clean up temp file
            let _ = std::fs::remove_file(&script_path);
        });
    }

    fn finish_job(jobs: &Arc<Mutex<HashMap<String, Job>>>, job_id: &str, status: JobStatus, exit_code: Option<i32>, stdout: String, stderr: String) {
        let mut jobs_lock = jobs.lock().unwrap();
        if let Some(job) = jobs_lock.get_mut(job_id) {
            job.status = status;
            job.completed_at = Some(SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs());
            job.exit_code = exit_code;
            job.stdout = stdout;
            job.stderr = stderr;
        }
    }
}

#[tauri::command]
fn create_job(
    job_manager: State<'_, JobManager>,
    name: String,
    script: String,
    gpu_enabled: bool,
    cpu_limit: u32,
    memory_limit_mb: u32,
    payout_amount: f64,
) -> Job {
    job_manager.create_job(name, script, gpu_enabled, cpu_limit, memory_limit_mb, payout_amount)
}

#[tauri::command]
fn start_job(job_manager: State<'_, JobManager>, app_handle: AppHandle, job_id: String) -> Result<Job, String> {
    if let Some(job) = job_manager.get_job(&job_id) {
        if job.status == JobStatus::Pending {
            job_manager.start_job_execution(job_id.clone(), app_handle);
            Ok(job)
        } else {
            Err("Job is not in pending state".to_string())
        }
    } else {
        Err("Job not found".to_string())
    }
}

#[tauri::command]
fn stop_job(job_manager: State<'_, JobManager>, job_id: String) -> Result<Job, String> {
    job_manager.update_job(&job_id, |job| {
        if job.status == JobStatus::Running {
            job.status = JobStatus::Cancelled;
            job.completed_at = Some(SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs());
        }
    }).ok_or("Job not found or not running".to_string())
}

#[tauri::command]
fn get_job_status(job_manager: State<'_, JobManager>, job_id: String) -> Result<Job, String> {
    job_manager.get_job(&job_id).ok_or("Job not found".to_string())
}

#[tauri::command]
fn list_jobs(job_manager: State<'_, JobManager>) -> Vec<Job> {
    job_manager.list_jobs()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::default().build())
        .manage(JobManager::new())
        .invoke_handler(tauri::generate_handler![
            native_status,
            detect_hardware,
            reverify_hardware,
            get_hardware_fingerprint,
            create_job,
            start_job,
            stop_job,
            get_job_status,
            list_jobs
        ])
        .run(tauri::generate_context!())
        .expect("error while running Volcore Host");
}

fn main() {
    run();
}
