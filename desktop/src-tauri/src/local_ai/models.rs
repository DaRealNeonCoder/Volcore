use reqwest::{header, Client, StatusCode};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use tokio::fs::{self, File, OpenOptions};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use super::{hub, Result};

#[derive(Clone, Deserialize)]
pub struct Model {
    pub name: String,
    pub repo: String,
    pub revision: String,
    pub variants: Vec<Variant>,
}

#[derive(Clone, Deserialize)]
pub struct Variant {
    pub quant: String,
    /// File name in the local cache.
    pub file: String,
    pub bytes: u64,
    pub sha256: String,
    /// Path inside the Hugging Face repository, when it differs from `file`.
    #[serde(default)]
    pub remote: Option<String>,
}

/// The model a volunteer chose, as sent by the desktop UI.
#[derive(Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Source {
    /// A model from the bundled catalog, pinned and reviewed by Volcore.
    Standard { model: String, quant: String },
    /// A single-file GGUF from a public Hugging Face repository, pinned to a commit and a file digest.
    Hub { repo: String, revision: String, file: String, sha256: String },
    /// A GGUF file already on this computer. It runs in place and is never copied.
    Local { path: String },
}

impl Source {
    pub fn validate(&self) -> Result<()> {
        match self {
            Source::Standard { model, quant } => {
                selection(model, quant)?;
            }
            Source::Hub { repo, revision, file, sha256 } => {
                if !(hub::valid_repo(repo)
                    && hub::valid_revision(revision)
                    && hub::usable_file(file)
                    && valid_sha256(sha256))
                {
                    return Err("Choose a single-file GGUF model from a public Hugging Face repository.".into());
                }
            }
            Source::Local { path } => {
                if !is_gguf_name(Path::new(path)) {
                    return Err("Choose a .gguf model file.".into());
                }
            }
        }
        Ok(())
    }

    /// The cache file a download uses, or None when Volcore does not store the model.
    pub fn cache_file(&self) -> Result<Option<String>> {
        self.validate()?;
        Ok(match self {
            Source::Standard { model, quant } => Some(selection(model, quant)?.1.file),
            Source::Hub { sha256, .. } => Some(format!("{sha256}.gguf")),
            Source::Local { .. } => None,
        })
    }
}

/// A model ready to load. `local` is set when the weights stay where they are on disk.
pub struct Resolved {
    pub model: Model,
    pub variant: Variant,
    pub local: Option<PathBuf>,
}

pub async fn resolve(
    source: &Source,
    hash_local: bool,
    update: impl Fn(String),
) -> Result<Resolved> {
    source.validate()?;
    match source {
        Source::Standard { model, quant } => {
            let (model, variant) = selection(model, quant)?;
            Ok(Resolved { model, variant, local: None })
        }
        Source::Hub { repo, revision, file, sha256 } => {
            update("Checking the file on Hugging Face…".into());
            let (model, variant) = hub::resolve(repo, revision, file, sha256).await?;
            Ok(Resolved { model, variant, local: None })
        }
        Source::Local { path } => {
            let path = PathBuf::from(path);
            let found = inspect(&path).await?;
            let sha256 = if hash_local {
                update("Hashing the local model…".into());
                // The file name stays out of the evidence: it can identify the volunteer.
                digest(&path).await?
            } else {
                String::new()
            };
            let variant = Variant {
                quant: "GGUF on this PC".into(),
                file: String::new(),
                bytes: found.bytes,
                sha256,
                remote: None,
            };
            let model = Model {
                name: "Local file".into(),
                repo: String::new(),
                revision: String::new(),
                variants: vec![variant.clone()],
            };
            Ok(Resolved { model, variant, local: Some(path) })
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalFile {
    pub name: String,
    pub path: String,
    pub bytes: u64,
}

pub fn is_gguf_name(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("gguf"))
}

/// Checks that a file exists and starts with the GGUF signature, without reading the whole file.
pub async fn inspect(path: &Path) -> Result<LocalFile> {
    if !path.is_absolute() {
        return Err("Enter the full path to the model file, such as C:\\Models\\model.gguf.".into());
    }
    if !is_gguf_name(path) {
        return Err("Choose a .gguf model file.".into());
    }
    let meta = fs::metadata(path)
        .await
        .map_err(|_| "That file does not exist or cannot be read.")?;
    if !meta.is_file() {
        return Err("Choose a model file, not a folder.".into());
    }
    let mut magic = [0u8; 4];
    File::open(path)
        .await?
        .read_exact(&mut magic)
        .await
        .map_err(|_| "This file is too small to be a GGUF model.")?;
    if &magic != b"GGUF" {
        return Err("This file is not a GGUF model.".into());
    }
    Ok(LocalFile {
        name: path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
        path: path.to_string_lossy().into_owned(),
        bytes: meta.len(),
    })
}

pub fn valid_sha256(text: &str) -> bool {
    text.len() == 64 && text.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub fn catalog() -> Vec<Model> {
    serde_json::from_str(include_str!("../../../src/local-ai-models.json"))
        .expect("bundled model catalog")
}

pub fn selection(name: &str, quant: &str) -> Result<(Model, Variant)> {
    let model = catalog()
        .into_iter()
        .find(|m| m.name == name)
        .ok_or("Unknown model")?;
    let variant = model
        .variants
        .iter()
        .find(|v| v.quant == quant)
        .ok_or("Unknown quantization")?
        .clone();
    Ok((model, variant))
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub id: String,
    pub name: String,
    pub free_mib: u64,
    pub total_mib: u64,
}

pub fn parse_devices(stdout: &str) -> Vec<Device> {
    stdout
        .lines()
        .filter_map(|line| {
            let (id, description) = line.trim().split_once(": ")?;
            let (name, memory) = description.rsplit_once(" (")?;
            let (total, free) = memory.strip_suffix(" MiB free)")?.split_once(" MiB, ")?;
            if id.is_empty()
                || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
                || id.starts_with("CPU")
            {
                return None;
            }
            Some(Device {
                id: id.into(),
                name: name.into(),
                free_mib: free.parse().ok()?,
                total_mib: total.parse().ok()?,
            })
        })
        .collect()
}

// Keep space for the 4096-token KV cache, compute buffers and the display.
pub fn required_mib(bytes: u64) -> u64 {
    bytes.div_ceil(1 << 20) + 1536
}

pub fn cache_lock(dir: &Path) -> Result<std::fs::File> {
    std::fs::create_dir_all(dir)?;
    let lock = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(dir.join(".lock"))?;
    lock.try_lock()
        .map_err(|_| "Another Volcore Host is using this model cache.")?;
    Ok(lock)
}

pub async fn digest(path: &Path) -> Result<String> {
    let mut input = File::open(path).await?;
    let mut hash = Sha256::new();
    let mut buffer = vec![0; 1024 * 1024];
    loop {
        let n = input.read(&mut buffer).await?;
        if n == 0 {
            break;
        }
        hash.update(&buffer[..n]);
    }
    Ok(format!("{:x}", hash.finalize()))
}

async fn verified(file: &Path, expected_bytes: u64, expected_sha256: &str) -> Result<bool> {
    if fs::metadata(file).await?.len() != expected_bytes {
        return Ok(false);
    }
    Ok(digest(file).await? == expected_sha256)
}

/// Downloads an HTTPS resource to `dest`, verifying exact byte length and SHA-256 before moving it into place.
#[allow(clippy::too_many_arguments)]
pub async fn download_verified(
    url: &str,
    part: &Path,
    dest: &Path,
    expected_bytes: u64,
    expected_sha256: &str,
    label: &str,
    resume: bool,
    update: impl Fn(String),
) -> Result<()> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).await?;
    }
    let mut offset = if resume {
        match fs::metadata(part).await {
            Ok(m) => m.len(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => 0,
            Err(e) => return Err(e.into()),
        }
    } else {
        let _ = fs::remove_file(part).await;
        0
    };
    if offset > expected_bytes {
        fs::remove_file(part).await?;
        offset = 0;
    }
    if offset < expected_bytes {
        let client = Client::builder()
            .https_only(true)
            .connect_timeout(std::time::Duration::from_secs(15))
            .read_timeout(std::time::Duration::from_secs(60))
            .build()?;
        let mut request = client.get(url);
        if offset != 0 {
            request = request.header(header::RANGE, format!("bytes={offset}-"));
        }
        let mut response = request.send().await?.error_for_status()?;
        if response.status() == StatusCode::PARTIAL_CONTENT {
            let expected = format!("bytes {offset}-{}/{}", expected_bytes - 1, expected_bytes);
            if response
                .headers()
                .get(header::CONTENT_RANGE)
                .and_then(|v| v.to_str().ok())
                != Some(expected.as_str())
            {
                return Err("Download host returned an unexpected byte range.".into());
            }
        } else if response.status() == StatusCode::OK {
            offset = 0;
        } else {
            return Err("Unexpected download response.".into());
        }
        let mut output = OpenOptions::new()
            .create(true)
            .write(true)
            .append(offset != 0)
            .truncate(offset == 0)
            .open(part)
            .await?;
        let mut percent = u64::MAX;
        while let Some(bytes) = response.chunk().await? {
            offset += bytes.len() as u64;
            if offset > expected_bytes {
                return Err("Download exceeded the pinned size.".into());
            }
            output.write_all(&bytes).await?;
            let next = offset * 100 / expected_bytes;
            if next != percent {
                update(format!("Downloading {label} · {next}%"));
                percent = next;
            }
        }
        output.flush().await?;
        if offset != expected_bytes {
            return Err("Download interrupted. Start again to resume.".into());
        }
    }
    update(format!("Verifying {label}…"));
    if !verified(part, expected_bytes, expected_sha256).await? {
        fs::remove_file(part).await?;
        return Err(format!("Downloaded {label} failed SHA-256 verification.").into());
    }
    fs::rename(part, dest).await?;
    Ok(())
}

pub async fn prepare(
    dir: &Path,
    model: &Model,
    v: &Variant,
    update: impl Fn(String),
) -> Result<PathBuf> {
    let path = dir.join(&v.file);
    if fs::try_exists(&path).await? {
        update("Verifying cached weights…".into());
        if verified(&path, v.bytes, &v.sha256).await? {
            return Ok(path);
        }
        return Err(
            "Cached weights failed verification. Remove this download and try again.".into(),
        );
    }
    let part = path.with_extension("gguf.part");
    let url = format!(
        "https://huggingface.co/{}/resolve/{}/{}",
        model.repo,
        model.revision,
        v.remote.as_deref().unwrap_or(&v.file)
    );
    download_verified(&url, &part, &path, v.bytes, &v.sha256, &v.file, true, update).await?;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn pins_and_memory_budgets() {
        let models = catalog();
        assert_eq!(models.len(), 5);
        for m in models {
            assert_eq!(m.revision.len(), 40);
            for v in m.variants {
                assert_eq!(v.sha256.len(), 64);
                assert!(!v.file.contains('/'));
            }
        }
        let (_, q4) = selection("Qwen3-14B", "Q4_K_M").unwrap();
        let (_, q8) = selection("Qwen3-14B", "Q8_0").unwrap();
        assert!(required_mib(q4.bytes) < 14 * 1024);
        assert!(required_mib(q8.bytes) > 16 * 1024);
        let devices =
            parse_devices("Available devices:\n  CUDA0: NVIDIA GPU (16384 MiB, 14010 MiB free)\n");
        assert_eq!(devices[0].free_mib, 14010);
    }

    #[test]
    fn hub_and_local_sources_reject_path_tricks() {
        let sha = "a".repeat(64);
        let hub_file = |file: &str| Source::Hub {
            repo: "owner/model".into(),
            revision: "b".repeat(40),
            file: file.into(),
            sha256: sha.clone(),
        };
        assert!(hub_file("model.Q4_K_M.gguf").validate().is_ok());
        assert!(hub_file("../escape.gguf").validate().is_err());
        assert!(hub_file("model.bin").validate().is_err());
        let bad_digest = Source::Hub {
            repo: "owner/model".into(),
            revision: "b".repeat(40),
            file: "model.gguf".into(),
            sha256: "../x".into(),
        };
        assert!(bad_digest.validate().is_err());
        let bad_revision = Source::Hub {
            repo: "owner/model".into(),
            revision: "main".into(),
            file: "model.gguf".into(),
            sha256: sha.clone(),
        };
        assert!(bad_revision.validate().is_err());
        assert_eq!(
            hub_file("model.gguf").cache_file().unwrap(),
            Some(format!("{sha}.gguf"))
        );
        let local = Source::Local { path: "C:/models/model.gguf".into() };
        assert_eq!(local.cache_file().unwrap(), None);
        assert!(Source::Local { path: "C:/models/model.bin".into() }
            .validate()
            .is_err());
    }

    #[test]
    fn inspects_gguf_files_by_their_signature() {
        let dir = std::env::temp_dir();
        let good = dir.join(format!("volcore-test-{}.gguf", Uuid::new_v4()));
        let bad = dir.join(format!("volcore-test-{}.gguf", Uuid::new_v4()));
        std::fs::write(&good, b"GGUF0000").unwrap();
        std::fs::write(&bad, b"not a model").unwrap();
        let found = tauri::async_runtime::block_on(inspect(&good)).unwrap();
        assert_eq!(found.bytes, 8);
        assert!(tauri::async_runtime::block_on(inspect(&bad)).is_err());
        let _ = std::fs::remove_file(&good);
        let _ = std::fs::remove_file(&bad);
    }
}
