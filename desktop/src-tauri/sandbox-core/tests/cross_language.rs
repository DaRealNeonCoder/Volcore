//! A job signed by the Node server (server/lib/signing.js) must verify and
//! validate here. Regenerate the fixture if the signing format changes.

use volcore_sandbox::{JobGate, NetworkMode, ProviderPolicy, SignedJob, TrustedKeys};

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Fixture {
    public_key: String,
    offer: SignedJob,
    now: u64,
}

#[test]
fn node_signed_job_is_accepted() {
    let f: Fixture = serde_json::from_str(include_str!("fixtures/node-signed-job.json")).unwrap();
    let gate = JobGate::new(TrustedKeys::from_base64_list(&f.public_key).unwrap());
    let policy = ProviderPolicy {
        max_cpus_milli: 8000,
        max_memory_mb: 8192,
        max_scratch_mb: 4096,
        max_timeout_secs: 86_400,
        allow_gpu: false,
        allow_egress: true,
    };
    let m = gate.admit(&f.offer, "prov_fixture", &policy, f.now).unwrap();
    assert_eq!(m.command, vec!["python", "/work/main.py"]);
    assert_eq!(m.network, NetworkMode::Egress);
    assert_eq!(m.env["GREETING"], "hi there \"quoted\"");
    let inputs = m.decoded_inputs().unwrap();
    assert_eq!(inputs[0].1, b"print(\"hello from node\")\n");
}

#[test]
fn node_signed_job_rejected_by_other_provider() {
    let f: Fixture = serde_json::from_str(include_str!("fixtures/node-signed-job.json")).unwrap();
    let gate = JobGate::new(TrustedKeys::from_base64_list(&f.public_key).unwrap());
    let policy = ProviderPolicy {
        max_cpus_milli: 8000,
        max_memory_mb: 8192,
        max_scratch_mb: 4096,
        max_timeout_secs: 86_400,
        allow_gpu: false,
        allow_egress: true,
    };
    assert!(gate.admit(&f.offer, "prov_someone_else", &policy, f.now).is_err());
}
