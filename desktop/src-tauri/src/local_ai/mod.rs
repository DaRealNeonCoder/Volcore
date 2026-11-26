mod hub;
mod models;
mod worker;

use super::{JobManager, SaladManager};
use models::{Device, LocalFile, Source};
use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
};
use tauri::{AppHandle, Manager, State};
use tokio::{process::Child, sync::oneshot};
use worker::Swarm;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

#[derive(Clone, Default, Serialize)]
pub struct Status {
    pub active: bool,
    pub message: String,
}

#[derive(Default)]
struct Session {
    status: Status,
    cancel: Option<oneshot::Sender<()>>,
    child: Option<Child>,
    lease: Option<String>,
}

#[derive(Default)]
pub struct Worker(Mutex<Session>);

impl Worker {
    fn message(&self, message: &str) {
        self.0.lock().unwrap().status.message = message.into();
    }
    fn set_lease(&self, lease: Option<String>) {
        self.0.lock().unwrap().lease = lease;
    }
    fn set_child(&self, child: Child) {
        self.0.lock().unwrap().child = Some(child);
    }
    fn child_exited(&self) -> Result<bool> {
        let mut s = self.0.lock().unwrap();
        Ok(match s.child.as_mut() {
            Some(child) => child.try_wait()?.is_some(),
            None => true,
        })
    }
    pub fn stop(&self) {
        let mut s = self.0.lock().unwrap();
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
pub struct Inventory {
    devices: Vec<Device>,
    installed: Vec<String>,
    partial: Vec<String>,
    error: Option<String>,
}

#[tauri::command]
pub async fn local_ai_inventory(app: AppHandle) -> std::result::Result<Inventory, String> {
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
    let (devices, error) = match worker::devices().await {
        Ok(list) if list.is_empty() => (list, Some("llama.cpp found no GPU. Install its Vulkan or CUDA build and a compatible graphics driver.".into())),
        Ok(list) => (list, None),
        Err(e) => (vec![], Some(e.to_string())),
    };
    Ok(Inventory {
        devices,
        installed,
        partial,
        error,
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
pub fn local_ai_status(state: State<'_, Arc<Worker>>) -> Status {
    state.0.lock().unwrap().status.clone()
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

#[tauri::command]
pub fn local_ai_start(
    app: AppHandle,
    state: State<'_, Arc<Worker>>,
    jobs: State<'_, JobManager>,
    salad: State<'_, Arc<SaladManager>>,
    site: String,
    source: Source,
    device: String,
) -> std::result::Result<(), String> {
    let origin = worker::origin(&site).map_err(|e| e.to_string())?;
    let swarm = Swarm::new(origin).map_err(|e| e.to_string())?;
    source.validate().map_err(|e| e.to_string())?;
    let dir = cache(&app)?;
    let salad_status = salad.status();
    if salad_status.backup_on || salad_status.salad_running {
        return Err(
            "Pause marketplace sharing and close Salad before volunteering this GPU.".into(),
        );
    }
    let state = state.inner().clone();
    let (cancel, stopped) = oneshot::channel();
    {
        let mut s = state.0.lock().unwrap();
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
            message: "Checking the active task…".into(),
        };
    }
    let slot: Arc<AtomicBool> = jobs.running.clone();
    tauri::async_runtime::spawn(async move {
        let outcome = tokio::select! {
            biased;
            _ = stopped => Ok("Local AI stopped.".to_string()),
            result = worker::run(&state, &swarm, &dir, source, &device) => result,
        };
        let (lease, child) = {
            let mut s = state.0.lock().unwrap();
            (s.lease.take(), s.child.take())
        };
        if let Some(mut child) = child {
            let _ = child.kill().await;
        }
        if let Some(token) = lease {
            swarm.release(&token).await;
        }
        let mut s = state.0.lock().unwrap();
        s.cancel = None;
        s.status = Status {
            active: false,
            message: outcome.unwrap_or_else(|e| e.to_string()),
        };
        slot.store(false, Ordering::SeqCst);
    });
    Ok(())
}
