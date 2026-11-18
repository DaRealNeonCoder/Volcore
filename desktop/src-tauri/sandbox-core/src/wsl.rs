//! Drives the dedicated "Volcore" WSL2 distro: install, health/integrity
//! checks, running and killing jobs. Everything goes through
//! `wsl.exe --exec /usr/local/sbin/volcore-run ...`, never through a shell.

use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use crate::manifest::{is_valid_job_id, JobManifest, NetworkMode};
use crate::SandboxError;

include!(concat!(env!("OUT_DIR"), "/sandbox_hashes.rs"));

pub const DISTRO: &str = "Volcore";
pub const RUNNER: &str = "/usr/local/sbin/volcore-run";
pub const RUNNER_VERSION: u32 = 2;
/// WSL 2.1.5+ (Store WSL) is required for reliable wsl.conf [boot] handling
/// and current kernel security fixes.
pub const MIN_WSL_VERSION: (u32, u32, u32) = (2, 1, 5);
/// Max bytes of stdout/stderr kept per job; the rest is discarded.
pub const OUTPUT_CAP: usize = 1024 * 1024;
/// Extra wall time on top of the job's own limit for image pulls and setup.
const SETUP_ALLOWANCE: Duration = Duration::from_secs(960);

fn wsl_exe() -> PathBuf {
    // Absolute path so a wsl.exe planted earlier on PATH is never used.
    let root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
    PathBuf::from(root).join("System32").join("wsl.exe")
}

fn wsl() -> Command {
    let mut cmd = Command::new(wsl_exe());
    cmd.env("WSL_UTF8", "1");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn runner(args: &[&str]) -> Command {
    let mut cmd = wsl();
    cmd.args(["-d", DISTRO, "-u", "root", "--exec", RUNNER]).args(args);
    cmd
}

/// wsl.exe's own messages are UTF-16LE unless WSL_UTF8 is honoured.
pub fn decode_output(bytes: &[u8]) -> String {
    let nuls = bytes.iter().filter(|&&b| b == 0).count();
    if bytes.len() >= 2 && nuls * 3 >= bytes.len() {
        let units: Vec<u16> = bytes
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        String::from_utf16_lossy(&units).trim_start_matches('\u{feff}').to_string()
    } else {
        String::from_utf8_lossy(bytes).into_owned()
    }
}

/// First `X.Y.Z` on the first line of `wsl --version` (works across locales).
pub fn parse_wsl_version(text: &str) -> Option<(u32, u32, u32)> {
    let line = text.lines().find(|l| !l.trim().is_empty())?;
    line.split(|c: char| !(c.is_ascii_digit() || c == '.'))
        .filter_map(|tok| {
            let mut parts = tok.split('.').map(|p| p.parse::<u32>().ok());
            match (parts.next()?, parts.next()?, parts.next()?) {
                (Some(a), Some(b), Some(c)) => Some((a, b, c)),
                _ => None,
            }
        })
        .next()
}

pub fn wsl_version() -> Result<(u32, u32, u32), SandboxError> {
    let out = wsl()
        .arg("--version")
        .output()
        .map_err(|_| SandboxError::new("WSL is not installed. Install it with: wsl --install --no-distribution"))?;
    let text = decode_output(&out.stdout);
    if !out.status.success() {
        return Err(SandboxError::new(
            "This Windows has the old built-in WSL. Update it with: wsl --update",
        ));
    }
    parse_wsl_version(&text).ok_or_else(|| SandboxError::new("Could not read the WSL version"))
}

pub fn check_wsl() -> Result<(u32, u32, u32), SandboxError> {
    let v = wsl_version()?;
    if v < MIN_WSL_VERSION {
        return Err(SandboxError::new(format!(
            "WSL {}.{}.{} is too old (need {}.{}.{}+). Run: wsl --update",
            v.0, v.1, v.2, MIN_WSL_VERSION.0, MIN_WSL_VERSION.1, MIN_WSL_VERSION.2
        )));
    }
    Ok(v)
}

pub fn distro_installed() -> Result<bool, SandboxError> {
    let out = wsl()
        .args(["--list", "--quiet"])
        .output()
        .map_err(|e| SandboxError::new(format!("could not list WSL distros: {e}")))?;
    let text = decode_output(&out.stdout);
    Ok(text.lines().any(|l| l.trim() == DISTRO))
}

pub fn sha256_file(path: &Path) -> Result<String, SandboxError> {
    let mut file = std::fs::File::open(path)
        .map_err(|e| SandboxError::new(format!("cannot open sandbox image: {e}")))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| SandboxError::new(format!("cannot read sandbox image: {e}")))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// Import the sandbox image as the "Volcore" distro after checking its hash.
pub fn install(rootfs: &Path, install_dir: &Path, expected_sha256: &str) -> Result<(), SandboxError> {
    check_wsl()?;
    if distro_installed()? {
        return Err(SandboxError::new("The Volcore sandbox is already installed"));
    }
    let actual = sha256_file(rootfs)?;
    if !actual.eq_ignore_ascii_case(expected_sha256.trim()) {
        return Err(SandboxError::new(
            "The sandbox image failed its integrity check. Reinstall Volcore.",
        ));
    }
    std::fs::create_dir_all(install_dir)
        .map_err(|e| SandboxError::new(format!("cannot create sandbox folder: {e}")))?;
    let out = wsl()
        .arg("--import")
        .arg(DISTRO)
        .arg(install_dir)
        .arg(rootfs)
        .args(["--version", "2"])
        .output()
        .map_err(|e| SandboxError::new(format!("wsl --import failed to start: {e}")))?;
    if !out.status.success() {
        return Err(SandboxError::new(format!(
            "wsl --import failed: {}",
            decode_output(&out.stdout).trim()
        )));
    }
    // Restart so wsl.conf (no Windows drives, no interop) is in force from
    // the first real boot.
    let _ = wsl().args(["--terminate", DISTRO]).output();
    wait_until_ready(Duration::from_secs(60))
}

pub fn uninstall() -> Result<(), SandboxError> {
    if !distro_installed()? {
        return Ok(());
    }
    let out = wsl()
        .args(["--unregister", DISTRO])
        .output()
        .map_err(|e| SandboxError::new(format!("wsl --unregister failed to start: {e}")))?;
    if out.status.success() {
        Ok(())
    } else {
        Err(SandboxError::new("Could not remove the Volcore sandbox"))
    }
}

fn wait_until_ready(max: Duration) -> Result<(), SandboxError> {
    let start = Instant::now();
    loop {
        if let Ok(s) = status() {
            if s.ready {
                return Ok(());
            }
        }
        if start.elapsed() > max {
            return Err(SandboxError::new("The Volcore sandbox did not start"));
        }
        thread::sleep(Duration::from_millis(750));
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SandboxStatus {
    pub runner_version: u32,
    pub ready: bool,
    pub firewall: bool,
    pub gpu: bool,
    pub tamper_events: u32,
    pub running_jobs: u32,
    pub file_hashes: Vec<(String, String)>,
}

impl SandboxStatus {
    /// Every way the VM differs from what this app build expects.
    pub fn integrity_problems(&self) -> Vec<String> {
        let mut problems = Vec::new();
        if self.runner_version != RUNNER_VERSION {
            problems.push(format!("runner version {} (expected {RUNNER_VERSION})", self.runner_version));
        }
        for (path, expected) in EXPECTED_FILE_HASHES {
            match self.file_hashes.iter().find(|(p, _)| p == path) {
                Some((_, actual)) if actual == expected => {}
                Some(_) => problems.push(format!("{path} was modified")),
                None => problems.push(format!("{path} is missing")),
            }
        }
        if self.tamper_events > 0 {
            problems.push(format!("{} tamper event(s) recorded", self.tamper_events));
        }
        problems
    }

    pub fn can_run(&self, network: NetworkMode, gpu: bool) -> Result<(), SandboxError> {
        if !self.ready {
            return Err(SandboxError::new("sandbox is not ready"));
        }
        let problems = self.integrity_problems();
        if !problems.is_empty() {
            return Err(SandboxError::new(format!("sandbox integrity check failed: {}", problems.join("; "))));
        }
        if self.running_jobs > 0 {
            return Err(SandboxError::new("another job is already running"));
        }
        if gpu && !self.gpu {
            return Err(SandboxError::new("GPU is not available in the sandbox"));
        }
        // Without the firewall table loaded, volcore-run reloads it or refuses,
        // so a missing table here is not fatal for egress jobs.
        let _ = network;
        Ok(())
    }
}

pub fn parse_status(text: &str) -> SandboxStatus {
    let mut s = SandboxStatus::default();
    for line in text.lines() {
        let Some((key, value)) = line.split_once('=') else { continue };
        let value = value.trim();
        match key.trim() {
            "version" => s.runner_version = value.parse().unwrap_or(0),
            "ready" => s.ready = value == "1",
            "firewall" => s.firewall = value == "1",
            "gpu" => s.gpu = value == "1",
            "tamper" => s.tamper_events = value.parse().unwrap_or(u32::MAX),
            "running" => s.running_jobs = value.parse().unwrap_or(u32::MAX),
            "hash" => {
                if let Some((hash, path)) = value.split_once(' ') {
                    s.file_hashes.push((path.to_string(), hash.to_string()));
                }
            }
            _ => {}
        }
    }
    s
}

pub fn status() -> Result<SandboxStatus, SandboxError> {
    let out = runner(&["status"])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| SandboxError::new(format!("could not reach the sandbox: {e}")))?;
    if !out.status.success() {
        return Err(SandboxError::new("the sandbox did not answer"));
    }
    Ok(parse_status(&decode_output(&out.stdout)))
}

pub fn kill_job(job_id: &str) -> Result<(), SandboxError> {
    if !is_valid_job_id(job_id) {
        return Err(SandboxError::new("invalid job id"));
    }
    runner(&["kill", job_id])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| SandboxError::new(format!("could not stop job: {e}")))?;
    Ok(())
}

pub fn gc() {
    let _ = runner(&["gc"]).stdin(Stdio::null()).output();
}

/// Fetches the output files packed for a finished job, as the tar the sandbox
/// built. Returns None when the job left no files. Fails with the sandbox's
/// reason when the files broke a limit (exit 75).
pub fn collect_outputs(job_id: &str) -> Result<Option<Vec<u8>>, SandboxError> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    if !is_valid_job_id(job_id) {
        return Err(SandboxError::new("invalid job id"));
    }
    let out = runner(&["collect", job_id])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| SandboxError::new(format!("could not collect job outputs: {e}")))?;
    if out.status.code() == Some(75) {
        return Err(SandboxError::new(decode_output(&out.stderr).trim().to_string()));
    }
    if !out.status.success() {
        return Err(SandboxError::new("could not collect job outputs"));
    }
    let text: String = decode_output(&out.stdout).split_whitespace().collect();
    if text.is_empty() {
        return Ok(None);
    }
    STANDARD
        .decode(text)
        .map(Some)
        .map_err(|_| SandboxError::new("could not read the job's output files"))
}

/// Arguments for `volcore-run run`. Every value is a validated number,
/// identifier or digest-pinned image, so nothing here needs quoting.
pub fn run_args(m: &JobManifest) -> Vec<String> {
    let l = &m.limits;
    vec![
        "run".into(),
        "--id".into(), m.job_id.clone(),
        "--image".into(), m.image.clone(),
        "--cpus-milli".into(), l.cpus_milli.to_string(),
        "--memory-mb".into(), l.memory_mb.to_string(),
        "--pids".into(), l.pids.to_string(),
        "--scratch-mb".into(), l.scratch_mb.to_string(),
        "--timeout".into(), l.timeout_secs.to_string(),
        "--network".into(), match m.network { NetworkMode::None => "none", NetworkMode::Egress => "egress" }.into(),
        "--gpu".into(), if l.gpu { "1" } else { "0" }.into(),
    ]
}

fn safe_token(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_./:@".contains(&b))
}

/// The bundle streamed to volcore-run on stdin (see the runner for layout).
pub fn build_bundle(m: &JobManifest) -> Result<Vec<u8>, SandboxError> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let mut argv = String::new();
    for arg in &m.command {
        argv.push_str(&STANDARD.encode(arg));
        argv.push('\n');
    }
    let mut env = String::new();
    for (k, v) in &m.env {
        env.push_str(k);
        env.push('=');
        env.push_str(v);
        env.push('\n');
    }

    let mut builder = tar::Builder::new(Vec::new());
    let mut add = |path: &str, data: &[u8]| -> Result<(), SandboxError> {
        let mut header = tar::Header::new_gnu();
        header.set_size(data.len() as u64);
        header.set_mode(0o644);
        header.set_mtime(0);
        header.set_uid(0);
        header.set_gid(0);
        header.set_entry_type(tar::EntryType::Regular);
        builder
            .append_data(&mut header, path, data)
            .map_err(|e| SandboxError::new(format!("could not package job: {e}")))
    };
    add("meta/argv.b64", argv.as_bytes())?;
    add("meta/env", env.as_bytes())?;
    for (name, bytes) in m.decoded_inputs().map_err(|e| SandboxError::new(e.0))? {
        add(&format!("work/{name}"), &bytes)?;
    }
    builder
        .into_inner()
        .map_err(|e| SandboxError::new(format!("could not package job: {e}")))
}

#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobOutcome {
    pub exit_code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub output_truncated: bool,
    pub timed_out: bool,
    pub cancelled: bool,
}

fn capture<R: Read + Send + 'static>(mut src: R) -> thread::JoinHandle<(Vec<u8>, bool)> {
    thread::spawn(move || {
        let mut kept = Vec::new();
        let mut truncated = false;
        let mut buf = [0u8; 8192];
        loop {
            match src.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let room = OUTPUT_CAP.saturating_sub(kept.len());
                    if n > room {
                        truncated = true;
                    }
                    // Keep draining past the cap so the job never blocks on a full pipe.
                    kept.extend_from_slice(&buf[..n.min(room)]);
                }
            }
        }
        (kept, truncated)
    })
}

fn stop(child: &mut Child, job_id: &str) {
    let _ = kill_job(job_id);
    let _ = child.kill();
}

/// Run a verified, policy-checked manifest. Blocks until the job ends, is
/// cancelled via `cancel`, or overruns its time limit plus setup allowance.
pub fn run_job(m: &JobManifest, cancel: &AtomicBool) -> Result<JobOutcome, SandboxError> {
    let args = run_args(m);
    if !args.iter().all(|a| safe_token(a)) {
        return Err(SandboxError::new("refusing unsafe sandbox arguments"));
    }
    let bundle = build_bundle(m)?;

    let mut child = wsl()
        .args(["-d", DISTRO, "-u", "root", "--exec", RUNNER])
        .args(&args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| SandboxError::new(format!("could not start the sandbox: {e}")))?;

    let mut stdin = child.stdin.take().expect("stdin piped");
    let writer = thread::spawn(move || {
        let _ = stdin.write_all(&bundle);
        // stdin closes on drop, which ends the tar stream.
    });
    let out = capture(child.stdout.take().expect("stdout piped"));
    let err = capture(child.stderr.take().expect("stderr piped"));

    let deadline = Instant::now() + Duration::from_secs(m.limits.timeout_secs as u64) + SETUP_ALLOWANCE;
    let mut outcome = JobOutcome::default();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) => {}
            Err(_) => break None,
        }
        if cancel.load(Ordering::SeqCst) {
            outcome.cancelled = true;
            stop(&mut child, &m.job_id);
            break child.wait().ok();
        }
        if Instant::now() > deadline {
            outcome.timed_out = true;
            stop(&mut child, &m.job_id);
            break child.wait().ok();
        }
        thread::sleep(Duration::from_millis(200));
    };

    let _ = writer.join();
    let (stdout, t1) = out.join().unwrap_or_default();
    let (stderr, t2) = err.join().unwrap_or_default();
    outcome.stdout = String::from_utf8_lossy(&stdout).into_owned();
    outcome.stderr = String::from_utf8_lossy(&stderr).into_owned();
    outcome.output_truncated = t1 || t2;
    outcome.exit_code = status.and_then(|s| s.code());
    if outcome.exit_code == Some(124) || outcome.exit_code == Some(137) {
        outcome.timed_out = !outcome.cancelled;
    }
    Ok(outcome)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::manifest::tests::sample;

    #[test]
    fn decodes_utf16_and_utf8() {
        let utf16: Vec<u8> = "Volcore\r\nUbuntu\r\n".encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
        assert_eq!(decode_output(&utf16), "Volcore\r\nUbuntu\r\n");
        assert_eq!(decode_output(b"ready=1\n"), "ready=1\n");
    }

    #[test]
    fn parses_wsl_versions() {
        assert_eq!(parse_wsl_version("WSL version: 2.6.1.0\nKernel version: 6.6.87.2-1"), Some((2, 6, 1)));
        assert_eq!(parse_wsl_version("WSL-Version: 2.1.5.0\n"), Some((2, 1, 5)));
        assert_eq!(parse_wsl_version("nonsense"), None);
    }

    #[test]
    fn status_and_integrity() {
        let mut text = format!("version={RUNNER_VERSION}\nready=1\nfirewall=1\ngpu=0\ntamper=0\nrunning=0\n");
        for (path, hash) in EXPECTED_FILE_HASHES {
            text.push_str(&format!("hash={hash} {path}\n"));
        }
        let s = parse_status(&text);
        assert!(s.ready && s.firewall && !s.gpu);
        assert!(s.integrity_problems().is_empty(), "{:?}", s.integrity_problems());
        s.can_run(NetworkMode::Egress, false).unwrap();
        assert!(s.can_run(NetworkMode::None, true).is_err(), "gpu missing");

        let tampered = text.replacen(EXPECTED_FILE_HASHES[0].1, &"0".repeat(64), 1);
        assert!(!parse_status(&tampered).integrity_problems().is_empty());

        let missing = text.replace(&format!("hash={} {}\n", EXPECTED_FILE_HASHES[1].1, EXPECTED_FILE_HASHES[1].0), "");
        assert!(!parse_status(&missing).integrity_problems().is_empty());

        let touched = text.replace("tamper=0", "tamper=1");
        assert!(parse_status(&touched).can_run(NetworkMode::None, false).is_err());

        let garbage = text.replace("tamper=0", "tamper=abc");
        assert!(parse_status(&garbage).can_run(NetworkMode::None, false).is_err());
    }

    #[test]
    fn run_args_are_safe_tokens() {
        let args = run_args(&sample());
        assert!(args.iter().all(|a| safe_token(a)), "{args:?}");
        assert_eq!(args[0], "run");
        assert!(args.windows(2).any(|w| w[0] == "--network" && w[1] == "none"));
    }

    #[test]
    fn bundle_layout() {
        let mut m = sample();
        m.command = vec!["python".into(), "-c".into(), "print('a b')\n".into()];
        let bundle = build_bundle(&m).unwrap();
        let mut archive = tar::Archive::new(&bundle[..]);
        let mut seen = Vec::new();
        for entry in archive.entries().unwrap() {
            let mut e = entry.unwrap();
            let path = e.path().unwrap().to_string_lossy().into_owned();
            let mut body = String::new();
            e.read_to_string(&mut body).unwrap();
            seen.push((path, body));
        }
        assert_eq!(seen[0].0, "meta/argv.b64");
        let decoded: Vec<String> = seen[0]
            .1
            .lines()
            .map(|l| {
                use base64::Engine;
                String::from_utf8(base64::engine::general_purpose::STANDARD.decode(l).unwrap()).unwrap()
            })
            .collect();
        assert_eq!(decoded, m.command);
        assert_eq!(seen[1], ("meta/env".into(), "SEED=42\n".into()));
        assert_eq!(seen[2], ("work/main.py".into(), "print('hi')".into()));
    }
}
