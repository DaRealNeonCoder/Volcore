//! Capability detection for bundled, managed, or user-provided llama.cpp binaries.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime};
use tokio::time::timeout;

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeCapabilities {
    pub version_line: String,
    pub build_number: Option<u32>,
    pub has_fit: bool,
    pub has_fit_target: bool,
    pub has_no_kv_offload: bool,
    pub has_cache_type_k: bool,
    pub has_cache_type_v: bool,
    pub has_flash_attn: bool,
    pub has_load_mode: bool,
    pub has_lazy_mode: bool,
    pub has_no_repack: bool,
    pub has_cache_ram: bool,
    pub has_cpu_moe: bool,
    pub has_n_cpu_moe: bool,
    pub has_moe_cache_mib: bool,
    pub has_slot_save_path: bool,
    pub has_device_none: bool,
    pub fit_params_bin: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct CacheKey {
    path: PathBuf,
    len: u64,
    modified: Option<SystemTime>,
}

static CAP_CACHE: OnceLock<Mutex<HashMap<CacheKey, RuntimeCapabilities>>> = OnceLock::new();

fn cache() -> &'static Mutex<HashMap<CacheKey, RuntimeCapabilities>> {
    CAP_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn cache_key(program: &Path) -> CacheKey {
    let meta = std::fs::metadata(program).ok();
    CacheKey {
        path: program.to_path_buf(),
        len: meta.as_ref().map(|m| m.len()).unwrap_or(0),
        modified: meta.and_then(|m| m.modified().ok()),
    }
}

pub fn parse_capabilities(version_out: &str, help_out: &str, fit_params_bin: Option<PathBuf>) -> RuntimeCapabilities {
    let version_line = version_out
        .lines()
        .find(|l| !l.trim().is_empty())
        .map(|l| l.trim().to_string())
        .unwrap_or_default();

    let build_number = version_out.split("build ").nth(1).and_then(|rest| {
        let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
        digits.parse::<u32>().ok()
    });

    RuntimeCapabilities {
        version_line,
        build_number,
        has_fit: help_out.contains("--fit "),
        has_fit_target: help_out.contains("--fit-target"),
        has_no_kv_offload: help_out.contains("--no-kv-offload"),
        has_cache_type_k: help_out.contains("--cache-type-k"),
        has_cache_type_v: help_out.contains("--cache-type-v"),
        has_flash_attn: help_out.contains("--flash-attn"),
        has_load_mode: help_out.contains("--load-mode"),
        has_lazy_mode: help_out.contains("--lazy-mode"),
        has_no_repack: help_out.contains("--no-repack"),
        has_cache_ram: help_out.contains("--cache-ram"),
        has_cpu_moe: help_out.contains("--cpu-moe"),
        has_n_cpu_moe: help_out.contains("--n-cpu-moe"),
        has_moe_cache_mib: help_out.contains("--moe-cache-mib"),
        has_slot_save_path: help_out.contains("--slot-save-path"),
        has_device_none: help_out.contains("--device "),
        fit_params_bin: fit_params_bin.map(|p| p.to_string_lossy().into_owned()),
    }
}

fn find_fit_params(program: &Path) -> Option<PathBuf> {
    let name = if cfg!(windows) {
        "llama-fit-params.exe"
    } else {
        "llama-fit-params"
    };
    let candidate = program.parent()?.join(name);
    candidate.is_file().then_some(candidate)
}

fn base_command(program: &Path) -> tokio::process::Command {
    let mut cmd = tokio::process::Command::new(program);
    if let Some(dir) = program.parent().filter(|p| !p.as_os_str().is_empty()) {
        cmd.current_dir(dir);
    }
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);
    cmd
}

pub async fn probe(program: &Path) -> RuntimeCapabilities {
    let key = cache_key(program);
    if let Some(hit) = cache().lock().unwrap_or_else(|p| p.into_inner()).get(&key).cloned() {
        return hit;
    }

    let ver_fut = timeout(
        Duration::from_secs(10),
        base_command(program).arg("--version").output(),
    );
    let help_fut = timeout(
        Duration::from_secs(10),
        base_command(program).arg("--help").output(),
    );

    let (ver_res, help_res) = tokio::join!(ver_fut, help_fut);
    let ver_str = match ver_res {
        Ok(Ok(out)) => format!(
            "{}\n{}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        ),
        _ => String::new(),
    };
    let help_str = match help_res {
        Ok(Ok(out)) => format!(
            "{}\n{}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        ),
        _ => String::new(),
    };

    let caps = parse_capabilities(&ver_str, &help_str, find_fit_params(program));
    cache()
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .insert(key, caps.clone());
    caps
}

#[derive(Clone, Debug)]
pub struct FitParamsEstimate {
    pub gpu_model_mib: u64,
    pub gpu_context_mib: u64,
    pub gpu_compute_mib: u64,
    pub host_model_mib: u64,
    pub host_context_mib: u64,
    pub host_compute_mib: u64,
    pub fitted_ngl: Option<i32>,
}

/// Runs `llama-fit-params --fit-print on` with a short timeout to get llama.cpp's own
/// device/host allocation estimate for a local GGUF file.
pub async fn run_fit_params(
    fit_bin: &Path,
    model_path: &Path,
    device_id: Option<&str>,
    ctx_size: u32,
    fit_target_mib: Option<u64>,
) -> Option<FitParamsEstimate> {
    let mut cmd = base_command(fit_bin);
    cmd.arg("-m")
        .arg(model_path)
        .args(["--ctx-size", &ctx_size.to_string(), "--fit-print", "on"]);
    if let Some(dev) = device_id {
        cmd.args(["--device", dev]);
    } else {
        cmd.args(["--device", "none"]);
    }
    if let Some(target) = fit_target_mib {
        cmd.args(["--fit-target", &target.to_string()]);
    }
    let out = timeout(Duration::from_secs(15), cmd.output()).await.ok()?.ok()?;
    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
    parse_fit_params_output(&combined, device_id)
}

pub fn parse_fit_params_output(text: &str, device_id: Option<&str>) -> Option<FitParamsEstimate> {
    let mut est = FitParamsEstimate {
        gpu_model_mib: 0,
        gpu_context_mib: 0,
        gpu_compute_mib: 0,
        host_model_mib: 0,
        host_context_mib: 0,
        host_compute_mib: 0,
        fitted_ngl: None,
    };
    let mut saw_row = false;
    for line in text.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() == 4 {
            if let (Ok(m), Ok(c), Ok(comp)) = (
                parts[1].parse::<u64>(),
                parts[2].parse::<u64>(),
                parts[3].parse::<u64>(),
            ) {
                if parts[0].eq_ignore_ascii_case("Host") {
                    est.host_model_mib = m;
                    est.host_context_mib = c;
                    est.host_compute_mib = comp;
                    saw_row = true;
                } else if device_id.is_some_and(|d| parts[0].eq_ignore_ascii_case(d)) {
                    est.gpu_model_mib = m;
                    est.gpu_context_mib = c;
                    est.gpu_compute_mib = comp;
                    saw_row = true;
                }
            }
        }
        if let Some(pos) = line.find("-ngl ") {
            let rest = &line[pos + 5..];
            if let Some(tok) = rest.split_whitespace().next() {
                if let Ok(ngl) = tok.parse::<i32>() {
                    est.fitted_ngl = Some(ngl);
                }
            }
        }
    }
    saw_row.then_some(est)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_b12655_version_and_fit_output() {
        let ver = "version: 1.0.0-dev (build 12655, commit 969d73331)\nbuilt with Clang 22.1.8";
        let help = "--fit [on|off] --fit-target MiB --no-kv-offload --cache-type-k --cache-type-v --flash-attn --load-mode --lazy-mode --no-repack --cache-ram --cpu-moe --n-cpu-moe --moe-cache-mib --slot-save-path --device ";
        let caps = parse_capabilities(ver, help, None);
        assert_eq!(caps.build_number, Some(12655));
        assert!(caps.has_fit && caps.has_no_kv_offload && caps.has_lazy_mode);

        let fit_out = "Vulkan0 934 112 312\nHost 125 0 16\n-c 4096 -ngl -1\n";
        let parsed = parse_fit_params_output(fit_out, Some("Vulkan0")).unwrap();
        assert_eq!(parsed.gpu_model_mib, 934);
        assert_eq!(parsed.gpu_context_mib, 112);
        assert_eq!(parsed.gpu_compute_mib, 312);
        assert_eq!(parsed.host_model_mib, 125);
        assert_eq!(parsed.fitted_ngl, Some(-1));
    }
}
