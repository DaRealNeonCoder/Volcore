mod hardware;
mod idle;
mod metrics;
mod local_ai;
mod salad;

use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};
use base64::{engine::general_purpose::STANDARD, Engine};
use volcore_sandbox::outputs::{self, OutputBundle};
use volcore_sandbox::{wsl, JobGate, JobManifest, NetworkMode, ProviderPolicy, SignedJob, TrustedKeys};

use hardware::{HardwareFingerprint, HardwareInfo};
use salad::{SaladManager, SaladStatus};

/// Public key(s) of the Volcore job signer, baked in at build time.
const JOB_PUBKEYS: Option<&str> = option_env!("VOLCORE_JOB_PUBKEY");
/// SHA-256 of the bundled sandbox image, written by sandbox/build.ps1.
const SANDBOX_SHA256: Option<&str> = option_env!("VOLCORE_SANDBOX_SHA256");
const SANDBOX_RESOURCE: &str = "resources/volcore-sandbox.tar";
const MARKETPLACE_UNAVAILABLE: &str = "Marketplace sharing requires the Windows WSL2 sandbox.";
#[cfg(windows)]
const KEYRING_SERVICE: &str = "Volcore Host";
#[cfg(windows)]
const KEYRING_USER: &str = "provider-credentials";

fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

// --- hardware ----------------------------------------------------------------

#[tauri::command]
async fn detect_hardware() -> HardwareInfo {
    tauri::async_runtime::spawn_blocking(hardware::collect).await.unwrap_or_else(|_| hardware::collect())
}

/// Fresh read of the hardware, used when the owner explicitly re-verifies.
#[tauri::command]
async fn reverify_hardware() -> HardwareFingerprint {
    get_hardware_fingerprint().await
}

#[tauri::command]
async fn get_hardware_fingerprint() -> HardwareFingerprint {
    let hardware = detect_hardware().await;
    HardwareFingerprint { fingerprint: hardware::fingerprint(&hardware), hardware }
}

// --- provider credentials (Windows Credential Manager) -------------------------

#[derive(Serialize, serde::Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ProviderCredentials {
    provider_id: String,
    token: String,
}

#[cfg(windows)]
fn keyring_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|e| e.to_string())
}

fn load_credentials() -> Option<ProviderCredentials> {
    #[cfg(windows)]
    {
        let secret = keyring_entry().ok()?.get_password().ok()?;
        serde_json::from_str(&secret).ok()
    }
    #[cfg(not(windows))]
    None
}

#[tauri::command]
fn get_provider_credentials() -> Option<ProviderCredentials> {
    load_credentials()
}

#[tauri::command]
#[cfg(windows)]
fn save_provider_credentials(provider_id: String, token: String) -> Result<(), String> {
    let valid_id = provider_id.len() <= 64 && provider_id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_');
    let valid_token = (32..=128).contains(&token.len()) && token.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if !valid_id || !valid_token {
        return Err("invalid provider credentials".into());
    }
    let json = serde_json::to_string(&ProviderCredentials { provider_id, token }).map_err(|e| e.to_string())?;
    keyring_entry()?.set_password(&json).map_err(|e| e.to_string())
}

#[tauri::command]
#[cfg(windows)]
fn clear_provider_credentials() -> Result<(), String> {
    match keyring_entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
#[cfg(not(windows))]
fn save_provider_credentials(provider_id: String, token: String) -> Result<(), String> {
    drop((provider_id, token));
    Err(MARKETPLACE_UNAVAILABLE.into())
}

#[tauri::command]
#[cfg(not(windows))]
fn clear_provider_credentials() -> Result<(), String> {
    Ok(())
}

// --- sandbox -------------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SandboxReport {
    wsl_version: Option<String>,
    installed: bool,
    healthy: bool,
    gpu: bool,
    tamper_events: u32,
    problems: Vec<String>,
    error: Option<String>,
    signing_key_configured: bool,
}

fn sandbox_report() -> SandboxReport {
    let mut r = SandboxReport {
        wsl_version: None,
        installed: false,
        healthy: false,
        gpu: false,
        tamper_events: 0,
        problems: vec![],
        error: None,
        signing_key_configured: JOB_PUBKEYS.is_some(),
    };
    if !cfg!(windows) {
        r.error = Some(MARKETPLACE_UNAVAILABLE.into());
        r.signing_key_configured = false;
        return r;
    }
    match wsl::check_wsl() {
        Ok(v) => r.wsl_version = Some(format!("{}.{}.{}", v.0, v.1, v.2)),
        Err(e) => {
            r.error = Some(e.0);
            return r;
        }
    }
    match wsl::distro_installed() {
        Ok(true) => r.installed = true,
        Ok(false) => return r,
        Err(e) => {
            r.error = Some(e.0);
            return r;
        }
    }
    match wsl::status() {
        Ok(s) => {
            r.problems = s.integrity_problems();
            if !s.ready {
                r.problems.push("sandbox has not finished starting".into());
            }
            r.gpu = s.gpu;
            r.tamper_events = s.tamper_events;
            r.healthy = r.problems.is_empty();
        }
        Err(e) => r.error = Some(e.0),
    }
    r
}

#[tauri::command]
async fn sandbox_status() -> SandboxReport {
    tauri::async_runtime::spawn_blocking(sandbox_report).await.unwrap_or_else(|_| SandboxReport {
        wsl_version: None,
        installed: false,
        healthy: false,
        gpu: false,
        tamper_events: 0,
        problems: vec![],
        error: Some("sandbox check failed".into()),
        signing_key_configured: JOB_PUBKEYS.is_some(),
    })
}

fn sandbox_install_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("sandbox"))
}

#[tauri::command]
async fn sandbox_install(app: AppHandle) -> Result<(), String> {
    if !cfg!(windows) {
        return Err(MARKETPLACE_UNAVAILABLE.into());
    }
    let expected = SANDBOX_SHA256.ok_or("This build has no sandbox image. Build it with sandbox/build.ps1.")?;
    let rootfs = app
        .path()
        .resolve(SANDBOX_RESOURCE, tauri::path::BaseDirectory::Resource)
        .map_err(|e| e.to_string())?;
    let dir = sandbox_install_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || wsl::install(&rootfs, &dir, expected))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.0)
}

/// Remove and re-import the sandbox (e.g. after an update or a tamper event).
/// The server is told about tamper events before this can be used to hide them.
#[tauri::command]
async fn sandbox_reset(app: AppHandle, jobs: State<'_, JobManager>) -> Result<(), String> {
    if !cfg!(windows) {
        return Err(MARKETPLACE_UNAVAILABLE.into());
    }
    if jobs.running.load(Ordering::SeqCst) {
        return Err("Stop the running job first".into());
    }
    tauri::async_runtime::spawn_blocking(wsl::uninstall).await.map_err(|e| e.to_string())?.map_err(|e| e.0)?;
    sandbox_install(app).await
}

// --- jobs ----------------------------------------------------------------------

#[derive(Debug, Serialize, Clone, PartialEq)]
#[serde(rename_all = "lowercase")]
enum JobStatus {
    Running,
    Completed,
    Failed,
    Cancelled,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct JobRecord {
    id: String,
    image: String,
    status: JobStatus,
    created_at: u64,
    started_at: Option<u64>,
    completed_at: Option<u64>,
    stdout: String,
    stderr: String,
    exit_code: Option<i32>,
    gpu_enabled: bool,
    cpus_milli: u32,
    memory_mb: u32,
    network: NetworkMode,
    payout_amount: f64,
    timed_out: bool,
    output_truncated: bool,
    error: Option<String>,
}

struct JobManager {
    gate: Option<JobGate>,
    gate_error: Option<String>,
    policy: Mutex<Option<ProviderPolicy>>,
    jobs: Arc<Mutex<HashMap<String, JobRecord>>>,
    cancels: Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
    /// Output files of finished jobs, held until the server has been sent them.
    outputs: Arc<Mutex<HashMap<String, OutputBundle>>>,
    /// One job at a time keeps resource accounting simple and predictable.
    running: Arc<AtomicBool>,
}

impl JobManager {
    fn new() -> Self {
        let (gate, gate_error) = match JOB_PUBKEYS.map(TrustedKeys::from_base64_list) {
            Some(Ok(keys)) => (Some(JobGate::new(keys)), None),
            Some(Err(e)) => (None, Some(e.0)),
            None => (None, Some("This build has no job signing key (VOLCORE_JOB_PUBKEY), so it cannot accept jobs.".into())),
        };
        Self {
            gate,
            gate_error,
            policy: Mutex::new(None),
            jobs: Arc::new(Mutex::new(HashMap::new())),
            cancels: Arc::new(Mutex::new(HashMap::new())),
            outputs: Arc::new(Mutex::new(HashMap::new())),
            running: Arc::new(AtomicBool::new(false)),
        }
    }
}

fn record_for(m: &JobManifest) -> JobRecord {
    JobRecord {
        id: m.job_id.clone(),
        image: m.image.clone(),
        status: JobStatus::Running,
        created_at: now_secs(),
        started_at: Some(now_secs()),
        completed_at: None,
        stdout: String::new(),
        stderr: String::new(),
        exit_code: None,
        gpu_enabled: m.limits.gpu,
        cpus_milli: m.limits.cpus_milli,
        memory_mb: m.limits.memory_mb,
        network: m.network,
        payout_amount: m.payout_amount,
        timed_out: false,
        output_truncated: false,
        error: None,
    }
}

#[tauri::command]
fn set_provider_policy(jobs: State<'_, JobManager>, policy: ProviderPolicy) {
    *jobs.policy.lock().unwrap_or_else(|p| p.into_inner()) = Some(policy);
}

/// Verify a signed offer from the server and, if everything checks out, run
/// it in the sandbox. Returns once the job has started.
#[tauri::command]
async fn submit_job_offer(
    app: AppHandle,
    jobs: State<'_, JobManager>,
    offer: SignedJob,
) -> Result<JobRecord, String> {
    let salad_state = app.try_state::<Arc<SaladManager>>().ok_or(MARKETPLACE_UNAVAILABLE)?;
    let gate = jobs.gate.as_ref().ok_or_else(|| jobs.gate_error.clone().unwrap_or_default())?;
    let creds = load_credentials().ok_or("This machine is not enrolled with Volcore")?;
    let policy = jobs
        .policy
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .clone()
        .ok_or("Sharing limits are not set")?;

    let manifest = gate.admit(&offer, &creds.provider_id, &policy, now_secs()).map_err(|e| e.0)?;

    if jobs.running.swap(true, Ordering::SeqCst) {
        return Err("another job is already running".into());
    }
    let running = jobs.running.clone();

    // Health + integrity check immediately before launch.
    let (network, gpu) = (manifest.network, manifest.limits.gpu);
    let health = tauri::async_runtime::spawn_blocking(move || wsl::status().and_then(|s| s.can_run(network, gpu)))
        .await
        .map_err(|e| e.to_string())
        .and_then(|r| r.map_err(|e| e.0));
    if let Err(e) = health {
        running.store(false, Ordering::SeqCst);
        return Err(e);
    }

    // Salad must be closed, and the GPU idle, before this job may start.
    let salad_for_job = salad_state.inner().clone();
    let needs_gpu = manifest.limits.gpu;
    let cleared = tauri::async_runtime::spawn_blocking(move || salad_for_job.preempt_for_job(needs_gpu))
        .await
        .map_err(|e| e.to_string())
        .and_then(|result| result);
    if let Err(e) = cleared {
        running.store(false, Ordering::SeqCst);
        return Err(e);
    }

    let record = record_for(&manifest);
    let cancel = Arc::new(AtomicBool::new(false));
    jobs.jobs.lock().unwrap_or_else(|p| p.into_inner()).insert(record.id.clone(), record.clone());
    jobs.cancels.lock().unwrap_or_else(|p| p.into_inner()).insert(record.id.clone(), cancel.clone());

    let jobs_map = jobs.jobs.clone();
    let cancels = jobs.cancels.clone();
    let outputs_map = jobs.outputs.clone();
    let salad_done = salad_state.inner().clone();
    thread::spawn(move || {
        let outcome = wsl::run_job(&manifest, &cancel);
        // Collect the job's output files before the next job can start, so
        // they can't be mixed up with another job's.
        let bundle = match wsl::collect_outputs(&manifest.job_id) {
            Ok(Some(tar)) => outputs::parse_tar(&tar).unwrap_or_else(|e| OutputBundle::refused(e.0)),
            Ok(None) => OutputBundle::default(),
            Err(e) => OutputBundle::refused(e.0),
        };
        outputs_map.lock().unwrap_or_else(|p| p.into_inner()).insert(manifest.job_id.clone(), bundle);
        let updated = {
            let mut map = jobs_map.lock().unwrap_or_else(|p| p.into_inner());
            let rec = map.get_mut(&manifest.job_id).expect("job record exists");
            rec.completed_at = Some(now_secs());
            match outcome {
                Ok(o) => {
                    rec.status = if o.cancelled {
                        JobStatus::Cancelled
                    } else if o.exit_code == Some(0) && !o.timed_out {
                        JobStatus::Completed
                    } else {
                        JobStatus::Failed
                    };
                    rec.exit_code = o.exit_code;
                    rec.stdout = o.stdout;
                    rec.stderr = o.stderr;
                    rec.timed_out = o.timed_out;
                    rec.output_truncated = o.output_truncated;
                }
                Err(e) => {
                    rec.status = JobStatus::Failed;
                    rec.error = Some(e.0);
                }
            }
            rec.clone()
        };
        cancels.lock().unwrap_or_else(|p| p.into_inner()).remove(&manifest.job_id);
        // Salad goes back on before `running` clears, so no new offer can take the GPU first.
        salad_done.job_finished();
        running.store(false, Ordering::SeqCst);
        let _ = app.emit("job-finished", updated);
        wsl::gc();
    });

    Ok(record)
}

#[tauri::command]
fn cancel_job(jobs: State<'_, JobManager>, job_id: String) -> Result<(), String> {
    let cancels = jobs.cancels.lock().unwrap_or_else(|p| p.into_inner());
    let flag = cancels.get(&job_id).ok_or("job is not running")?;
    flag.store(true, Ordering::SeqCst);
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct JobOutputFile {
    name: String,
    content_base64: String,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct JobOutputsPayload {
    files: Vec<JobOutputFile>,
    notes: Vec<String>,
}

/// Hands a finished job's output files to the frontend, which sends them to
/// the server. Each job's files are handed over once.
#[tauri::command]
fn take_job_outputs(jobs: State<'_, JobManager>, job_id: String) -> JobOutputsPayload {
    let bundle = jobs.outputs.lock().unwrap_or_else(|p| p.into_inner()).remove(&job_id).unwrap_or_default();
    JobOutputsPayload {
        files: bundle
            .files
            .into_iter()
            .map(|f| JobOutputFile { name: f.name, content_base64: STANDARD.encode(f.bytes) })
            .collect(),
        notes: bundle.notes,
    }
}

#[tauri::command]
fn get_job_status(jobs: State<'_, JobManager>, job_id: String) -> Result<JobRecord, String> {
    jobs.jobs.lock().unwrap_or_else(|p| p.into_inner()).get(&job_id).cloned().ok_or_else(|| "job not found".into())
}

#[tauri::command]
fn list_jobs(jobs: State<'_, JobManager>) -> Vec<JobRecord> {
    let mut list: Vec<JobRecord> = jobs.jobs.lock().unwrap_or_else(|p| p.into_inner()).values().cloned().collect();
    list.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    list
}

// --- salad backup --------------------------------------------------------------

#[tauri::command]
fn salad_status(salad_state: State<'_, Arc<SaladManager>>) -> SaladStatus {
    salad_state.status()
}

/// Called when Volcore sharing connects (true) or stops (false).
#[tauri::command]
async fn salad_set_backup(salad_state: State<'_, Arc<SaladManager>>, enabled: bool) -> Result<(), String> {
    let manager = salad_state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || manager.set_backup(enabled))
        .await
        .map_err(|e| e.to_string())
}

// --- host metrics -----------------------------------------------------------------

// --- idle time ------------------------------------------------------------------

/// Seconds since the owner last touched the keyboard or mouse. Null when Windows cannot say.
#[tauri::command]
fn idle_seconds() -> Option<u64> {
    idle::seconds_since_input()
}

/// True when another visible foreground window covers its entire monitor.
#[tauri::command]
fn fullscreen_active() -> bool {
    idle::is_fullscreen_app()
}

/// Live CPU, memory, GPU, disk and network figures for the provider dashboard.
/// Volcore's own share is the allocation of the running jobs (see metrics.rs).
#[tauri::command]
async fn host_metrics(
    sampler: State<'_, Arc<metrics::Sampler>>,
    jobs: State<'_, JobManager>,
) -> Result<metrics::HostMetrics, String> {
    let running: Vec<metrics::Allocation> = jobs
        .jobs
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .values()
        .filter(|job| matches!(job.status, JobStatus::Running))
        .map(|job| metrics::Allocation { cpus_milli: job.cpus_milli, memory_mb: job.memory_mb, gpu: job.gpu_enabled })
        .collect();
    let sampler = sampler.inner().clone();
    // nvidia-smi and the disk and network reads block, so they run off the UI thread.
    tauri::async_runtime::spawn_blocking(move || sampler.sample(&running))
        .await
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::default().build())
        .manage(JobManager::new())
        .manage(Arc::new(local_ai::Worker::default()))
        .setup(|app| {
            app.manage(Arc::new(metrics::Sampler::new()));
            if cfg!(windows) {
                let handle = app.handle().clone();
                let manager = Arc::new(SaladManager::new(
                    Box::new(salad::WindowsHost),
                    salad::Timing::LIVE,
                    Box::new(move |status: &SaladStatus| {
                        let _ = handle.emit("salad-status", status);
                    }),
                ));
                app.manage(manager.clone());
                // Watchdog: restarts Salad when idle, and keeps it closed during jobs.
                std::thread::spawn(move || loop {
                    manager.tick();
                    std::thread::sleep(salad::WATCH_EVERY);
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            local_ai::local_ai_inventory,
            local_ai::local_ai_install_runtime,
            local_ai::local_ai_start,
            local_ai::local_ai_stop,
            local_ai::local_ai_status,
            local_ai::local_ai_chat,
            local_ai::local_ai_proxy_chat,
            local_ai::local_ai_cancel_chat,
            local_ai::local_ai_remove,
            local_ai::local_ai_hub_lookup,
            local_ai::local_ai_inspect,
            local_ai::local_ai_get_profile,
            local_ai::local_ai_save_profile,
            local_ai::local_ai_plan,
            local_ai::local_ai_probe_ssd_read,
            local_ai::local_ai_cancel_ssd_probe,
            local_ai::local_ai_drive_health,
            local_ai::local_ai_cache_status,
            local_ai::local_ai_cache_purge,
            detect_hardware,
            reverify_hardware,
            get_hardware_fingerprint,
            get_provider_credentials,
            save_provider_credentials,
            clear_provider_credentials,
            sandbox_status,
            sandbox_install,
            sandbox_reset,
            set_provider_policy,
            submit_job_offer,
            cancel_job,
            get_job_status,
            take_job_outputs,
            list_jobs,
            salad_status,
            salad_set_backup,
            host_metrics,
            idle_seconds,
            fullscreen_active
        ])
        .build(tauri::generate_context!())
        .expect("error while building Volcore Host")
        .run(|app_handle, event| {
            // Quitting Volcore closes the Salad app and engine it started or took over.
            if let tauri::RunEvent::Exit = event {
                if let Some(worker) = app_handle.try_state::<Arc<local_ai::Worker>>() { worker.stop(); }
                if let Some(manager) = app_handle.try_state::<Arc<SaladManager>>() {
                    manager.shutdown();
                }
            }
        });
}
