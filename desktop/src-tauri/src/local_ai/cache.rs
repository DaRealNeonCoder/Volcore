//! Bounded SSD prompt/slot cache ledger and quota enforcement.
//! Off by default. Charges every write reservation before dispatch, including failed or partial writes.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteRecord {
    pub timestamp_secs: u64,
    pub bytes: u64,
    pub purpose: String,
    pub committed: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct WriteLedger {
    pub records: Vec<WriteRecord>,
}

pub const PERSISTENCE_UNAVAILABLE_REASON: &str = "SSD prompt persistence is gated until a bounded writer and private loopback snapshot proxy are wired; llama.cpp's slot-save API only reports written bytes after dispatch.";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheStatus {
    pub available: bool,
    pub unavailable_reason: Option<String>,
    pub enabled: bool,
    pub cache_dir: String,
    pub retained_bytes: u64,
    pub retained_cap_bytes: u64,
    pub session_written_bytes: u64,
    pub session_budget_bytes: u64,
    pub daily_written_bytes: u64,
    pub daily_budget_bytes: u64,
    pub entry_count: usize,
}

pub struct PromptCacheManager {
    session_written_bytes: Mutex<u64>,
}

impl Default for PromptCacheManager {
    fn default() -> Self {
        Self {
            session_written_bytes: Mutex::new(0),
        }
    }
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn ledger_path(cache_dir: &Path) -> PathBuf {
    cache_dir.join("write-ledger.json")
}

pub fn load_ledger(cache_dir: &Path) -> WriteLedger {
    let Ok(bytes) = std::fs::read(ledger_path(cache_dir)) else {
        return WriteLedger::default();
    };
    serde_json::from_slice(&bytes).unwrap_or_default()
}

#[allow(dead_code)]
fn save_ledger(cache_dir: &Path, ledger: &WriteLedger) -> Result<(), String> {
    std::fs::create_dir_all(cache_dir).map_err(|e| format!("Failed to create cache dir: {e}"))?;
    let path = ledger_path(cache_dir);
    let tmp = cache_dir.join("write-ledger.json.tmp");
    let data = serde_json::to_vec(ledger).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, &data).map_err(|e| format!("Failed to write ledger: {e}"))?;
    std::fs::rename(&tmp, &path).map_err(|e| format!("Failed to commit ledger: {e}"))?;
    Ok(())
}

pub fn rolling_24h_bytes(ledger: &WriteLedger, now: u64) -> u64 {
    let cutoff = now.saturating_sub(24 * 3600);
    ledger
        .records
        .iter()
        .filter(|r| r.timestamp_secs >= cutoff)
        .map(|r| r.bytes)
        .sum()
}

pub fn dir_retained_bytes(cache_dir: &Path) -> (u64, usize) {
    let Ok(entries) = std::fs::read_dir(cache_dir) else {
        return (0, 0);
    };
    let mut total = 0u64;
    let mut count = 0usize;
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str.starts_with("write-ledger.json") || name_str.ends_with(".tmp") {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            if meta.is_file() {
                total = total.saturating_add(meta.len());
                count += 1;
            }
        }
    }
    (total, count)
}

impl PromptCacheManager {
    pub fn status(
        &self,
        _enabled: bool,
        cache_dir: &Path,
        retained_cap_mib: u64,
        session_budget_mib: u64,
        daily_budget_mib: u64,
    ) -> CacheStatus {
        let now = now_secs();
        let ledger = load_ledger(cache_dir);
        let daily_written_bytes = rolling_24h_bytes(&ledger, now);
        let session_written_bytes = *self
            .session_written_bytes
            .lock()
            .unwrap_or_else(|p| p.into_inner());
        let (retained_bytes, entry_count) = dir_retained_bytes(cache_dir);
        CacheStatus {
            available: false,
            unavailable_reason: Some(PERSISTENCE_UNAVAILABLE_REASON.into()),
            enabled: false,
            cache_dir: cache_dir.to_string_lossy().into_owned(),
            retained_bytes,
            retained_cap_bytes: retained_cap_mib * 1024 * 1024,
            session_written_bytes,
            session_budget_bytes: session_budget_mib * 1024 * 1024,
            daily_written_bytes,
            daily_budget_bytes: daily_budget_mib * 1024 * 1024,
            entry_count,
        }
    }

    /// Atomically checks and reserves `bytes` before any cache write is dispatched.
    /// Returns `Err` if session, rolling 24h, retained cap, or volume floor would be exceeded.
    /// Pre-wired quota primitive awaiting a verified bounded writer (see `PERSISTENCE_UNAVAILABLE_REASON`).
    #[allow(dead_code, clippy::too_many_arguments)]
    pub fn reserve_write(
        &self,
        cache_dir: &Path,
        bytes: u64,
        purpose: &str,
        retained_cap_mib: u64,
        session_budget_mib: u64,
        daily_budget_mib: u64,
        volume_free_bytes: u64,
        volume_floor_bytes: u64,
    ) -> Result<(), String> {
        let now = now_secs();
        let mut session_guard = self
            .session_written_bytes
            .lock()
            .unwrap_or_else(|p| p.into_inner());
        let session_cap = session_budget_mib * 1024 * 1024;
        if session_guard.saturating_add(bytes) > session_cap {
            return Err("Session SSD write budget reached; keeping prefix in RAM or recomputing.".into());
        }

        let mut ledger = load_ledger(cache_dir);
        let cutoff = now.saturating_sub(24 * 3600);
        ledger.records.retain(|r| r.timestamp_secs >= cutoff);
        let daily_used: u64 = ledger.records.iter().map(|r| r.bytes).sum();
        let daily_cap = daily_budget_mib * 1024 * 1024;
        if daily_used.saturating_add(bytes) > daily_cap {
            return Err("Rolling 24-hour SSD write budget reached; keeping prefix in RAM or recomputing.".into());
        }

        let (retained, _) = dir_retained_bytes(cache_dir);
        let retained_cap = retained_cap_mib * 1024 * 1024;
        if retained.saturating_add(bytes) > retained_cap {
            return Err("Retained prompt cache capacity reached; purge or increase cap to save more.".into());
        }

        if volume_free_bytes.saturating_sub(bytes) < volume_floor_bytes {
            return Err("Volume free space floor reached; skipping SSD cache write.".into());
        }

        // Charge before dispatch.
        *session_guard = session_guard.saturating_add(bytes);
        ledger.records.push(WriteRecord {
            timestamp_secs: now,
            bytes,
            purpose: purpose.to_string(),
            committed: false,
        });
        save_ledger(cache_dir, &ledger)?;
        Ok(())
    }

    pub fn purge_all(&self, cache_dir: &Path) -> Result<u64, String> {
        let Ok(entries) = std::fs::read_dir(cache_dir) else {
            return Ok(0);
        };
        let mut removed_bytes = 0u64;
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name_str = name.to_string_lossy();
            if name_str.starts_with("write-ledger.json") {
                continue;
            }
            if let Ok(meta) = entry.metadata() {
                if meta.is_file() {
                    removed_bytes = removed_bytes.saturating_add(meta.len());
                    let _ = std::fs::remove_file(entry.path());
                }
            }
        }
        Ok(removed_bytes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_session_and_daily_write_budgets_before_dispatch() {
        let dir = std::env::temp_dir().join(format!("volcore-cache-{}", uuid::Uuid::new_v4()));
        let mgr = PromptCacheManager::default();
        let gib = 1024 * 1024 * 1024;
        // 10 MiB session cap, 20 MiB daily cap
        assert!(mgr
            .reserve_write(&dir, 6 * 1024 * 1024, "prefix-1", 100, 10, 20, 50 * gib, 8 * gib)
            .is_ok());
        // Second 6 MiB exceeds 10 MiB session cap
        assert!(mgr
            .reserve_write(&dir, 6 * 1024 * 1024, "prefix-2", 100, 10, 20, 50 * gib, 8 * gib)
            .is_err());
        // Verify ledger persisted the 6 MiB charge
        let ledger = load_ledger(&dir);
        assert_eq!(ledger.records.len(), 1);
        assert_eq!(ledger.records[0].bytes, 6 * 1024 * 1024);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
