mod hub;
mod models;
mod runtime;
mod worker;

use super::{JobManager, SaladManager};
use models::{Device, LocalFile, Source};
use serde::{Deserialize, Serialize};
use std::{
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
}

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub active: bool,
    pub message: String,
    pub mode: Option<Mode>,
    pub ready: bool,
    pub endpoint: Option<String>,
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
}

#[derive(Default)]
pub struct Worker {
    session: Mutex<Session>,
    install: Mutex<runtime::InstallStatus>,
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
    }
}

fn cache(app: &AppHandle) -> std::result::Result<PathBuf, String> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("local-models"))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Inventory {
    devices: Vec<Device>,
    installed: Vec<String>,
    partial: Vec<String>,
    error: Option<String>,
    runtime: runtime::RuntimeInfo,
}

#[tauri::command]
pub async fn local_ai_inventory(
    app: AppHandle,
    state: State<'_, Arc<Worker>>,
) -> std::result::Result<Inventory, String> {
    let dir = cache(&app)?;
    let mut installed = Vec::new();
    let mut partial = Vec::new();
    // Lists every GGUF in the cache: catalog files by name, Hugging Face files by their SHA-256.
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
    let (devices, error) = match resolved {
        None => (vec![], None),
        Some(rt) => match worker::devices(&rt.program).await {
            Ok(list) if list.is_empty() => (
                list,
                Some("llama.cpp found no GPU. Check your graphics driver or reinstall the tested Vulkan runtime.".into()),
            ),
            Ok(list) => (list, None),
            Err(e) => (vec![], Some(e.to_string())),
        },
    };
    Ok(Inventory {
        devices,
        installed,
        partial,
        error,
        runtime: runtime_info,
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
    let dir = cache(&app)?;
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

#[tauri::command]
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
) -> std::result::Result<(), String> {
    let mode = mode.unwrap_or(Mode::Volunteer);
    let swarm = match mode {
        Mode::Volunteer => {
            let site = site.as_deref().ok_or("Volcore site URL is required.")?;
            let origin = worker::origin(site).map_err(|e| e.to_string())?;
            Some(Swarm::new(origin).map_err(|e| e.to_string())?)
        }
        Mode::Inference => None,
    };
    source.validate().map_err(|e| e.to_string())?;
    let dir = cache(&app)?;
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
        s.status = Status {
            active: true,
            message: match mode {
                Mode::Volunteer => "Checking the active task…".into(),
                Mode::Inference => "Starting local inference…".into(),
            },
            mode: Some(mode),
            ready: false,
            endpoint: None,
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
                    result = worker::run_inference(&state, &program, &dir, source, &device, port) => result,
                }
            }
        };
        let (lease, child) = {
            let mut s = state.session.lock().unwrap();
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
        };
        slot.store(false, Ordering::SeqCst);
    });
    Ok(())
}
