mod hardware;

use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};
use volcore_sandbox::{wsl, JobGate, JobManifest, NetworkMode, ProviderPolicy, SignedJob, TrustedKeys};

use hardware::{HardwareFingerprint, HardwareInfo};

/// Public key(s) of the Volcore job signer, baked in at build time.
const JOB_PUBKEYS: Option<&str> = option_env!("VOLCORE_JOB_PUBKEY");
/// SHA-256 of the bundled sandbox image, written by sandbox/build.ps1.
const SANDBOX_SHA256: Option<&str> = option_env!("VOLCORE_SANDBOX_SHA256");
const SANDBOX_RESOURCE: &str = "resources/volcore-sandbox.tar";
const KEYRING_SERVICE: &str = "Volcore Host";
const KEYRING_USER: &str = "provider-credentials";

fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

// --- hardware ----------------------------------------------------------------

#[tauri::command]
fn native_status() -> serde_json::Value {
    serde_json::json!({
        "provider": "real",
        "jobSigningKey": JOB_PUBKEYS.is_some(),
        "sandboxImage": SANDBOX_SHA256.is_some(),
    })
}

#[tauri::command]
async fn detect_hardware() -> HardwareInfo {
    tauri::async_runtime::spawn_blocking(hardware::collect).await.unwrap_or_else(|_| hardware::collect())
}

#[tauri::command]
async fn reverify_hardware() -> HardwareInfo {
    detect_hardware().await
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

fn keyring_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|e| e.to_string())
}

fn load_credentials() -> Option<ProviderCredentials> {
    let secret = keyring_entry().ok()?.get_password().ok()?;
    serde_json::from_str(&secret).ok()
}

#[tauri::command]
fn get_provider_credentials() -> Option<ProviderCredentials> {
    load_credentials()
}

#[tauri::command]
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
fn clear_provider_credentials() -> Result<(), String> {
    match keyring_entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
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
async fn submit_job_offer(app: AppHandle, jobs: State<'_, JobManager>, offer: SignedJob) -> Result<JobRecord, String> {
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

    let record = record_for(&manifest);
    let cancel = Arc::new(AtomicBool::new(false));
    jobs.jobs.lock().unwrap_or_else(|p| p.into_inner()).insert(record.id.clone(), record.clone());
    jobs.cancels.lock().unwrap_or_else(|p| p.into_inner()).insert(record.id.clone(), cancel.clone());

    let jobs_map = jobs.jobs.clone();
    let cancels = jobs.cancels.clone();
    thread::spawn(move || {
        let outcome = wsl::run_job(&manifest, &cancel);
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
            list_jobs
        ])
        .run(tauri::generate_context!())
        .expect("error while running Volcore Host");
}
