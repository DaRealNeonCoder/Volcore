mod cache;
mod capabilities;
mod gguf;
mod hub;
mod models;
mod planner;
mod profile;
mod resources;
mod runtime;
mod worker;

use super::{JobManager, SaladManager};
use models::{Device, LocalFile, Source};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::{process::Child, sync::oneshot};
use worker::Swarm;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Mode {
    Volunteer,
    Inference,
    Marketplace,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasuredAllocation {
    pub offloaded_layers: Option<u32>,
    pub total_layers: Option<u32>,
    pub gpu_model_mib: Option<f64>,
    pub host_model_mib: Option<f64>,
    pub kv_buffer_mib: Option<f64>,
    pub compute_buffer_mib: Option<f64>,
    pub child_working_set_mib: Option<u64>,
    pub child_virtual_mib: Option<u64>,
}

impl MeasuredAllocation {
    pub fn ingest_log_line(&mut self, line: &str) {
        if let Some(pos) = line.find("offloaded ") {
            let rest = &line[pos + "offloaded ".len()..];
            if let Some(slash) = rest.find('/') {
                if let Ok(off) = rest[..slash].trim().parse::<u32>() {
                    let after = &rest[slash + 1..];
                    if let Some(tot_str) = after.split_whitespace().next() {
                        if let Ok(tot) = tot_str.parse::<u32>() {
                            self.offloaded_layers = Some(off);
                            self.total_layers = Some(tot);
                        }
                    }
                }
            }
        }
        if let Some(mib) = extract_mib_after(line, "model buffer size") {
            if line.contains("CPU") || line.contains("Host") {
                self.host_model_mib = Some(mib);
            } else {
                self.gpu_model_mib = Some(mib);
            }
        }
        if let Some(mib) = extract_mib_after(line, "KV buffer size") {
            self.kv_buffer_mib = Some(self.kv_buffer_mib.unwrap_or(0.0) + mib);
        }
        if let Some(mib) = extract_mib_after(line, "compute buffer size") {
            self.compute_buffer_mib = Some(self.compute_buffer_mib.unwrap_or(0.0) + mib);
        }
    }
}

fn extract_mib_after(line: &str, marker: &str) -> Option<f64> {
    let idx = line.find(marker)?;
    let rest = &line[idx + marker.len()..];
    let eq = rest.find('=')?;
    let val_part = rest[eq + 1..].trim();
    let num_str = val_part.split_whitespace().next()?;
    num_str.parse::<f64>().ok()
}

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub active: bool,
    pub message: String,
    pub mode: Option<Mode>,
    pub ready: bool,
    pub endpoint: Option<String>,
    pub effective_plan: Option<planner::InferencePlan>,
    pub measured_allocation: Option<MeasuredAllocation>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusView {
    #[serde(flatten)]
    pub status: Status,
    pub runtime: runtime::RuntimeInfo,
}

#[derive(Default)]
struct Session {
    status: Status,
    cancel: Option<oneshot::Sender<()>>,
    child: Option<Child>,
    lease: Option<String>,
    api_key: Option<String>,
}

#[derive(Default)]
pub struct Worker {
    session: Mutex<Session>,
    install: Mutex<runtime::InstallStatus>,
    probe_cancel: Arc<AtomicBool>,
    prompt_cache: cache::PromptCacheManager,
    proxy_cancels: Mutex<HashMap<String, oneshot::Sender<()>>>,
}

impl Worker {
    fn message(&self, message: &str) {
        self.session.lock().unwrap().status.message = message.into();
    }
    fn set_ready(&self, endpoint: Option<String>) {
        let mut s = self.session.lock().unwrap();
        s.status.ready = true;
        s.status.endpoint = endpoint;
    }
    fn set_effective_plan(&self, plan: Option<planner::InferencePlan>) {
        self.session.lock().unwrap().status.effective_plan = plan;
    }
    fn set_measured_allocation(&self, measured: Option<MeasuredAllocation>) {
        self.session.lock().unwrap().status.measured_allocation = measured;
    }
    fn set_lease(&self, lease: Option<String>) {
        self.session.lock().unwrap().lease = lease;
    }
    fn set_child(&self, child: Child) {
        self.session.lock().unwrap().child = Some(child);
    }
    fn child_exited(&self) -> Result<bool> {
        let mut s = self.session.lock().unwrap();
        Ok(match s.child.as_mut() {
            Some(child) => child.try_wait()?.is_some(),
            None => true,
        })
    }
    fn set_install_message(&self, message: String) {
        self.install.lock().unwrap_or_else(|p| p.into_inner()).message = message;
    }
    pub fn stop(&self) {
        let mut s = self.session.lock().unwrap();
        if let Some(cancel) = s.cancel.take() {
            s.status.message = "Stopping local AI…".into();
            let _ = cancel.send(());
        }
        if let Some(child) = s.child.as_mut() {
            let _ = child.start_kill();
        }
        let cancels: Vec<_> = self
            .proxy_cancels
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .drain()
            .collect();
        for (_, tx) in cancels {
            let _ = tx.send(());
        }
    }
}

fn data_root(app: &AppHandle) -> std::result::Result<PathBuf, String> {
    app.path().app_local_data_dir().map_err(|e| e.to_string())
}

fn cache(app: &AppHandle) -> std::result::Result<PathBuf, String> {
    Ok(data_root(app)?.join("local-models"))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Inventory {
    devices: Vec<Device>,
    installed: Vec<String>,
    partial: Vec<String>,
    error: Option<String>,
    runtime: runtime::RuntimeInfo,
    capabilities: Option<capabilities::RuntimeCapabilities>,
    resources: resources::HostResources,
}

#[tauri::command]
pub async fn local_ai_inventory(
    app: AppHandle,
    state: State<'_, Arc<Worker>>,
) -> std::result::Result<Inventory, String> {
    let root = data_root(&app)?;
    let default_dir = root.join("local-models");
    let prof = profile::load(&root);
    let dir = prof.effective_model_dir(&default_dir);
    let cache_dir = prof.effective_cache_dir(&root);

    let mut installed = Vec::new();
    let mut partial = Vec::new();
    // Lists every GGUF in the active model directory: catalog files by name, Hugging Face files by their SHA-256.
    for entry in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if let Some(stem) = name.strip_suffix(".gguf.part") {
            partial.push(format!("{stem}.gguf"));
        } else if name.ends_with(".gguf") && entry.path().is_file() {
            installed.push(name);
        }
    }
    let resolved = runtime::resolve(&app);
    let runtime_info = runtime::info(&app, &state.install);
    let (devices, error, caps) = match resolved {
        None => (vec![], None, None),
        Some(rt) => {
            let caps = capabilities::probe(&rt.program).await;
            match worker::devices(&rt.program).await {
                Ok(list) if list.is_empty() => (
                    list,
                    Some("No GPU detected by llama.cpp. CPU-only inference is still available.".into()),
                    Some(caps),
                ),
                Ok(list) => (list, None, Some(caps)),
                Err(e) => (vec![], Some(e.to_string()), Some(caps)),
            }
        }
    };
    let res = resources::snapshot(&dir, Some(&cache_dir));
    Ok(Inventory {
        devices,
        installed,
        partial,
        error,
        runtime: runtime_info,
        capabilities: caps,
        resources: res,
    })
}

#[tauri::command]
pub async fn local_ai_hub_lookup(repo: String) -> std::result::Result<hub::Lookup, String> {
    hub::lookup(repo.trim()).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn local_ai_inspect(path: String) -> std::result::Result<LocalFile, String> {
    models::inspect(Path::new(path.trim().trim_matches('"')))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn local_ai_status(app: AppHandle, state: State<'_, Arc<Worker>>) -> StatusView {
    let status = state.session.lock().unwrap().status.clone();
    let rt = runtime::info(&app, &state.install);
    StatusView { status, runtime: rt }
}

/// Downloads, SHA-256 checks, and installs the pinned llama.cpp runtime into Volcore Host app data.
#[tauri::command]
pub fn local_ai_install_runtime(
    app: AppHandle,
    state: State<'_, Arc<Worker>>,
    jobs: State<'_, JobManager>,
) -> std::result::Result<(), String> {
    let spec = runtime::current_spec().ok_or(
        "Automatic runtime installation is not available on this OS yet. Install llama.cpp manually and add llama-server to PATH.",
    )?;
    let data_root = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    let install_dir = runtime::managed_dir(&app).map_err(|e| e.to_string())?;
    if jobs.running.load(Ordering::SeqCst) || state.session.lock().unwrap().status.active {
        return Err("Stop local AI and wait for active jobs before installing the runtime.".into());
    }
    {
        let mut inst = state.install.lock().unwrap_or_else(|p| p.into_inner());
        if inst.installing {
            return Err("llama.cpp runtime installation is already in progress.".into());
        }
        inst.installing = true;
        inst.message = format!("Starting {} download…", spec.label);
        inst.error = None;
    }
    let state = state.inner().clone();
    tauri::async_runtime::spawn(async move {
        let outcome = runtime::install(data_root, install_dir, spec, |msg| {
            state.set_install_message(msg);
        })
        .await;
        let mut inst = state.install.lock().unwrap_or_else(|p| p.into_inner());
        inst.installing = false;
        match outcome {
            Ok(_) => {
                inst.message = "llama.cpp runtime installed.".into();
                inst.error = None;
            }
            Err(e) => {
                let text = e.to_string();
                inst.message = String::new();
                inst.error = Some(text);
            }
        }
    });
    Ok(())
}

#[tauri::command]
pub fn local_ai_remove(app: AppHandle, source: Source) -> std::result::Result<(), String> {
    let file = source
        .cache_file()
        .map_err(|e| e.to_string())?
        .ok_or("Local files are not stored by Volcore, so there is nothing to remove.")?;
    let root = data_root(&app)?;
    let prof = profile::load(&root);
    let dir = prof.effective_model_dir(&root.join("local-models"));
    let _lock = models::cache_lock(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(file);
    for item in [path.with_extension("gguf.part"), path] {
        match std::fs::remove_file(item) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.to_string()),
            _ => {}
        }
    }
    Ok(())
}

#[tauri::command]
pub fn local_ai_get_profile(app: AppHandle) -> std::result::Result<profile::InferenceProfile, String> {
    let root = data_root(&app)?;
    Ok(profile::load(&root))
}

#[tauri::command]
pub fn local_ai_save_profile(
    app: AppHandle,
    profile: profile::InferenceProfile,
) -> std::result::Result<profile::InferenceProfile, String> {
    let root = data_root(&app)?;
    profile::save(&root, &profile)
}

#[tauri::command]
pub async fn local_ai_plan(
    app: AppHandle,
    source: Source,
    profile: Option<profile::InferenceProfile>,
    use_fit_probe: Option<bool>,
) -> std::result::Result<planner::InferencePlan, String> {
    source.validate().map_err(|e| e.to_string())?;
    let root = data_root(&app)?;
    let prof = profile.unwrap_or_else(|| profile::load(&root)).sanitize();
    let default_dir = root.join("local-models");
    let model_dir = prof.effective_model_dir(&default_dir);
    let cache_dir = prof.effective_cache_dir(&root);

    let (summary, is_downloaded, partial_bytes, local_path_for_probe) = match &source {
        Source::Standard { model, quant } => {
            let (_, variant) = models::selection(model, quant).map_err(|e| e.to_string())?;
            let path = model_dir.join(&variant.file);
            if path.is_file() {
                let s = gguf::parse_file(&path)
                    .unwrap_or_else(|_| gguf::GgufSummary::fallback_from_bytes(variant.bytes));
                (s, true, 0, Some(path))
            } else {
                let part = std::fs::metadata(path.with_extension("gguf.part"))
                    .map(|m| m.len())
                    .unwrap_or(0);
                (
                    gguf::GgufSummary::fallback_from_bytes(variant.bytes),
                    false,
                    part,
                    None,
                )
            }
        }
        Source::Hub { sha256, .. } => {
            let file_name = format!("{sha256}.gguf");
            let path = model_dir.join(&file_name);
            if path.is_file() {
                let bytes = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
                let s = gguf::parse_file(&path)
                    .unwrap_or_else(|_| gguf::GgufSummary::fallback_from_bytes(bytes));
                (s, true, 0, Some(path))
            } else {
                let part = std::fs::metadata(path.with_extension("gguf.part"))
                    .map(|m| m.len())
                    .unwrap_or(0);
                // Hub bytes are passed by UI or resolved at start; use fallback if not downloaded yet.
                (
                    gguf::GgufSummary::fallback_from_bytes(0),
                    false,
                    part,
                    None,
                )
            }
        }
        Source::Local { path } => {
            let p = PathBuf::from(path);
            let meta = models::inspect(&p).await.map_err(|e| e.to_string())?;
            let s = gguf::parse_file(&p)
                .unwrap_or_else(|_| gguf::GgufSummary::fallback_from_bytes(meta.bytes));
            (s, true, 0, Some(p))
        }
    };

    let resolved_rt = runtime::resolve(&app);
    let (caps, devs) = match resolved_rt.as_ref() {
        Some(rt) => {
            let c = capabilities::probe(&rt.program).await;
            let d = worker::devices(&rt.program).await.unwrap_or_default();
            (c, d)
        }
        None => (capabilities::RuntimeCapabilities::default(), vec![]),
    };
    let res = resources::snapshot(&model_dir, Some(&cache_dir));

    let fit_probe = if use_fit_probe.unwrap_or(false) {
        if let (Some(fit_bin), Some(model_path)) = (caps.fit_params_bin.as_deref(), local_path_for_probe.as_deref()) {
            let dev_id = prof.device_id.as_deref().or_else(|| devs.first().map(|d| d.id.as_str()));
            if prof.placement != profile::PlacementMode::CpuOnly {
                capabilities::run_fit_params(
                    Path::new(fit_bin),
                    model_path,
                    dev_id,
                    prof.ctx_size,
                    prof.gpu_reserve_mib,
                )
                .await
            } else {
                None
            }
        } else {
            None
        }
    } else {
        None
    };

    Ok(planner::build_plan(planner::PlanInput {
        summary: &summary,
        profile: &prof,
        devices: &devs,
        capabilities: &caps,
        resources: &res,
        fit_probe: fit_probe.as_ref(),
        is_downloaded,
        partial_bytes,
    }))
}

#[tauri::command]
pub async fn local_ai_probe_ssd_read(
    app: AppHandle,
    state: State<'_, Arc<Worker>>,
    source: Source,
) -> std::result::Result<resources::ReadProbeResult, String> {
    source.validate().map_err(|e| e.to_string())?;
    let root = data_root(&app)?;
    let prof = profile::load(&root);
    let model_dir = prof.effective_model_dir(&root.join("local-models"));
    let target = match source {
        Source::Local { path } => PathBuf::from(path),
        _ => {
            let file = source
                .cache_file()
                .map_err(|e| e.to_string())?
                .ok_or("No cached file for this source.")?;
            model_dir.join(file)
        }
    };
    if !target.is_file() {
        return Err("Model file is not on disk yet. Download or select a local file first.".into());
    }
    state.probe_cancel.store(false, Ordering::SeqCst);
    let cancel = Arc::clone(&state.probe_cancel);
    tokio::task::spawn_blocking(move || {
        resources::run_read_probe(&target, 64 * 1024 * 1024, 2500, &cancel)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn local_ai_cancel_ssd_probe(state: State<'_, Arc<Worker>>) {
    state.probe_cancel.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub async fn local_ai_drive_health(
    app: AppHandle,
) -> std::result::Result<resources::DriveHealth, String> {
    let root = data_root(&app)?;
    let prof = profile::load(&root);
    let model_dir = prof.effective_model_dir(&root.join("local-models"));
    let mount = resources::mount_point_for_path(&model_dir);
    tokio::task::spawn_blocking(move || resources::query_drive_health_best_effort(&mount))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn local_ai_cache_status(
    app: AppHandle,
    state: State<'_, Arc<Worker>>,
) -> std::result::Result<cache::CacheStatus, String> {
    let root = data_root(&app)?;
    let prof = profile::load(&root);
    let cache_dir = prof.effective_cache_dir(&root);
    Ok(state.prompt_cache.status(
        prof.prompt_cache.enabled,
        &cache_dir,
        prof.prompt_cache.retained_cap_mib,
        prof.prompt_cache.session_write_budget_mib,
        prof.prompt_cache.daily_write_budget_mib,
    ))
}

#[tauri::command]
pub fn local_ai_cache_purge(
    app: AppHandle,
    state: State<'_, Arc<Worker>>,
) -> std::result::Result<u64, String> {
    let root = data_root(&app)?;
    let prof = profile::load(&root);
    let cache_dir = prof.effective_cache_dir(&root);
    state.prompt_cache.purge_all(&cache_dir)
}

#[tauri::command]
pub fn local_ai_stop(state: State<'_, Arc<Worker>>) {
    state.stop();
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatRequest {
    pub request_id: Option<String>,
    pub messages: Vec<ChatMessage>,
    pub temperature: Option<f32>,
    pub max_tokens: Option<u32>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChatDeltaEvent {
    request_id: String,
    delta: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatResponse {
    pub content: String,
    pub finish_reason: Option<String>,
    pub prompt_tokens: Option<u64>,
    pub completion_tokens: Option<u64>,
}

#[tauri::command]
pub async fn local_ai_chat(
    app: AppHandle,
    state: State<'_, Arc<Worker>>,
    request: ChatRequest,
) -> std::result::Result<ChatResponse, String> {
    let endpoint = {
        let s = state.session.lock().unwrap();
        if !s.status.active || s.status.mode != Some(Mode::Inference) {
            return Err("Start Local AI in Personal inference mode first.".into());
        }
        if !s.status.ready {
            return Err("The model is still loading onto the GPU.".into());
        }
        s.status
            .endpoint
            .clone()
            .ok_or("Inference endpoint is unavailable.")?
    };
    let request_id = request
        .request_id
        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
    let messages: Vec<serde_json::Value> = request
        .messages
        .into_iter()
        .map(|m| serde_json::json!({ "role": m.role, "content": m.content }))
        .collect();
    let app_for_emit = app.clone();
    let id_for_emit = request_id.clone();
    let streamed = worker::chat_stream(
        &endpoint,
        serde_json::Value::Array(messages),
        request.temperature.unwrap_or(0.7),
        request.max_tokens.unwrap_or(1024),
        move |delta| {
            let _ = app_for_emit.emit(
                "local-ai-chat-delta",
                ChatDeltaEvent {
                    request_id: id_for_emit.clone(),
                    delta: delta.to_string(),
                },
            );
        },
    )
    .await
    .map_err(|e| e.to_string())?;
    Ok(ChatResponse {
        content: streamed.content,
        finish_reason: streamed.finish_reason,
        prompt_tokens: streamed.prompt_tokens,
        completion_tokens: streamed.completion_tokens,
    })
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MarketplaceChunkEvent {
    request_id: String,
    chunk: serde_json::Value,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyChatResponse {
    pub response: Option<serde_json::Value>,
    pub usage: Option<serde_json::Value>,
}

#[tauri::command]
pub async fn local_ai_proxy_chat(
    app: AppHandle,
    state: State<'_, Arc<Worker>>,
    request_id: String,
    payload: serde_json::Value,
    stream: bool,
) -> std::result::Result<ProxyChatResponse, String> {
    let (endpoint, api_key) = {
        let s = state.session.lock().unwrap();
        if !s.status.active || s.status.mode != Some(Mode::Marketplace) {
            return Err("Local AI is not running in Marketplace mode.".into());
        }
        if !s.status.ready {
            return Err("The model is still loading.".into());
        }
        let ep = s
            .status
            .endpoint
            .clone()
            .ok_or("Inference endpoint is unavailable.")?;
        (ep, s.api_key.clone())
    };
    let (tx, rx) = oneshot::channel();
    {
        state
            .proxy_cancels
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .insert(request_id.clone(), tx);
    }
    let app_for_emit = app.clone();
    let id_for_emit = request_id.clone();
    let outcome = worker::proxy_chat_completion(
        &endpoint,
        api_key.as_deref(),
        payload,
        stream,
        rx,
        move |chunk| {
            let _ = app_for_emit.emit(
                "local-ai-marketplace-chunk",
                MarketplaceChunkEvent {
                    request_id: id_for_emit.clone(),
                    chunk,
                },
            );
        },
    )
    .await;
    state
        .proxy_cancels
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .remove(&request_id);
    let result = outcome.map_err(|e| e.to_string())?;
    Ok(ProxyChatResponse {
        response: result.response,
        usage: result.usage,
    })
}

#[tauri::command]
pub fn local_ai_cancel_chat(state: State<'_, Arc<Worker>>, request_id: String) {
    if let Some(tx) = state
        .proxy_cancels
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .remove(&request_id)
    {
        let _ = tx.send(());
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn local_ai_start(
    app: AppHandle,
    state: State<'_, Arc<Worker>>,
    jobs: State<'_, JobManager>,
    salad: State<'_, Arc<SaladManager>>,
    site: Option<String>,
    source: Source,
    device: String,
    mode: Option<Mode>,
    port: Option<u16>,
    profile: Option<profile::InferenceProfile>,
) -> std::result::Result<(), String> {
    let mode = mode.unwrap_or(Mode::Volunteer);
    if mode == Mode::Volunteer && profile.is_some() {
        return Err("Custom inference placement profiles are only allowed in inference or marketplace mode.".into());
    }
    let swarm = match mode {
        Mode::Volunteer => {
            let site = site.as_deref().ok_or("Volcore site URL is required.")?;
            let origin = worker::origin(site).map_err(|e| e.to_string())?;
            Some(Swarm::new(origin).map_err(|e| e.to_string())?)
        }
        Mode::Inference | Mode::Marketplace => None,
    };
    source.validate().map_err(|e| e.to_string())?;
    let root = data_root(&app)?;
    let dir = cache(&app)?;
    let inference_profile = if matches!(mode, Mode::Inference | Mode::Marketplace) {
        match profile {
            Some(p) => profile::save(&root, &p)?,
            None => profile::load(&root),
        }
    } else {
        profile::InferenceProfile::default()
    };
    let salad_status = salad.status();
    if salad_status.backup_on || salad_status.salad_running {
        return Err(
            "Pause marketplace sharing and close Salad before using this GPU.".into(),
        );
    }
    if state.install.lock().unwrap_or_else(|p| p.into_inner()).installing {
        return Err("Wait for the llama.cpp runtime installation to finish.".into());
    }
    let program = runtime::resolve(&app)
        .ok_or("Install the llama.cpp runtime in Local AI before starting.")?
        .program;
    let session_api_key = if mode == Mode::Marketplace {
        Some(uuid::Uuid::new_v4().simple().to_string())
    } else {
        None
    };
    let state = state.inner().clone();
    let (cancel, stopped) = oneshot::channel();
    {
        let mut s = state.session.lock().unwrap();
        if s.status.active
            || jobs
                .running
                .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                .is_err()
        {
            return Err("Another workload is using this host.".into());
        }
        s.cancel = Some(cancel);
        s.api_key = session_api_key.clone();
        s.status = Status {
            active: true,
            message: match mode {
                Mode::Volunteer => "Checking the active task…".into(),
                Mode::Inference => "Starting local inference…".into(),
                Mode::Marketplace => "Starting marketplace model server…".into(),
            },
            mode: Some(mode),
            ready: false,
            endpoint: None,
            effective_plan: None,
            measured_allocation: None,
        };
    }
    let slot: Arc<AtomicBool> = jobs.running.clone();
    tauri::async_runtime::spawn(async move {
        let outcome = match mode {
            Mode::Volunteer => {
                let swarm_ref = swarm.as_ref().expect("swarm checked above");
                tokio::select! {
                    biased;
                    _ = stopped => Ok("Local AI stopped.".to_string()),
                    result = worker::run(&state, &program, swarm_ref, &dir, source, &device) => result,
                }
            }
            Mode::Inference => {
                tokio::select! {
                    biased;
                    _ = stopped => Ok("Local AI stopped.".to_string()),
                    result = worker::run_inference(&state, &program, &dir, source, inference_profile, Some(port.unwrap_or(11435)), None) => result,
                }
            }
            Mode::Marketplace => {
                tokio::select! {
                    biased;
                    _ = stopped => Ok("Marketplace model server stopped.".to_string()),
                    result = worker::run_inference(&state, &program, &dir, source, inference_profile, None, session_api_key) => result,
                }
            }
        };
        let (lease, child) = {
            let mut s = state.session.lock().unwrap();
            s.api_key = None;
            (s.lease.take(), s.child.take())
        };
        if let Some(mut child) = child {
            let _ = child.kill().await;
        }
        if let (Some(token), Some(swarm_ref)) = (lease, swarm.as_ref()) {
            swarm_ref.release(&token).await;
        }
        let mut s = state.session.lock().unwrap();
        s.cancel = None;
        s.status = Status {
            active: false,
            message: outcome.unwrap_or_else(|e| e.to_string()),
            mode: None,
            ready: false,
            endpoint: None,
            effective_plan: None,
            measured_allocation: None,
        };
        slot.store(false, Ordering::SeqCst);
    });
    Ok(())
}
