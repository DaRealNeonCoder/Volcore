//! The job manifest: everything a job is allowed to do, signed by the Volcore
//! server. Validation here is allow-list only; anything unexpected is refused.

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fmt;

pub const MANIFEST_VERSION: u32 = 1;

/// Registries jobs may pull from. Must match sandbox/rootfs/etc/containers/policy.json.
pub const ALLOWED_REGISTRIES: &[&str] = &["docker.io", "ghcr.io", "nvcr.io"];

pub const MAX_COMMAND_ARGS: usize = 256;
pub const MAX_ARG_BYTES: usize = 8 * 1024;
pub const MAX_COMMAND_BYTES: usize = 64 * 1024;
pub const MAX_ENV_VARS: usize = 64;
pub const MAX_ENV_VALUE_BYTES: usize = 4096;
pub const MAX_INPUT_FILES: usize = 32;
pub const MAX_INPUT_BYTES: usize = 8 * 1024 * 1024;
/// How long a signed job stays valid for a provider to pick up.
pub const MAX_OFFER_LIFETIME_SECS: u64 = 600;
pub const CLOCK_SKEW_SECS: u64 = 120;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NetworkMode {
    /// No network interface at all.
    None,
    /// Public internet only, through the VM firewall (no LAN, no host).
    Egress,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Limits {
    pub cpus_milli: u32,
    pub memory_mb: u32,
    pub pids: u32,
    pub scratch_mb: u32,
    pub timeout_secs: u32,
    pub gpu: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct JobManifest {
    pub v: u32,
    pub job_id: String,
    pub provider_id: String,
    /// `registry/name@sha256:<digest>`; tags alone are not accepted.
    pub image: String,
    pub command: Vec<String>,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    /// File name -> base64 content, placed in /work.
    #[serde(default)]
    pub inputs: BTreeMap<String, String>,
    pub limits: Limits,
    pub network: NetworkMode,
    pub payout_amount: f64,
    pub issued_at: u64,
    pub expires_at: u64,
}

/// What this provider has agreed to share. Jobs asking for more are declined,
/// never silently squeezed (the renter paid for what the manifest says).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderPolicy {
    pub max_cpus_milli: u32,
    pub max_memory_mb: u32,
    pub max_scratch_mb: u32,
    pub max_timeout_secs: u32,
    pub allow_gpu: bool,
    pub allow_egress: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ManifestError(pub String);

impl fmt::Display for ManifestError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for ManifestError {}

fn err<T>(msg: impl Into<String>) -> Result<T, ManifestError> {
    Err(ManifestError(msg.into()))
}

pub fn is_valid_job_id(id: &str) -> bool {
    (8..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

pub fn is_valid_image(image: &str) -> bool {
    if image.len() > 255 {
        return false;
    }
    let Some((name, digest)) = image.split_once("@sha256:") else {
        return false;
    };
    if digest.len() != 64 || !digest.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
        return false;
    }
    let Some((registry, path)) = name.split_once('/') else {
        return false;
    };
    if !ALLOWED_REGISTRIES.contains(&registry) || path.is_empty() {
        return false;
    }
    // Lowercase repository path components: [a-z0-9] separated by . _ - /
    path.split('/').all(|part| {
        !part.is_empty()
            && part.bytes().all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'.' | b'_' | b'-'))
            && part.as_bytes()[0].is_ascii_alphanumeric()
            && part.as_bytes()[part.len() - 1].is_ascii_alphanumeric()
    })
}

pub fn is_valid_env_key(key: &str) -> bool {
    (1..=64).contains(&key.len())
        && !key.as_bytes()[0].is_ascii_digit()
        && key.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_')
}

pub fn is_valid_input_name(name: &str) -> bool {
    (1..=128).contains(&name.len())
        && !name.starts_with('.')
        && name.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

impl JobManifest {
    pub fn parse(bytes: &[u8]) -> Result<Self, ManifestError> {
        serde_json::from_slice(bytes).map_err(|e| ManifestError(format!("malformed manifest: {e}")))
    }

    /// Structural validation plus freshness and addressing checks.
    pub fn validate(&self, expected_provider_id: &str, now_secs: u64) -> Result<(), ManifestError> {
        if self.v != MANIFEST_VERSION {
            return err("unsupported manifest version");
        }
        if !is_valid_job_id(&self.job_id) {
            return err("invalid job id");
        }
        if self.provider_id != expected_provider_id {
            return err("job is addressed to a different provider");
        }
        if !is_valid_image(&self.image) {
            return err("image must come from an allowed registry and be pinned by sha256 digest");
        }

        if self.command.is_empty() || self.command.len() > MAX_COMMAND_ARGS {
            return err("command must have 1-256 arguments");
        }
        let mut total = 0usize;
        for arg in &self.command {
            if arg.len() > MAX_ARG_BYTES || arg.contains('\0') {
                return err("command argument too long or contains NUL");
            }
            total += arg.len();
        }
        if total > MAX_COMMAND_BYTES {
            return err("command too long");
        }

        if self.env.len() > MAX_ENV_VARS {
            return err("too many environment variables");
        }
        for (k, v) in &self.env {
            if !is_valid_env_key(k) {
                return err(format!("invalid environment variable name: {k}"));
            }
            if v.len() > MAX_ENV_VALUE_BYTES || v.contains(['\0', '\n', '\r']) {
                return err(format!("invalid value for environment variable {k}"));
            }
        }

        if self.inputs.len() > MAX_INPUT_FILES {
            return err("too many input files");
        }
        let mut input_bytes = 0usize;
        for (name, content) in &self.inputs {
            if !is_valid_input_name(name) {
                return err(format!("invalid input file name: {name}"));
            }
            let decoded = STANDARD
                .decode(content)
                .map_err(|_| ManifestError(format!("input {name} is not valid base64")))?;
            input_bytes += decoded.len();
        }
        if input_bytes > MAX_INPUT_BYTES {
            return err("inputs too large");
        }

        let l = &self.limits;
        if !(100..=64_000).contains(&l.cpus_milli)
            || !(128..=262_144).contains(&l.memory_mb)
            || !(16..=4096).contains(&l.pids)
            || !(16..=65_536).contains(&l.scratch_mb)
            || !(1..=604_800).contains(&l.timeout_secs)
        {
            return err("resource limits out of range");
        }
        if input_bytes > (l.scratch_mb as usize) * 1024 * 1024 {
            return err("inputs do not fit in scratch space");
        }

        if !self.payout_amount.is_finite() || self.payout_amount < 0.0 {
            return err("invalid payout amount");
        }

        if self.issued_at > now_secs + CLOCK_SKEW_SECS {
            return err("job issued in the future (check the system clock)");
        }
        if self.expires_at <= now_secs {
            return err("job offer expired");
        }
        if self.expires_at <= self.issued_at
            || self.expires_at - self.issued_at > MAX_OFFER_LIFETIME_SECS
        {
            return err("invalid job offer lifetime");
        }
        Ok(())
    }

    pub fn check_policy(&self, policy: &ProviderPolicy) -> Result<(), ManifestError> {
        let l = &self.limits;
        if l.cpus_milli > policy.max_cpus_milli {
            return err("job needs more CPU than this machine shares");
        }
        if l.memory_mb > policy.max_memory_mb {
            return err("job needs more memory than this machine shares");
        }
        if l.scratch_mb > policy.max_scratch_mb {
            return err("job needs more scratch space than this machine shares");
        }
        if l.timeout_secs > policy.max_timeout_secs {
            return err("job runs longer than this machine allows");
        }
        if l.gpu && !policy.allow_gpu {
            return err("GPU sharing is turned off");
        }
        if self.network == NetworkMode::Egress && !policy.allow_egress {
            return err("network access for jobs is turned off");
        }
        Ok(())
    }

    pub fn decoded_inputs(&self) -> Result<Vec<(String, Vec<u8>)>, ManifestError> {
        self.inputs
            .iter()
            .map(|(name, content)| {
                STANDARD
                    .decode(content)
                    .map(|bytes| (name.clone(), bytes))
                    .map_err(|_| ManifestError(format!("input {name} is not valid base64")))
            })
            .collect()
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub const NOW: u64 = 1_800_000_000;
    pub const DIGEST: &str = "aa943ce411423c7582288f18707ff66eddcbaeb510502d747a72aeb34f30d159";

    pub fn sample() -> JobManifest {
        JobManifest {
            v: 1,
            job_id: "0b6f8f9e-1c2d-4e5f-8a9b-0c1d2e3f4a5b".into(),
            provider_id: "prov_123".into(),
            image: format!("docker.io/library/python@sha256:{DIGEST}"),
            command: vec!["python".into(), "/work/main.py".into()],
            env: BTreeMap::from([("SEED".into(), "42".into())]),
            inputs: BTreeMap::from([("main.py".into(), STANDARD.encode("print('hi')"))]),
            limits: Limits {
                cpus_milli: 2000,
                memory_mb: 2048,
                pids: 256,
                scratch_mb: 512,
                timeout_secs: 3600,
                gpu: false,
            },
            network: NetworkMode::None,
            payout_amount: 0.25,
            issued_at: NOW - 10,
            expires_at: NOW + 300,
        }
    }

    pub fn policy() -> ProviderPolicy {
        ProviderPolicy {
            max_cpus_milli: 4000,
            max_memory_mb: 8192,
            max_scratch_mb: 4096,
            max_timeout_secs: 86_400,
            allow_gpu: true,
            allow_egress: true,
        }
    }

    fn rejects(m: JobManifest, needle: &str) {
        let e = m.validate("prov_123", NOW).unwrap_err();
        assert!(e.0.contains(needle), "expected '{needle}', got '{}'", e.0);
    }

    #[test]
    fn accepts_valid_manifest() {
        sample().validate("prov_123", NOW).unwrap();
        sample().check_policy(&policy()).unwrap();
    }

    #[test]
    fn rejects_unknown_fields() {
        let mut v = serde_json::to_value(sample()).unwrap();
        v["privileged"] = serde_json::json!(true);
        assert!(JobManifest::parse(v.to_string().as_bytes()).is_err());
        let mut v = serde_json::to_value(sample()).unwrap();
        v["limits"]["devices"] = serde_json::json!(["/dev/sda"]);
        assert!(JobManifest::parse(v.to_string().as_bytes()).is_err());
    }

    #[test]
    fn image_rules() {
        let ok = |s: &str| is_valid_image(s);
        assert!(ok(&format!("docker.io/library/python@sha256:{DIGEST}")));
        assert!(ok(&format!("nvcr.io/nvidia/pytorch@sha256:{DIGEST}")));
        assert!(!ok("docker.io/library/python:3.12"), "tag without digest");
        assert!(!ok(&format!("python@sha256:{DIGEST}")), "no registry");
        assert!(!ok(&format!("evil.example.com/x@sha256:{DIGEST}")), "registry not allowed");
        assert!(!ok(&format!("docker.io/library/python@sha256:{}", &DIGEST[..63])), "short digest");
        assert!(!ok(&format!("docker.io/library/Python@sha256:{DIGEST}")), "uppercase");
        assert!(!ok(&format!("docker.io/../x@sha256:{DIGEST}")), "dot segment");
        assert!(!ok(&format!("docker.io/a b@sha256:{DIGEST}")), "space");
        assert!(!ok(&format!("docker.io/x;rm -rf@sha256:{DIGEST}")), "shell chars");
        assert!(!ok(&format!("docker.io//x@sha256:{DIGEST}")), "empty component");
        assert!(!ok(&format!("docker.io/library/python@sha256:{}", DIGEST.to_uppercase())));
    }

    #[test]
    fn rejects_bad_fields() {
        let mut m = sample();
        m.provider_id = "someone_else".into();
        rejects(m, "different provider");

        let mut m = sample();
        m.job_id = "../../etc".into();
        rejects(m, "job id");

        let mut m = sample();
        m.command = vec![];
        rejects(m, "command");

        let mut m = sample();
        m.command = vec!["a\0b".into()];
        rejects(m, "NUL");

        let mut m = sample();
        m.env.insert("lower".into(), "x".into());
        rejects(m, "environment variable name");

        let mut m = sample();
        m.env.insert("X".into(), "a\nY=b".into());
        rejects(m, "value for environment");

        let mut m = sample();
        m.inputs.insert("../escape".into(), STANDARD.encode("x"));
        rejects(m, "input file name");

        let mut m = sample();
        m.inputs.insert(".bashrc".into(), STANDARD.encode("x"));
        rejects(m, "input file name");

        let mut m = sample();
        m.inputs.insert("data.bin".into(), "not base64!!".into());
        rejects(m, "base64");

        let mut m = sample();
        m.limits.memory_mb = 1;
        rejects(m, "limits");

        let mut m = sample();
        m.payout_amount = f64::NAN;
        rejects(m, "payout");
    }

    #[test]
    fn freshness() {
        let mut m = sample();
        m.expires_at = NOW;
        rejects(m, "expired");

        let mut m = sample();
        m.issued_at = NOW + 3600;
        m.expires_at = NOW + 3700;
        rejects(m, "future");

        let mut m = sample();
        m.issued_at = NOW - 10;
        m.expires_at = NOW + 86_400;
        rejects(m, "lifetime");
    }

    #[test]
    fn policy_declines_oversized_jobs() {
        let mut p = policy();
        p.allow_gpu = false;
        let mut m = sample();
        m.limits.gpu = true;
        assert!(m.check_policy(&p).is_err());

        let mut p = policy();
        p.allow_egress = false;
        let mut m = sample();
        m.network = NetworkMode::Egress;
        assert!(m.check_policy(&p).is_err());

        let mut m = sample();
        m.limits.memory_mb = 16_384;
        assert!(m.check_policy(&policy()).is_err());
    }
}
