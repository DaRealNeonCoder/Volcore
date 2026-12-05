// Locates, downloads, verifies, and extracts the pinned llama.cpp server runtime
// so users can run Local AI without manual archive extraction or PATH edits.

use super::{
    models::{cache_lock, download_verified, valid_sha256},
    Result,
};
use serde::Serialize;
use std::{
    env, fs,
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
};
use tauri::{AppHandle, Manager};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Origin {
    Bundled,
    AppManaged,
    SystemPath,
}

#[derive(Clone, Default)]
pub struct InstallStatus {
    pub installing: bool,
    pub message: String,
    pub error: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeInfo {
    pub installed: bool,
    pub source: Option<Origin>,
    pub can_install: bool,
    pub installing: bool,
    pub message: String,
    pub error: Option<String>,
    pub download_label: Option<String>,
    pub download_bytes: Option<u64>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Resolved {
    pub program: PathBuf,
    pub origin: Origin,
}

#[derive(Clone, Copy, Debug)]
pub struct Spec {
    pub label: &'static str,
    pub url: &'static str,
    pub file: &'static str,
    pub bytes: u64,
    pub sha256: &'static str,
    pub binary: &'static str,
}

/// Pinned llama.cpp Vulkan builds matching the tested release documented by Volcore.
pub fn spec_for(os: &str, arch: &str) -> Option<Spec> {
    match (os, arch) {
        ("windows", "x86_64") => Some(Spec {
            label: "Windows x64 Vulkan · b12655",
            url: "https://github.com/ggml-org/llama.cpp/releases/download/b12655/llama-b12655-bin-win-vulkan-x64.zip",
            file: "llama-b12655-bin-win-vulkan-x64.zip",
            bytes: 38_940_888,
            sha256: "099382dff04050afd8f86e01f40c2c7f914117ba0bc21a78dea92a7f3cfca4c5",
            binary: "llama-server.exe",
        }),
        ("windows", "aarch64") => Some(Spec {
            label: "Windows ARM64 Vulkan · b12655",
            url: "https://github.com/ggml-org/llama.cpp/releases/download/b12655/llama-b12655-bin-win-vulkan-arm64.zip",
            file: "llama-b12655-bin-win-vulkan-arm64.zip",
            bytes: 26_602_783,
            sha256: "0fb4b6640a4761eae9c63f65b22523a3b0b8469230d6fa5c2399d4892db4f326",
            binary: "llama-server.exe",
        }),
        _ => None,
    }
}

pub fn current_spec() -> Option<Spec> {
    spec_for(env::consts::OS, env::consts::ARCH)
}

pub fn binary_name() -> &'static str {
    if cfg!(windows) {
        "llama-server.exe"
    } else {
        "llama-server"
    }
}

pub fn managed_dir(app: &AppHandle) -> Result<PathBuf> {
    Ok(app.path().app_local_data_dir()?.join("llama-cpp"))
}

fn resolve_from_candidates(
    bundled_dirs: &[PathBuf],
    app_managed_dir: Option<&Path>,
    path_dirs: &[PathBuf],
    binary: &str,
) -> Option<Resolved> {
    for dir in bundled_dirs {
        let candidate = dir.join(binary);
        if candidate.is_file() {
            return Some(Resolved {
                program: candidate,
                origin: Origin::Bundled,
            });
        }
    }
    if let Some(dir) = app_managed_dir {
        let candidate = dir.join(binary);
        if candidate.is_file() {
            return Some(Resolved {
                program: candidate,
                origin: Origin::AppManaged,
            });
        }
    }
    for dir in path_dirs {
        if dir.as_os_str().is_empty() {
            continue;
        }
        let candidate = dir.join(binary);
        if candidate.is_file() {
            return Some(Resolved {
                program: candidate,
                origin: Origin::SystemPath,
            });
        }
    }
    None
}

/// Resolves the `llama-server` executable in priority order: bundled, app-managed install, then PATH.
pub fn resolve(app: &AppHandle) -> Option<Resolved> {
    let mut bundled = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        bundled.push(res_dir.join("resources").join("llama-cpp"));
        bundled.push(res_dir.join("llama-cpp"));
        bundled.push(res_dir.join("resources"));
        bundled.push(res_dir);
    }
    if let Ok(exe) = env::current_exe() {
        if let Some(parent) = exe.parent() {
            bundled.push(parent.join("llama-cpp"));
        }
    }
    let managed = managed_dir(app).ok();
    let path_dirs: Vec<PathBuf> = env::var_os("PATH")
        .map(|val| env::split_paths(&val).collect())
        .unwrap_or_default();
    resolve_from_candidates(&bundled, managed.as_deref(), &path_dirs, binary_name())
}

pub fn info(app: &AppHandle, state: &Mutex<InstallStatus>) -> RuntimeInfo {
    let resolved = resolve(app);
    let spec = current_spec();
    let status = state.lock().unwrap_or_else(|p| p.into_inner()).clone();
    RuntimeInfo {
        installed: resolved.is_some(),
        source: resolved.map(|r| r.origin),
        can_install: spec.is_some(),
        installing: status.installing,
        message: status.message,
        error: status.error,
        download_label: spec.map(|s| s.label.to_string()),
        download_bytes: spec.map(|s| s.bytes),
    }
}

fn tar_command() -> Command {
    #[cfg(windows)]
    let program = {
        let root = env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
        PathBuf::from(root).join("System32").join("tar.exe")
    };
    #[cfg(not(windows))]
    let program = PathBuf::from("tar");

    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Validates a relative archive path to block absolute targets, drives, NUL bytes, and parent traversal.
pub fn safe_archive_entry(raw: &str) -> bool {
    let trimmed = raw.trim_end_matches('\r');
    let stripped = trimmed.trim_end_matches(['/', '\\']);
    if stripped.is_empty()
        || stripped.starts_with('/')
        || stripped.starts_with('\\')
        || stripped.contains('\0')
        || stripped.contains(':')
    {
        return false;
    }
    stripped
        .split(['/', '\\'])
        .all(|seg| !seg.is_empty() && seg != "." && seg != "..")
}

fn validate_tar_listing(tf_stdout: &str, tvf_stdout: &str) -> Result<()> {
    let mut count = 0usize;
    for line in tf_stdout.lines() {
        let entry = line.trim_end_matches('\r');
        if entry.is_empty() {
            continue;
        }
        if !safe_archive_entry(entry) {
            return Err("Runtime archive contains an unsafe file path.".into());
        }
        count += 1;
    }
    if count == 0 {
        return Err("Runtime archive is empty.".into());
    }
    for line in tvf_stdout.lines() {
        let entry = line.trim_end_matches('\r');
        if entry.is_empty() {
            continue;
        }
        if !(entry.starts_with('-') || entry.starts_with('d')) {
            return Err("Runtime archive contains unsupported link entries.".into());
        }
    }
    Ok(())
}

fn locate_binary_dir(staging: &Path, binary: &str) -> Result<PathBuf> {
    if staging.join(binary).is_file() {
        return Ok(staging.to_path_buf());
    }
    for entry in fs::read_dir(staging)?.flatten() {
        let path = entry.path();
        if path.is_dir() && path.join(binary).is_file() {
            return Ok(path);
        }
    }
    Err(format!("Runtime archive did not contain {binary}.").into())
}

fn extract_verified_archive(archive: &Path, data_root: &Path, install_dir: &Path, binary: &str) -> Result<()> {
    let tf = tar_command().arg("-tf").arg(archive).output()?;
    if !tf.status.success() {
        return Err("Could not inspect runtime archive contents.".into());
    }
    let tvf = tar_command().arg("-tvf").arg(archive).output()?;
    if !tvf.status.success() {
        return Err("Could not verify runtime archive permissions.".into());
    }
    validate_tar_listing(
        &String::from_utf8_lossy(&tf.stdout),
        &String::from_utf8_lossy(&tvf.stdout),
    )?;

    let staging = data_root.join("llama-cpp.staging");
    if staging.exists() {
        fs::remove_dir_all(&staging)?;
    }
    fs::create_dir_all(&staging)?;

    let extract = tar_command()
        .arg("-xf")
        .arg(archive)
        .arg("-C")
        .arg(&staging)
        .output()?;
    if !extract.status.success() {
        let _ = fs::remove_dir_all(&staging);
        return Err("Failed to extract the llama.cpp runtime archive.".into());
    }

    let source_dir = match locate_binary_dir(&staging, binary) {
        Ok(dir) => dir,
        Err(e) => {
            let _ = fs::remove_dir_all(&staging);
            return Err(e);
        }
    };

    let backup = data_root.join("llama-cpp.backup");
    if backup.exists() {
        let _ = fs::remove_dir_all(&backup);
    }
    let moved_old = if install_dir.exists() {
        fs::rename(install_dir, &backup).map_err(|_| {
            "Could not replace existing llama.cpp files. Stop any running llama-server process and try again."
        })?;
        true
    } else {
        false
    };
    if let Err(e) = fs::rename(&source_dir, install_dir) {
        if moved_old {
            let _ = fs::rename(&backup, install_dir);
        }
        let _ = fs::remove_dir_all(&staging);
        return Err(format!("Could not finish installing llama.cpp: {e}").into());
    }
    if moved_old {
        let _ = fs::remove_dir_all(&backup);
    }
    if staging.exists() {
        let _ = fs::remove_dir_all(&staging);
    }
    Ok(())
}

/// Downloads, SHA-256 checks, and atomically installs `llama.cpp` inside Volcore Host's data directory.
pub async fn install(
    data_root: PathBuf,
    install_dir: PathBuf,
    spec: Spec,
    update: impl Fn(String),
) -> Result<PathBuf> {
    if !valid_sha256(spec.sha256) || !spec.url.starts_with("https://") {
        return Err("Runtime download specification is invalid.".into());
    }
    fs::create_dir_all(&data_root)?;
    let _lock = cache_lock(&data_root)?;
    let part = data_root.join(format!("{}.part", spec.file));
    let archive = data_root.join(spec.file);
    download_verified(
        spec.url,
        &part,
        &archive,
        spec.bytes,
        spec.sha256,
        "llama.cpp",
        true,
        &update,
    )
    .await?;

    update("Extracting llama.cpp…".into());
    let archive_for_extract = archive.clone();
    let root_for_extract = data_root.clone();
    let install_for_extract = install_dir.clone();
    let extract_result = tokio::task::spawn_blocking(move || {
        extract_verified_archive(&archive_for_extract, &root_for_extract, &install_for_extract, spec.binary)
    })
    .await
    .map_err(|e| format!("Runtime extraction task failed: {e}"))?;
    let _ = fs::remove_file(&archive);
    extract_result?;

    Ok(install_dir.join(spec.binary))
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn spec_pins_have_valid_https_and_sha256() {
        for (os, arch) in [("windows", "x86_64"), ("windows", "aarch64")] {
            let spec = spec_for(os, arch).expect("pinned Windows spec");
            assert!(spec.url.starts_with("https://"));
            assert!(valid_sha256(spec.sha256));
            assert!(spec.bytes > 1_000_000);
            assert_eq!(spec.binary, "llama-server.exe");
        }
    }

    #[test]
    fn safe_archive_entry_rejects_traversal_and_special_paths() {
        assert!(safe_archive_entry("llama-server.exe"));
        assert!(safe_archive_entry("bin/ggml-vulkan.dll"));
        assert!(safe_archive_entry("subdir/"));
        assert!(!safe_archive_entry(""));
        assert!(!safe_archive_entry("../evil.dll"));
        assert!(!safe_archive_entry("a/../evil.dll"));
        assert!(!safe_archive_entry("/abs/path.dll"));
        assert!(!safe_archive_entry("\\abs\\path.dll"));
        assert!(!safe_archive_entry("C:\\Windows\\evil.dll"));
        assert!(!safe_archive_entry("./current.dll"));
    }

    #[test]
    fn validate_tar_listing_blocks_symlinks_and_empty_archives() {
        assert!(validate_tar_listing(
            "llama-server.exe\n",
            "-rwxr-xr-x 0 0 0 1024 Jan 01 00:00 llama-server.exe\n"
        )
        .is_ok());
        assert!(validate_tar_listing("", "").is_err());
        assert!(validate_tar_listing(
            "link.dll\n",
            "lrwxrwxrwx 0 0 0 0 Jan 01 00:00 link.dll -> /etc/passwd\n"
        )
        .is_err());
        assert!(validate_tar_listing(
            "../escape.dll\n",
            "-rw-r--r-- 0 0 0 12 Jan 01 00:00 ../escape.dll\n"
        )
        .is_err());
    }

    #[test]
    fn resolve_prefers_bundled_then_app_managed_then_path() {
        let base = env::temp_dir().join(format!("volcore-rt-{}", Uuid::new_v4()));
        let bundled = base.join("bundled");
        let managed = base.join("managed");
        let path_dir = base.join("path");
        fs::create_dir_all(&bundled).unwrap();
        fs::create_dir_all(&managed).unwrap();
        fs::create_dir_all(&path_dir).unwrap();

        let bin = "llama-server.exe";
        fs::write(path_dir.join(bin), b"path").unwrap();
        let r = resolve_from_candidates(&[bundled.clone()], Some(&managed), &[path_dir.clone()], bin).unwrap();
        assert_eq!(r.origin, Origin::SystemPath);

        fs::write(managed.join(bin), b"managed").unwrap();
        let r = resolve_from_candidates(&[bundled.clone()], Some(&managed), &[path_dir.clone()], bin).unwrap();
        assert_eq!(r.origin, Origin::AppManaged);

        fs::write(bundled.join(bin), b"bundled").unwrap();
        let r = resolve_from_candidates(&[bundled.clone()], Some(&managed), &[path_dir.clone()], bin).unwrap();
        assert_eq!(r.origin, Origin::Bundled);

        let _ = fs::remove_dir_all(&base);
    }
}
