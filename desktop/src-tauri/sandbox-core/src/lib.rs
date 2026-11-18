//! Volcore host-side security layer.
//!
//! A job reaches the sandbox only after passing, in order:
//!  1. Ed25519 signature check against the Volcore server's public key(s)
//!  2. manifest validation (allow-lists, size and resource bounds, freshness,
//!     addressed to this provider)
//!  3. the provider's own sharing policy
//!  4. replay protection (each job id runs at most once)
//!  5. a sandbox health + integrity check right before launch
//!
//! The job then runs in a rootless-mapped, capability-free, read-only podman
//! container inside a dedicated WSL2 VM with no Windows drives or interop.

pub mod manifest;
pub mod outputs;
pub mod signing;
pub mod wsl;

use std::collections::HashMap;
use std::fmt;
use std::sync::Mutex;

pub use manifest::{JobManifest, Limits, ManifestError, NetworkMode, ProviderPolicy};
pub use signing::{SignedJob, TrustedKeys};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SandboxError(pub String);

impl SandboxError {
    pub fn new(msg: impl Into<String>) -> Self {
        Self(msg.into())
    }
}

impl fmt::Display for SandboxError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for SandboxError {}

impl From<ManifestError> for SandboxError {
    fn from(e: ManifestError) -> Self {
        Self(e.0)
    }
}

/// Admission control for incoming job offers.
pub struct JobGate {
    keys: TrustedKeys,
    /// job id -> offer expiry; entries are dropped once the offer has expired,
    /// after which validation rejects the offer anyway.
    seen: Mutex<HashMap<String, u64>>,
}

impl JobGate {
    pub fn new(keys: TrustedKeys) -> Self {
        Self { keys, seen: Mutex::new(HashMap::new()) }
    }

    pub fn admit(
        &self,
        offer: &SignedJob,
        provider_id: &str,
        policy: &ProviderPolicy,
        now_secs: u64,
    ) -> Result<JobManifest, SandboxError> {
        let manifest = self.keys.open(offer)?;
        manifest.validate(provider_id, now_secs)?;
        manifest.check_policy(policy)?;

        let mut seen = self.seen.lock().unwrap_or_else(|p| p.into_inner());
        seen.retain(|_, expiry| *expiry > now_secs);
        if seen.contains_key(&manifest.job_id) {
            return Err(SandboxError::new("job was already received (replay)"));
        }
        seen.insert(manifest.job_id.clone(), manifest.expires_at);
        Ok(manifest)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::manifest::tests::{policy, sample, NOW};
    use base64::{engine::general_purpose::STANDARD, Engine};
    use ed25519_dalek::{Signer, SigningKey};

    fn offer(sk: &SigningKey, m: &JobManifest) -> SignedJob {
        let payload = serde_json::to_vec(m).unwrap();
        let mut msg = signing::SIGNING_CONTEXT.to_vec();
        msg.extend_from_slice(&payload);
        SignedJob { payload: STANDARD.encode(&payload), signature: STANDARD.encode(sk.sign(&msg).to_bytes()) }
    }

    fn gate() -> (JobGate, SigningKey) {
        let sk = SigningKey::from_bytes(&[3; 32]);
        let keys = TrustedKeys::from_base64_list(&STANDARD.encode(sk.verifying_key().to_bytes())).unwrap();
        (JobGate::new(keys), sk)
    }

    #[test]
    fn admits_once_then_blocks_replay() {
        let (gate, sk) = gate();
        let o = offer(&sk, &sample());
        gate.admit(&o, "prov_123", &policy(), NOW).unwrap();
        let e = gate.admit(&o, "prov_123", &policy(), NOW).unwrap_err();
        assert!(e.0.contains("replay"));
    }

    #[test]
    fn replay_after_expiry_is_still_rejected() {
        let (gate, sk) = gate();
        let m = sample();
        let o = offer(&sk, &m);
        gate.admit(&o, "prov_123", &policy(), NOW).unwrap();
        assert!(gate.admit(&o, "prov_123", &policy(), m.expires_at + 1).is_err());
    }

    #[test]
    fn rejects_policy_violation_without_consuming_id() {
        let (gate, sk) = gate();
        let mut m = sample();
        m.limits.gpu = true;
        let mut p = policy();
        p.allow_gpu = false;
        assert!(gate.admit(&offer(&sk, &m), "prov_123", &p, NOW).is_err());
        p.allow_gpu = true;
        gate.admit(&offer(&sk, &m), "prov_123", &p, NOW).unwrap();
    }
}
