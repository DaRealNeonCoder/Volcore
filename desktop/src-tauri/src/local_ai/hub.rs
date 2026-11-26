// Lists and pins single-file GGUF models from public Hugging Face repositories.
// Every download is tied to a commit and to the SHA-256 that Hugging Face publishes for the file.

use super::{
    models::{valid_sha256, Model, Variant},
    Result,
};
use reqwest::{Client, StatusCode};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;

const API: &str = "https://huggingface.co/api/models";

/// The usable GGUF files in a repository, listed at one commit.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Lookup {
    pub repo: String,
    pub revision: String,
    pub files: Vec<HubFile>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HubFile {
    pub path: String,
    pub bytes: u64,
    pub sha256: String,
}

#[derive(Deserialize)]
struct Repo {
    sha: String,
    #[serde(default)]
    private: bool,
    // Hugging Face reports `false` for open repositories and "auto" or "manual" for gated ones.
    #[serde(default)]
    gated: Value,
}

#[derive(Deserialize)]
struct Entry {
    #[serde(rename = "type")]
    kind: String,
    path: String,
    #[serde(default)]
    lfs: Option<Lfs>,
}

#[derive(Deserialize)]
struct Lfs {
    oid: String,
    size: u64,
}

pub async fn lookup(repo: &str) -> Result<Lookup> {
    if !valid_repo(repo) {
        return Err("Enter a Hugging Face repository as owner/name.".into());
    }
    let http = client()?;
    let info: Repo = get_json(&http, &format!("{API}/{repo}")).await?;
    check_access(&info)?;
    if !valid_revision(&info.sha) {
        return Err("Hugging Face returned an unexpected revision.".into());
    }
    let entries: Vec<Entry> =
        get_json(&http, &format!("{API}/{repo}/tree/{}?recursive=true", info.sha)).await?;
    let files = files_from_tree(entries);
    if files.is_empty() {
        return Err("This repository has no single-file GGUF models that Volcore can download.".into());
    }
    Ok(Lookup {
        repo: repo.into(),
        revision: info.sha,
        files,
    })
}

/// Confirms that a chosen file is still at its pinned commit with the digest the volunteer saw.
pub async fn resolve(
    repo: &str,
    revision: &str,
    path: &str,
    sha256: &str,
) -> Result<(Model, Variant)> {
    if !(valid_repo(repo) && valid_revision(revision) && usable_file(path) && valid_sha256(sha256)) {
        return Err("The chosen Hugging Face file is not valid.".into());
    }
    let http = client()?;
    let entries: Vec<Entry> =
        get_json(&http, &format!("{API}/{repo}/tree/{revision}?recursive=true")).await?;
    let file = files_from_tree(entries)
        .into_iter()
        .find(|f| f.path == path && f.sha256 == sha256)
        .ok_or("That file is not in the repository at this revision. Look it up again.")?;
    let variant = Variant {
        quant: stem(&file.path),
        file: format!("{}.gguf", file.sha256),
        bytes: file.bytes,
        sha256: file.sha256,
        remote: Some(file.path),
    };
    let model = Model {
        name: repo.rsplit('/').next().unwrap_or(repo).into(),
        repo: repo.into(),
        revision: revision.into(),
        variants: vec![variant.clone()],
    };
    Ok((model, variant))
}

fn files_from_tree(entries: Vec<Entry>) -> Vec<HubFile> {
    let mut files: Vec<HubFile> = entries
        .into_iter()
        .filter_map(|e| {
            let lfs = e.lfs?;
            let keep = e.kind == "file" && usable_file(&e.path) && valid_sha256(&lfs.oid);
            keep.then_some(HubFile {
                path: e.path,
                bytes: lfs.size,
                sha256: lfs.oid,
            })
        })
        .collect();
    files.sort_by(|a, b| a.bytes.cmp(&b.bytes).then_with(|| a.path.cmp(&b.path)));
    files
}

fn check_access(info: &Repo) -> Result<()> {
    let open = matches!(info.gated, Value::Bool(false) | Value::Null);
    if info.private || !open {
        return Err(
            "This repository is private or needs access approval, so Volcore cannot download it."
                .into(),
        );
    }
    Ok(())
}

pub fn valid_repo(repo: &str) -> bool {
    let mut parts = repo.split('/');
    match (parts.next(), parts.next(), parts.next()) {
        (Some(owner), Some(name), None) => segment(owner) && segment(name),
        _ => false,
    }
}

fn segment(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= 96
        && !text.starts_with('.')
        && text
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
}

/// A full commit ID. Branch names and tags can move, so they are never accepted.
pub fn valid_revision(text: &str) -> bool {
    text.len() == 40 && text.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// A single-file model Volcore can load: a plain relative path ending in .gguf,
/// and not a split shard or a vision projector.
pub fn usable_file(path: &str) -> bool {
    valid_file(path) && !is_split(path) && !is_projector(path)
}

fn valid_file(path: &str) -> bool {
    path.len() <= 512
        && path.to_ascii_lowercase().ends_with(".gguf")
        && path.split('/').all(|seg| {
            !seg.is_empty()
                && seg != "."
                && seg != ".."
                && seg
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
        })
}

// Split models ("name-00001-of-00002.gguf") need every shard, which this flow does not fetch.
fn is_split(path: &str) -> bool {
    let stem = path.rsplit_once('.').map_or(path, |(stem, _)| stem);
    let Some((head, total)) = stem.rsplit_once("-of-") else {
        return false;
    };
    let Some((_, index)) = head.rsplit_once('-') else {
        return false;
    };
    let digits = |text: &str| text.len() == 5 && text.bytes().all(|b| b.is_ascii_digit());
    digits(index) && digits(total)
}

// Vision projectors (mmproj files) are not language models.
fn is_projector(path: &str) -> bool {
    path.to_ascii_lowercase().contains("mmproj")
}

fn stem(path: &str) -> String {
    let file = path.rsplit('/').next().unwrap_or(path);
    file.rsplit_once('.')
        .map_or(file, |(stem, _)| stem)
        .to_string()
}

fn client() -> Result<Client> {
    Ok(Client::builder()
        .https_only(true)
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(30))
        .build()?)
}

async fn get_json<T: DeserializeOwned>(http: &Client, url: &str) -> Result<T> {
    let res = http.get(url).send().await?;
    let status = res.status();
    if status.is_success() {
        return Ok(res.json().await?);
    }
    Err(if status == StatusCode::NOT_FOUND {
        "No public Hugging Face repository has that name.".into()
    } else if status == StatusCode::UNAUTHORIZED || status == StatusCode::FORBIDDEN {
        "This repository needs access approval, so Volcore cannot download it.".into()
    } else if status == StatusCode::TOO_MANY_REQUESTS {
        "Hugging Face is rate limiting requests. Try again in a few minutes.".into()
    } else {
        format!("Hugging Face returned HTTP {status}.").into()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const SHA: &str = "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e";

    #[test]
    fn repository_and_revision_names_are_strict() {
        assert!(valid_repo("Qwen/Qwen3-4B-GGUF"));
        assert!(valid_repo("owner.name/model_v1.2"));
        for bad in ["", "Qwen", "a/b/c", "../etc", ".hidden/x", "owner/", "owner/na me", "owner/na?me=1"] {
            assert!(!valid_repo(bad), "{bad}");
        }
        assert!(valid_revision(&"b".repeat(40)));
        assert!(!valid_revision("main"));
        assert!(!valid_revision(&"B".repeat(40)));
    }

    #[test]
    fn only_plain_single_file_gguf_names_are_offered() {
        assert!(usable_file("Qwen3-4B-Q4_K_M.gguf"));
        assert!(usable_file("quant/model.Q8_0.gguf"));
        for bad in ["../escape.gguf", "/abs.gguf", "dir\\x.gguf", "model.bin", "a b.gguf", "a//b.gguf"] {
            assert!(!usable_file(bad), "{bad}");
        }
        assert!(!usable_file("model-00001-of-00002.gguf"));
        assert!(!usable_file("mmproj-model-f16.gguf"));
    }

    #[test]
    fn tree_listing_keeps_only_verifiable_single_files() {
        let entries: Vec<Entry> = serde_json::from_str(&format!(
            r#"[
                {{"type":"directory","path":"onnx"}},
                {{"type":"file","path":"README.md"}},
                {{"type":"file","path":"tiny.gguf"}},
                {{"type":"file","path":"Model-Q8_0.gguf","lfs":{{"oid":"{SHA}","size":8709518112}}}},
                {{"type":"file","path":"Model-Q4_K_M.gguf","lfs":{{"oid":"{SHA}","size":5027783488}}}},
                {{"type":"file","path":"Model-00001-of-00002.gguf","lfs":{{"oid":"{SHA}","size":1}}}},
                {{"type":"file","path":"mmproj-f16.gguf","lfs":{{"oid":"{SHA}","size":1}}}}
            ]"#
        ))
        .unwrap();
        let files = files_from_tree(entries);
        let paths: Vec<&str> = files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(paths, ["Model-Q4_K_M.gguf", "Model-Q8_0.gguf"]);
        assert_eq!(files[0].bytes, 5027783488);
        assert_eq!(files[0].sha256, SHA);
    }

    #[test]
    fn gated_and_private_repositories_are_refused() {
        let open: Repo = serde_json::from_str(r#"{"sha":"x","private":false,"gated":false}"#).unwrap();
        assert!(check_access(&open).is_ok());
        let bare: Repo = serde_json::from_str(r#"{"sha":"x"}"#).unwrap();
        assert!(check_access(&bare).is_ok());
        let gated: Repo = serde_json::from_str(r#"{"sha":"x","gated":"auto"}"#).unwrap();
        assert!(check_access(&gated).is_err());
        let private: Repo = serde_json::from_str(r#"{"sha":"x","private":true}"#).unwrap();
        assert!(check_access(&private).is_err());
    }

    #[test]
    fn stems_label_hub_files() {
        assert_eq!(stem("Qwen3-4B-Q4_K_M.gguf"), "Qwen3-4B-Q4_K_M");
        assert_eq!(stem("quant/model.Q8_0.gguf"), "model.Q8_0");
    }
}
