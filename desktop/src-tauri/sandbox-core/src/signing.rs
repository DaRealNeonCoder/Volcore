//! Ed25519 verification of job offers. The server signs the exact manifest
//! bytes; we verify those bytes before parsing anything, so there is no JSON
//! canonicalization to get wrong.

use base64::{engine::general_purpose::STANDARD, Engine};
use ed25519_dalek::{Signature, VerifyingKey};
use serde::{Deserialize, Serialize};

use crate::manifest::{JobManifest, ManifestError};

/// Domain separation: a signature over a job can never be confused with a
/// signature the server makes for anything else.
pub const SIGNING_CONTEXT: &[u8] = b"volcore-job-v1\n";

/// Largest envelope we will even try to decode (inputs are capped at 8 MiB).
const MAX_PAYLOAD_B64: usize = 12 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct SignedJob {
    /// base64 of the manifest JSON bytes.
    pub payload: String,
    /// base64 of the 64-byte Ed25519 signature over SIGNING_CONTEXT || payload bytes.
    pub signature: String,
}

pub struct TrustedKeys(Vec<VerifyingKey>);

impl TrustedKeys {
    /// Parse a comma-separated list of base64 Ed25519 public keys (several
    /// keys allow rotation without breaking hosts that haven't updated).
    pub fn from_base64_list(list: &str) -> Result<Self, ManifestError> {
        let mut keys = Vec::new();
        for item in list.split(',').map(str::trim).filter(|s| !s.is_empty()) {
            let bytes = STANDARD
                .decode(item)
                .map_err(|_| ManifestError("job signing key is not base64".into()))?;
            let arr: [u8; 32] = bytes
                .try_into()
                .map_err(|_| ManifestError("job signing key must be 32 bytes".into()))?;
            let key = VerifyingKey::from_bytes(&arr)
                .map_err(|_| ManifestError("invalid job signing key".into()))?;
            if key.is_weak() {
                return Err(ManifestError("weak job signing key".into()));
            }
            keys.push(key);
        }
        if keys.is_empty() {
            return Err(ManifestError("no job signing key configured".into()));
        }
        Ok(Self(keys))
    }

    /// Verify and parse. Returns the manifest only if a trusted key signed it.
    pub fn open(&self, job: &SignedJob) -> Result<JobManifest, ManifestError> {
        if job.payload.len() > MAX_PAYLOAD_B64 {
            return Err(ManifestError("job too large".into()));
        }
        let payload = STANDARD
            .decode(&job.payload)
            .map_err(|_| ManifestError("job payload is not base64".into()))?;
        let sig_bytes = STANDARD
            .decode(&job.signature)
            .map_err(|_| ManifestError("job signature is not base64".into()))?;
        let sig = Signature::from_slice(&sig_bytes)
            .map_err(|_| ManifestError("malformed job signature".into()))?;

        let mut message = Vec::with_capacity(SIGNING_CONTEXT.len() + payload.len());
        message.extend_from_slice(SIGNING_CONTEXT);
        message.extend_from_slice(&payload);

        let trusted = self.0.iter().any(|key| key.verify_strict(&message, &sig).is_ok());
        if !trusted {
            return Err(ManifestError("job signature is not from Volcore".into()));
        }
        JobManifest::parse(&payload)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::manifest::tests::sample;
    use ed25519_dalek::{Signer, SigningKey};

    fn sign(key: &SigningKey, payload: &[u8]) -> SignedJob {
        let mut msg = SIGNING_CONTEXT.to_vec();
        msg.extend_from_slice(payload);
        SignedJob {
            payload: STANDARD.encode(payload),
            signature: STANDARD.encode(key.sign(&msg).to_bytes()),
        }
    }

    fn keypair(seed: u8) -> (SigningKey, String) {
        let sk = SigningKey::from_bytes(&[seed; 32]);
        let pk = STANDARD.encode(sk.verifying_key().to_bytes());
        (sk, pk)
    }

    #[test]
    fn verifies_good_signature() {
        let (sk, pk) = keypair(7);
        let keys = TrustedKeys::from_base64_list(&pk).unwrap();
        let bytes = serde_json::to_vec(&sample()).unwrap();
        assert_eq!(keys.open(&sign(&sk, &bytes)).unwrap(), sample());
    }

    #[test]
    fn supports_key_rotation() {
        let (_old, old_pk) = keypair(1);
        let (new_sk, new_pk) = keypair(2);
        let keys = TrustedKeys::from_base64_list(&format!("{old_pk}, {new_pk}")).unwrap();
        let bytes = serde_json::to_vec(&sample()).unwrap();
        keys.open(&sign(&new_sk, &bytes)).unwrap();
    }

    #[test]
    fn rejects_wrong_key() {
        let (_sk, pk) = keypair(7);
        let (attacker, _) = keypair(9);
        let keys = TrustedKeys::from_base64_list(&pk).unwrap();
        let bytes = serde_json::to_vec(&sample()).unwrap();
        assert!(keys.open(&sign(&attacker, &bytes)).is_err());
    }

    #[test]
    fn rejects_tampered_payload() {
        let (sk, pk) = keypair(7);
        let keys = TrustedKeys::from_base64_list(&pk).unwrap();
        let bytes = serde_json::to_vec(&sample()).unwrap();
        let mut job = sign(&sk, &bytes);
        let mut m = sample();
        m.network = crate::manifest::NetworkMode::Egress;
        job.payload = STANDARD.encode(serde_json::to_vec(&m).unwrap());
        assert!(keys.open(&job).is_err());
    }

    #[test]
    fn rejects_signature_without_context() {
        let (sk, pk) = keypair(7);
        let keys = TrustedKeys::from_base64_list(&pk).unwrap();
        let bytes = serde_json::to_vec(&sample()).unwrap();
        let job = SignedJob {
            payload: STANDARD.encode(&bytes),
            signature: STANDARD.encode(sk.sign(&bytes).to_bytes()),
        };
        assert!(keys.open(&job).is_err());
    }

    #[test]
    fn rejects_missing_or_bad_keys() {
        assert!(TrustedKeys::from_base64_list("").is_err());
        assert!(TrustedKeys::from_base64_list("AAAA").is_err());
    }
}
