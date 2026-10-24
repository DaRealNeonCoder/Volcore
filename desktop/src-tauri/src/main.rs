#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::default().build())
        .invoke_handler(tauri::generate_handler![native_status])
        .run(tauri::generate_context!())
        .expect("error while running Volcore Host");
}

fn main() {
    run();
}
