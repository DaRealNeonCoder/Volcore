//! Versioned local inference profile persisted independently of volunteer preferences.

use super::gguf::KvType;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

pub const PROFILE_VERSION: u32 = 1;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum PlacementMode {
    #[default]
    Auto,
    GpuRam,
    CpuOnly,
    SsdWeights,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum KvPlacement {
    #[default]
    FollowLayers,
    Ram,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum FlashAttnMode {
    #[default]
    Auto,
    On,
    Off,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum LoadMode {
    #[default]
    Auto,
    Mmap,
    None,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum LazyMode {
    #[default]
    Auto,
    On,
    Off,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum PressurePolicy {
    #[default]
    AutoPause,
    WarnOnly,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SsdProfile {
    pub load_mode: LoadMode,
    pub lazy_mode: LazyMode,
    pub no_repack: bool,
    pub allow_oversize_mmap: bool,
    pub cpu_moe: bool,
    pub n_cpu_moe: Option<u32>,
    pub moe_cache_mib: Option<u64>,
    pub volume_floor_mib: Option<u64>,
    pub read_probe_acknowledged_key: Option<String>,
}

impl Default for SsdProfile {
    fn default() -> Self {
        Self {
            load_mode: LoadMode::Auto,
            lazy_mode: LazyMode::Auto,
            no_repack: false,
            allow_oversize_mmap: false,
            cpu_moe: false,
            n_cpu_moe: None,
            moe_cache_mib: None,
            volume_floor_mib: None,
            read_probe_acknowledged_key: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptCacheProfile {
    pub enabled: bool,
    pub cache_dir: Option<String>,
    pub retained_cap_mib: u64,
    pub session_write_budget_mib: u64,
    pub daily_write_budget_mib: u64,
    pub ttl_hours: u32,
}

impl Default for PromptCacheProfile {
    fn default() -> Self {
        Self {
            enabled: false,
            cache_dir: None,
            retained_cap_mib: 2048,
            session_write_budget_mib: 2048,
            daily_write_budget_mib: 5120,
            ttl_hours: 24,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InferenceProfile {
    pub version: u32,
    pub placement: PlacementMode,
    pub device_id: Option<String>,
    pub gpu_layers: Option<i32>,
    pub gpu_reserve_mib: Option<u64>,
    pub ram_reserve_mib: Option<u64>,
    pub ctx_size: u32,
    pub slots: u32,
    pub kv_placement: KvPlacement,
    pub cache_type_k: KvType,
    pub cache_type_v: KvType,
    pub batch_size: u32,
    pub ubatch_size: u32,
    pub threads: Option<u32>,
    pub threads_batch: Option<u32>,
    pub flash_attn: FlashAttnMode,
    pub cache_ram_mib: Option<i32>,
    pub model_dir: Option<String>,
    pub pressure_policy: PressurePolicy,
    pub ssd: SsdProfile,
    pub prompt_cache: PromptCacheProfile,
}

impl Default for InferenceProfile {
    fn default() -> Self {
        Self {
            version: PROFILE_VERSION,
            placement: PlacementMode::Auto,
            device_id: None,
            gpu_layers: None,
            gpu_reserve_mib: None,
            ram_reserve_mib: None,
            ctx_size: 4096,
            slots: 1,
            kv_placement: KvPlacement::FollowLayers,
            cache_type_k: KvType::F16,
            cache_type_v: KvType::F16,
            batch_size: 1024,
            ubatch_size: 256,
            threads: None,
            threads_batch: None,
            flash_attn: FlashAttnMode::Auto,
            cache_ram_mib: None,
            model_dir: None,
            pressure_policy: PressurePolicy::AutoPause,
            ssd: SsdProfile::default(),
            prompt_cache: PromptCacheProfile::default(),
        }
    }
}

impl InferenceProfile {
    pub fn sanitize(mut self) -> Self {
        self.version = PROFILE_VERSION;
        self.ctx_size = self.ctx_size.clamp(256, 262_144);
        self.slots = self.slots.clamp(1, 16);
        self.batch_size = self.batch_size.clamp(32, 8192);
        self.ubatch_size = self.ubatch_size.clamp(16, self.batch_size);
        if let Some(ngl) = self.gpu_layers {
            self.gpu_layers = Some(ngl.clamp(0, 999));
        }
        if let Some(t) = self.threads {
            self.threads = Some(t.clamp(1, 256));
        }
        if let Some(tb) = self.threads_batch {
            self.threads_batch = Some(tb.clamp(1, 256));
        }
        if let Some(ref mut dir) = self.model_dir {
            let trimmed = dir.trim().to_string();
            if trimmed.is_empty() {
                self.model_dir = None;
            } else {
                *dir = trimmed;
            }
        }
        if let Some(ref mut dir) = self.prompt_cache.cache_dir {
            let trimmed = dir.trim().to_string();
            if trimmed.is_empty() {
                self.prompt_cache.cache_dir = None;
            } else {
                *dir = trimmed;
            }
        }
        // Prompt cache persistence stays disabled until a verified bounded writer and
        // private loopback proxy boundary are wired (see LOCAL_INFERENCE_MEMORY_PLAN.md §3).
        self.prompt_cache.enabled = false;
        self.prompt_cache.retained_cap_mib = self.prompt_cache.retained_cap_mib.clamp(64, 1_048_576);
        self.prompt_cache.session_write_budget_mib = self.prompt_cache.session_write_budget_mib.clamp(64, 1_048_576);
        self.prompt_cache.daily_write_budget_mib = self.prompt_cache.daily_write_budget_mib.clamp(64, 1_048_576);
        self.prompt_cache.ttl_hours = self.prompt_cache.ttl_hours.clamp(1, 24 * 90);
        self
    }

    pub fn effective_model_dir(&self, default_dir: &Path) -> PathBuf {
        match self.model_dir.as_deref() {
            Some(custom) if !custom.trim().is_empty() => PathBuf::from(custom.trim()),
            _ => default_dir.to_path_buf(),
        }
    }

    pub fn effective_cache_dir(&self, default_data_root: &Path) -> PathBuf {
        match self.prompt_cache.cache_dir.as_deref() {
            Some(custom) if !custom.trim().is_empty() => PathBuf::from(custom.trim()),
            _ => default_data_root.join("prompt-cache"),
        }
    }
}

pub fn profile_path(data_root: &Path) -> PathBuf {
    data_root.join("inference-profile.json")
}

pub fn load(data_root: &Path) -> InferenceProfile {
    let path = profile_path(data_root);
    let Ok(bytes) = std::fs::read(&path) else {
        return InferenceProfile::default();
    };
    serde_json::from_slice::<InferenceProfile>(&bytes)
        .map(InferenceProfile::sanitize)
        .unwrap_or_default()
}

pub fn save(data_root: &Path, profile: &InferenceProfile) -> Result<InferenceProfile, String> {
    let clean = profile.clone().sanitize();
    std::fs::create_dir_all(data_root).map_err(|e| format!("Failed to create profile directory: {e}"))?;
    let path = profile_path(data_root);
    let tmp = data_root.join("inference-profile.json.tmp");
    let json = serde_json::to_vec_pretty(&clean).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, &json).map_err(|e| format!("Failed to write profile: {e}"))?;
    std::fs::rename(&tmp, &path).map_err(|e| format!("Failed to save profile: {e}"))?;
    Ok(clean)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_and_sanitize() {
        let dir = std::env::temp_dir().join(format!("volcore-prof-{}", uuid::Uuid::new_v4()));
        let mut p = InferenceProfile::default();
        p.ctx_size = 999_999;
        p.batch_size = 512;
        p.ubatch_size = 1024;
        let saved = save(&dir, &p).unwrap();
        assert_eq!(saved.ctx_size, 262_144);
        assert_eq!(saved.ubatch_size, 512);
        let loaded = load(&dir);
        assert_eq!(loaded, saved);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
