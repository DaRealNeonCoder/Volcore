//! Salad backup: while Volcore shares this PC and no Volcore job is running,
//! keep the owner's Salad app earning. Before a Volcore job starts, close Salad,
//! stop its WSL2 distro and wait until the GPU is idle. Start Salad again when
//! the job ends, and close it again if it comes back during a job.
//!
//! Salad runs every container inside its own WSL2 distro, so stopping it means
//! closing the app and terminating that distro. Both work as the signed-in user;
//! nothing here needs administrator rights and no Windows service is touched.
//!
//! The install folder, process folder and distro name are assumptions taken from
//! sandbox/spikes/salad-control.ps1. Check them on a machine with Salad installed.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};
use volcore_sandbox::wsl;

/// How often the watchdog looks at Salad.
pub const WATCH_EVERY: Duration = Duration::from_secs(5);
/// A GPU counts as idle for a Volcore job only when every GPU uses at most this
/// much memory. Desktop compositing and browsers use a few hundred MiB; a Salad
/// workload uses far more.
pub const GPU_IDLE_MAX_MIB: u32 = 1024;
/// Time Salad gets to close its windows before it is force-stopped.
const CLOSE_GRACE: Duration = Duration::from_secs(5);
/// Salad that closes more than `CRASH_LIMIT` times within this window is left off.
const CRASH_WINDOW: Duration = Duration::from_secs(600);
const CRASH_LIMIT: usize = 3;

#[derive(Debug, Clone, Copy)]
pub struct Timing {
    /// How long a stop may take (including GPU memory draining) before a job is declined.
    pub clear_timeout: Duration,
    /// How long a start may take before it counts as failed.
    pub start_timeout: Duration,
    /// Delay between checks while waiting.
    pub poll: Duration,
    pub crash_window: Duration,
    pub crash_limit: usize,
}

impl Timing {
    pub const LIVE: Timing = Timing {
        clear_timeout: Duration::from_secs(90),
        start_timeout: Duration::from_secs(30),
        poll: Duration::from_secs(1),
        crash_window: CRASH_WINDOW,
        crash_limit: CRASH_LIMIT,
    };
}

/// What the backup is doing right now, in words the UI can show directly.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Phase {
    Off,
    Earning,
    PausedForJob,
    Error,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaladStatus {
    pub installed: bool,
    pub backup_on: bool,
    pub salad_running: bool,
    pub gpu_used_mib: Option<u32>,
    pub gpu_idle: bool,
    pub job_running: bool,
    pub phase: Phase,
    pub message: String,
}

impl SaladStatus {
    fn checking() -> Self {
        SaladStatus {
            installed: false,
            backup_on: false,
            salad_running: false,
            gpu_used_mib: None,
            gpu_idle: false,
            job_running: false,
            phase: Phase::Off,
            message: "Checking Salad…".into(),
        }
    }
}

/// Everything the manager needs from the machine. `WindowsHost` makes the real
/// calls; tests use a fake.
pub trait SaladHost: Send + Sync {
    /// Salad's app processes, as (pid, executable path).
    fn app_processes(&self) -> Vec<(u32, PathBuf)>;
    /// Running WSL distros that belong to Salad. Never Volcore's own distro.
    fn engine_distros(&self) -> Vec<String>;
    /// Where Salad.exe is installed, if it is.
    fn installed_exe(&self) -> Option<PathBuf>;
    /// Ask the Salad app to close, and force it to stop if it does not.
    fn close_app(&self, pids: &[u32]);
    /// Stop Salad's WSL2 distros.
    fn terminate_distros(&self, names: &[String]);
    fn start_app(&self, exe: &Path) -> Result<(), String>;
    /// (used MiB, total MiB) for each GPU. Empty when GPU memory cannot be read.
    fn gpu_memory(&self) -> Vec<(u32, u32)>;
}

#[derive(Default)]
struct Core {
    /// The owner wants Salad to run while no Volcore job needs the machine.
    backup_on: bool,
    job_running: bool,
    /// Salad was running when a Volcore job took over, so start it again afterwards.
    resume_after_job: bool,
    /// Volcore started Salad (or took over an owner's Salad) and keeps it running.
    managed: bool,
    /// Salad closed too often. It stays off until the owner turns the backup on again.
    gave_up: bool,
    crashes: Vec<Instant>,
    last_error: Option<String>,
}

struct Observed {
    app_pids: Vec<u32>,
    engines: Vec<String>,
    exe: Option<PathBuf>,
    gpu: Vec<(u32, u32)>,
}

impl Observed {
    fn active(&self) -> bool {
        !self.app_pids.is_empty() || !self.engines.is_empty()
    }

    fn installed(&self) -> bool {
        self.exe.is_some()
    }
}

pub struct SaladManager {
    host: Box<dyn SaladHost>,
    timing: Timing,
    core: Mutex<Core>,
    last: Mutex<Option<SaladStatus>>,
    emit: Box<dyn Fn(&SaladStatus) + Send + Sync>,
}

impl SaladManager {
    pub fn new(host: Box<dyn SaladHost>, timing: Timing, emit: Box<dyn Fn(&SaladStatus) + Send + Sync>) -> Self {
        Self {
            host,
            timing,
            core: Mutex::new(Core::default()),
            last: Mutex::new(None),
            emit,
        }
    }

    /// Latest status. Never waits for a stop or start that is in progress.
    pub fn status(&self) -> SaladStatus {
        lock(&self.last).clone().unwrap_or_else(SaladStatus::checking)
    }

    /// The owner's Salad backup was turned on or off (Volcore connected or not).
    pub fn set_backup(&self, on: bool) {
        let mut core = lock(&self.core);
        core.backup_on = on;
        core.gave_up = false;
        core.crashes.clear();
        core.last_error = None;
        self.reconcile(&mut core);
        self.publish(&core);
    }

    /// Watchdog: bring Salad in line with what the backup wants right now.
    pub fn tick(&self) {
        let mut core = lock(&self.core);
        self.reconcile(&mut core);
        self.publish(&core);
    }

    /// Call before a Volcore job starts. Err means the job must be declined.
    pub fn preempt_for_job(&self, needs_gpu: bool) -> Result<(), String> {
        let mut core = lock(&self.core);
        let before = self.observe(false);
        core.job_running = true;
        // Closing Salad for a job is not a crash, so it must not count as one.
        core.managed = false;
        core.resume_after_job = before.active();
        self.publish(&core);

        let outcome = if before.installed() || before.active() {
            self.clear_for_job(needs_gpu)
        } else {
            Ok(())
        };
        match outcome {
            Ok(()) => {
                core.last_error = None;
                self.publish(&core);
                Ok(())
            }
            Err(error) => {
                core.job_running = false;
                core.last_error = Some(error.clone());
                self.reconcile(&mut core);
                self.publish(&core);
                Err(error)
            }
        }
    }

    /// Call after a Volcore job has ended, however it ended.
    pub fn job_finished(&self) {
        let mut core = lock(&self.core);
        core.job_running = false;
        self.reconcile(&mut core);
        self.publish(&core);
    }

    /// Call when Volcore is quitting. Closes the Salad app and engine that Volcore
    /// started or took over, and turns the backup off so nothing restarts them.
    /// The owner's own Salad is left alone when the backup was never on.
    pub fn shutdown(&self) {
        let mut core = lock(&self.core);
        core.backup_on = false;
        core.resume_after_job = false;
        self.reconcile(&mut core);
        self.publish(&core);
    }

    fn observe(&self, with_gpu: bool) -> Observed {
        let processes = self.host.app_processes();
        let exe = self
            .host
            .installed_exe()
            .or_else(|| processes.first().map(|(_, path)| path.clone()));
        Observed {
            app_pids: processes.iter().map(|(pid, _)| *pid).collect(),
            engines: self.host.engine_distros(),
            exe,
            gpu: if with_gpu { self.host.gpu_memory() } else { Vec::new() },
        }
    }

    /// Make Salad match the current state. Must be called with `core` locked.
    fn reconcile(&self, core: &mut Core) {
        let obs = self.observe(false);

        if core.job_running {
            // A Volcore job owns the GPU. Salad stays closed even if it came back.
            core.managed = false;
            if obs.active() {
                self.close_and_clear(&obs);
            }
            return;
        }

        let want = core.backup_on || core.resume_after_job;
        if !want {
            // Only Salad that Volcore is keeping running is closed here. Salad the
            // owner started on their own is left alone.
            if core.managed && obs.active() {
                self.close_and_clear(&obs);
            }
            core.managed = false;
            core.resume_after_job = false;
            return;
        }

        if obs.active() {
            core.managed = core.backup_on;
            core.resume_after_job = false;
            return;
        }

        if core.gave_up {
            return;
        }
        // Salad that Volcore was keeping running has closed on its own.
        if core.managed && self.note_crash(core) {
            return;
        }
        let Some(exe) = obs.exe.clone() else {
            core.resume_after_job = false;
            return;
        };

        match self.start_and_wait(&exe) {
            Ok(()) => {
                core.managed = core.backup_on;
                core.resume_after_job = false;
                core.last_error = None;
            }
            Err(error) => {
                // Stays managed, so a failed start counts toward the crash limit
                // and retries are bounded.
                core.managed = core.backup_on;
                core.resume_after_job = false;
                core.last_error = Some(error);
            }
        }
    }

    /// Record one unexpected closure. Returns true when Salad has closed too often
    /// and must stay off.
    fn note_crash(&self, core: &mut Core) -> bool {
        let now = Instant::now();
        core.crashes.retain(|at| now.duration_since(*at) < self.timing.crash_window);
        core.crashes.push(now);
        if core.crashes.len() <= self.timing.crash_limit {
            return false;
        }
        core.gave_up = true;
        core.managed = false;
        core.last_error = Some(
            "Salad keeps closing, so Volcore has stopped restarting it. Open Salad to check it, then turn the Salad backup off and on.".into(),
        );
        true
    }

    /// Close Salad and wait until it is gone and, for a GPU job, the GPU is idle.
    fn clear_for_job(&self, needs_gpu: bool) -> Result<(), String> {
        let deadline = Instant::now() + self.timing.clear_timeout;
        loop {
            let obs = self.observe(needs_gpu);
            let failure = if obs.active() {
                // Also repeats the close if Salad has restarted since the last pass.
                self.close_and_clear(&obs);
                "Could not stop Salad for this job".to_string()
            } else if !needs_gpu || gpu_is_idle(&obs.gpu) {
                return Ok(());
            } else {
                format!("Could not free the GPU for this job: {}", gpu_problem(&obs.gpu))
            };
            if Instant::now() >= deadline {
                return Err(format!("{failure}."));
            }
            thread::sleep(self.timing.poll);
        }
    }

    fn close_and_clear(&self, obs: &Observed) {
        // Close the app first: while it runs, it can start its containers again.
        if !obs.app_pids.is_empty() {
            self.host.close_app(&obs.app_pids);
        }
        if !obs.engines.is_empty() {
            self.host.terminate_distros(&obs.engines);
        }
    }

    fn start_and_wait(&self, exe: &Path) -> Result<(), String> {
        self.host.start_app(exe)?;
        let deadline = Instant::now() + self.timing.start_timeout;
        while Instant::now() < deadline {
            if self.observe(false).active() {
                return Ok(());
            }
            thread::sleep(self.timing.poll);
        }
        Err("Salad did not start. Open Salad to check it.".into())
    }

    fn publish(&self, core: &Core) {
        let obs = self.observe(true);
        let installed = obs.installed();
        let active = obs.active();
        let (phase, message) = describe(
            installed,
            active,
            core.backup_on,
            core.job_running,
            core.last_error.as_deref(),
        );
        let status = SaladStatus {
            installed,
            backup_on: core.backup_on,
            salad_running: active,
            gpu_used_mib: obs.gpu.iter().map(|&(used, _)| used).max(),
            gpu_idle: gpu_is_idle(&obs.gpu),
            job_running: core.job_running,
            phase,
            message,
        };
        let changed = {
            let mut last = lock(&self.last);
            let changed = last.as_ref() != Some(&status);
            *last = Some(status.clone());
            changed
        };
        if changed {
            (self.emit)(&status);
        }
    }
}

/// Phase and owner-facing message for the current state.
pub fn describe(
    installed: bool,
    active: bool,
    backup_on: bool,
    job_running: bool,
    last_error: Option<&str>,
) -> (Phase, String) {
    if job_running {
        return (Phase::PausedForJob, "Paused while a Volcore job runs. It restarts when the job ends.".into());
    }
    if let Some(error) = last_error {
        return (Phase::Error, error.to_string());
    }
    if !installed && !active {
        return (
            Phase::Off,
            "Salad is not installed. Install it from salad.com, then sign in with Google once.".into(),
        );
    }
    if !backup_on {
        return (Phase::Off, "Salad backup is off.".into());
    }
    if active {
        (Phase::Earning, "Salad runs whenever no Volcore job needs the GPU.".into())
    } else {
        (Phase::Earning, "Starting Salad…".into())
    }
}

/// True only when every GPU is under the idle limit. No readings means not idle.
pub fn gpu_is_idle(readings: &[(u32, u32)]) -> bool {
    !readings.is_empty() && readings.iter().all(|&(used, _)| used <= GPU_IDLE_MAX_MIB)
}

fn gpu_problem(readings: &[(u32, u32)]) -> String {
    match readings.iter().map(|&(used, _)| used).max() {
        Some(used) => format!("GPU memory is still in use ({used} MiB)"),
        None => "GPU memory could not be read".to_string(),
    }
}

/// Parses `nvidia-smi --query-gpu=memory.used,memory.total --format=csv,noheader,nounits`.
pub fn parse_gpu_memory(csv: &str) -> Vec<(u32, u32)> {
    csv.lines()
        .filter_map(|line| {
            let (used, total) = line.split_once(',')?;
            Some((used.trim().parse::<u32>().ok()?, total.trim().parse::<u32>().ok()?))
        })
        .collect()
}

/// Salad's app and engine processes live under a Salad folder in a Program Files
/// or AppData\Local\Programs location. Anything else (such as a folder that
/// merely happens to be called "salad") is never touched.
pub fn is_salad_app_path(path: &Path) -> bool {
    let lower = path.to_string_lossy().to_ascii_lowercase().replace('/', "\\");
    lower.ends_with(".exe")
        && ["\\programs\\salad\\", "\\program files\\salad\\", "\\program files (x86)\\salad\\"]
            .iter()
            .any(|dir| lower.contains(*dir))
}

/// Salad's WSL2 distro. Volcore's own distro is never a match.
pub fn is_salad_distro(name: &str) -> bool {
    let name = name.trim();
    !name.eq_ignore_ascii_case(wsl::DISTRO) && name.to_ascii_lowercase().contains("salad")
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Absolute path to a Windows tool, so a copy planted earlier on PATH is never run.
fn system32(exe: &str) -> PathBuf {
    let root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
    PathBuf::from(root).join("System32").join(exe)
}

/// Runs without flashing a console window.
fn quiet(mut cmd: Command) -> Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn taskkill(args: &[&str]) {
    let mut cmd = quiet(Command::new(system32("taskkill.exe")));
    let _ = cmd.args(args).output();
}

/// The real machine. Every call is a plain process or file check; nothing needs
/// administrator rights.
pub struct WindowsHost;

impl WindowsHost {
    fn wsl(args: &[&str]) -> Option<std::process::Output> {
        let mut cmd = quiet(Command::new(system32("wsl.exe")));
        cmd.env("WSL_UTF8", "1");
        cmd.args(args).output().ok()
    }
}

impl SaladHost for WindowsHost {
    fn app_processes(&self) -> Vec<(u32, PathBuf)> {
        let system = sysinfo::System::new_all();
        system
            .processes()
            .iter()
            .filter_map(|(pid, process)| {
                let exe = process.exe()?;
                is_salad_app_path(exe).then(|| (pid.as_u32(), exe.to_path_buf()))
            })
            .collect()
    }

    fn engine_distros(&self) -> Vec<String> {
        match Self::wsl(&["-l", "-q", "--running"]) {
            Some(out) if out.status.success() => wsl::decode_output(&out.stdout)
                .lines()
                .map(|line| line.trim().trim_matches('\0').to_string())
                .filter(|name| is_salad_distro(name))
                .collect(),
            _ => Vec::new(),
        }
    }

    fn installed_exe(&self) -> Option<PathBuf> {
        let mut candidates = Vec::new();
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            candidates.push(PathBuf::from(local).join("Programs").join("Salad").join("Salad.exe"));
        }
        for var in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Some(dir) = std::env::var_os(var) {
                candidates.push(PathBuf::from(dir).join("Salad").join("Salad.exe"));
            }
        }
        candidates.into_iter().find(|path| path.is_file())
    }

    fn close_app(&self, pids: &[u32]) {
        // Ask first, so Salad can close its windows and containers cleanly.
        let pid_strings: Vec<String> = pids.iter().map(|pid| pid.to_string()).collect();
        for pid in &pid_strings {
            taskkill(&["/PID", pid.as_str(), "/T"]);
        }
        thread::sleep(CLOSE_GRACE);
        for pid in &pid_strings {
            taskkill(&["/F", "/T", "/PID", pid.as_str()]);
        }
    }

    fn terminate_distros(&self, names: &[String]) {
        for name in names {
            // Checked again here: only Salad's own distros are ever terminated.
            if is_salad_distro(name) {
                let _ = Self::wsl(&["--terminate", name.as_str()]);
            }
        }
    }

    fn start_app(&self, exe: &Path) -> Result<(), String> {
        // Salad's own logs must not leak into Volcore's console (or the test output).
        quiet(Command::new(exe))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Could not start Salad: {e}"))
    }

    fn gpu_memory(&self) -> Vec<(u32, u32)> {
        let mut cmd = quiet(Command::new(system32("nvidia-smi.exe")));
        cmd.args(["--query-gpu=memory.used,memory.total", "--format=csv,noheader,nounits"]);
        match cmd.output() {
            Ok(out) if out.status.success() => parse_gpu_memory(&String::from_utf8_lossy(&out.stdout)),
            _ => Vec::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    const APP_PATH: &str = r"C:\Users\Owner\AppData\Local\Programs\Salad\Salad.exe";

    #[derive(Default)]
    struct FakeState {
        apps: Vec<u32>,
        engines: Vec<String>,
        exe: Option<PathBuf>,
        gpu: Vec<(u32, u32)>,
        /// GPU memory use once Salad's distro is terminated (the GPU drains).
        gpu_after_terminate: Option<u32>,
        /// The app ignores close requests.
        stubborn: bool,
        /// Starting Salad brings its app up.
        start_opens_app: bool,
        starts: u32,
    }

    struct FakeHost(Arc<Mutex<FakeState>>);

    impl SaladHost for FakeHost {
        fn app_processes(&self) -> Vec<(u32, PathBuf)> {
            lock(&self.0).apps.iter().map(|pid| (*pid, PathBuf::from(APP_PATH))).collect()
        }

        fn engine_distros(&self) -> Vec<String> {
            lock(&self.0).engines.clone()
        }

        fn installed_exe(&self) -> Option<PathBuf> {
            lock(&self.0).exe.clone()
        }

        fn close_app(&self, _pids: &[u32]) {
            let mut s = lock(&self.0);
            if !s.stubborn {
                s.apps.clear();
            }
        }

        fn terminate_distros(&self, _names: &[String]) {
            let mut s = lock(&self.0);
            s.engines.clear();
            let after = s.gpu_after_terminate;
            if let Some(used) = after {
                for gpu in s.gpu.iter_mut() {
                    gpu.0 = used;
                }
            }
        }

        fn start_app(&self, _exe: &Path) -> Result<(), String> {
            let mut s = lock(&self.0);
            s.starts += 1;
            if s.start_opens_app {
                s.apps = vec![4242];
            }
            Ok(())
        }

        fn gpu_memory(&self) -> Vec<(u32, u32)> {
            lock(&self.0).gpu.clone()
        }
    }

    const FAST: Timing = Timing {
        clear_timeout: Duration::from_millis(200),
        start_timeout: Duration::from_millis(200),
        poll: Duration::from_millis(1),
        crash_window: Duration::from_secs(600),
        crash_limit: 3,
    };

    fn setup(state: FakeState) -> (SaladManager, Arc<Mutex<FakeState>>) {
        let shared = Arc::new(Mutex::new(state));
        let manager = SaladManager::new(Box::new(FakeHost(shared.clone())), FAST, Box::new(|_: &SaladStatus| {}));
        (manager, shared)
    }

    fn installed() -> Option<PathBuf> {
        Some(PathBuf::from(APP_PATH))
    }

    #[test]
    fn preempt_closes_salad_and_waits_for_the_gpu() {
        let (manager, state) = setup(FakeState {
            apps: vec![1],
            engines: vec!["Salad Enterprise Linux".into()],
            exe: installed(),
            gpu: vec![(3000, 4096)],
            gpu_after_terminate: Some(300),
            ..Default::default()
        });
        manager.set_backup(true);

        assert_eq!(manager.preempt_for_job(true), Ok(()));
        let s = lock(&state);
        assert!(s.apps.is_empty());
        assert!(s.engines.is_empty());
        assert_eq!(s.gpu[0].0, 300);
    }

    #[test]
    fn preempt_declines_while_the_gpu_stays_busy() {
        let (manager, _state) = setup(FakeState { exe: installed(), gpu: vec![(3000, 4096)], ..Default::default() });

        let error = manager.preempt_for_job(true).unwrap_err();
        assert!(error.contains("GPU"), "{error}");
        assert!(!manager.status().job_running);
    }

    #[test]
    fn preempt_ignores_the_gpu_when_salad_is_not_involved() {
        let (manager, _state) = setup(FakeState { exe: None, gpu: vec![(3000, 4096)], ..Default::default() });

        assert_eq!(manager.preempt_for_job(true), Ok(()));
    }

    #[test]
    fn preempt_declines_when_salad_will_not_close() {
        let (manager, _state) = setup(FakeState {
            apps: vec![1],
            exe: installed(),
            stubborn: true,
            ..Default::default()
        });

        let error = manager.preempt_for_job(false).unwrap_err();
        assert!(error.contains("Salad"), "{error}");
    }

    #[test]
    fn job_end_restarts_salad_when_the_backup_is_on() {
        let (manager, state) = setup(FakeState { apps: vec![1], exe: installed(), start_opens_app: true, ..Default::default() });
        manager.set_backup(true);

        assert_eq!(manager.preempt_for_job(false), Ok(()));
        assert!(lock(&state).apps.is_empty());
        manager.job_finished();

        let s = lock(&state);
        assert_eq!(s.starts, 1);
        assert_eq!(s.apps, vec![4242]);
    }

    #[test]
    fn job_end_leaves_salad_off_when_the_backup_is_off() {
        let (manager, state) = setup(FakeState { exe: installed(), start_opens_app: true, ..Default::default() });

        assert_eq!(manager.preempt_for_job(false), Ok(()));
        manager.job_finished();

        assert_eq!(lock(&state).starts, 0);
    }

    #[test]
    fn job_end_restores_the_owners_salad_even_with_the_backup_off() {
        let (manager, state) = setup(FakeState { apps: vec![7], exe: installed(), start_opens_app: true, ..Default::default() });

        assert_eq!(manager.preempt_for_job(false), Ok(()));
        assert!(lock(&state).apps.is_empty());
        manager.job_finished();

        let s = lock(&state);
        assert_eq!(s.starts, 1);
        assert_eq!(s.apps, vec![4242]);
    }

    #[test]
    fn watchdog_restarts_salad_that_closed_on_its_own() {
        let (manager, state) = setup(FakeState { exe: installed(), start_opens_app: true, ..Default::default() });
        manager.set_backup(true);
        assert_eq!(lock(&state).starts, 1);

        lock(&state).apps.clear();
        manager.tick();

        let s = lock(&state);
        assert_eq!(s.starts, 2);
        assert_eq!(s.apps, vec![4242]);
    }

    #[test]
    fn watchdog_gives_up_after_repeated_closures() {
        let (manager, state) = setup(FakeState { exe: installed(), start_opens_app: true, ..Default::default() });
        manager.set_backup(true);

        // Closed CRASH_LIMIT times is still restarted; one more and it stays off.
        for _ in 0..4 {
            lock(&state).apps.clear();
            manager.tick();
        }
        assert_eq!(lock(&state).starts, 4);
        assert!(manager.status().message.contains("keeps closing"));

        lock(&state).apps.clear();
        manager.tick();
        assert_eq!(lock(&state).starts, 4);

        // Turning the backup off and on again clears the limit.
        manager.set_backup(false);
        manager.set_backup(true);
        assert_eq!(lock(&state).starts, 5);
    }

    #[test]
    fn watchdog_closes_salad_that_returns_during_a_job() {
        let (manager, state) = setup(FakeState { exe: installed(), start_opens_app: true, ..Default::default() });
        manager.set_backup(true);
        assert_eq!(manager.preempt_for_job(false), Ok(()));

        lock(&state).apps = vec![9];
        manager.tick();

        assert!(lock(&state).apps.is_empty());
        assert_eq!(lock(&state).starts, 1);
    }

    #[test]
    fn turning_the_backup_off_closes_only_salad_volcore_started() {
        let (manager, state) = setup(FakeState { exe: installed(), start_opens_app: true, ..Default::default() });
        manager.set_backup(true);
        assert_eq!(lock(&state).apps, vec![4242]);

        manager.set_backup(false);

        let s = lock(&state);
        assert!(s.apps.is_empty());
        assert_eq!(s.starts, 1);
    }

    #[test]
    fn owners_salad_is_not_closed_when_the_backup_is_off() {
        let (manager, state) = setup(FakeState { apps: vec![7], exe: installed(), ..Default::default() });

        manager.tick();
        manager.set_backup(false);

        assert_eq!(lock(&state).apps, vec![7]);
    }

    #[test]
    fn shutdown_closes_salad_volcore_started_and_nothing_restarts_it() {
        let (manager, state) = setup(FakeState { exe: installed(), start_opens_app: true, ..Default::default() });
        manager.set_backup(true);
        assert_eq!(lock(&state).apps, vec![4242]);

        manager.shutdown();
        manager.tick();

        let s = lock(&state);
        assert!(s.apps.is_empty());
        assert_eq!(s.starts, 1);
    }

    #[test]
    fn shutdown_closes_the_salad_engine_volcore_took_over() {
        let (manager, state) = setup(FakeState { engines: vec!["Salad Enterprise Linux".into()], exe: installed(), ..Default::default() });
        manager.set_backup(true);

        manager.shutdown();

        assert!(lock(&state).engines.is_empty());
    }

    #[test]
    fn shutdown_leaves_the_owners_salad_when_the_backup_was_never_on() {
        let (manager, state) = setup(FakeState { apps: vec![7], exe: installed(), ..Default::default() });

        manager.tick();
        manager.shutdown();

        assert_eq!(lock(&state).apps, vec![7]);
    }

    #[test]
    fn only_salad_app_paths_are_matched() {
        assert!(is_salad_app_path(Path::new(APP_PATH)));
        assert!(is_salad_app_path(Path::new(r"C:\Program Files\Salad\SaladEngine.exe")));
        assert!(is_salad_app_path(Path::new(r"C:\Program Files (x86)\Salad\Salad.exe")));
        assert!(!is_salad_app_path(Path::new(r"C:\Users\Owner\Downloads\salad\recipe.exe")));
        assert!(!is_salad_app_path(Path::new(r"C:\Windows\System32\notepad.exe")));
        assert!(!is_salad_app_path(Path::new(r"C:\Program Files\Salad\readme.txt")));
    }

    #[test]
    fn only_salad_distros_are_terminated_never_volcore() {
        assert!(is_salad_distro("Salad Enterprise Linux"));
        assert!(is_salad_distro("  salad-engine  "));
        assert!(!is_salad_distro("Volcore"));
        assert!(!is_salad_distro("volcore"));
        assert!(!is_salad_distro("Ubuntu-24.04"));
    }

    #[test]
    fn gpu_is_idle_only_when_every_gpu_is_under_the_limit() {
        assert!(gpu_is_idle(&[(462, 4096)]));
        assert!(!gpu_is_idle(&[(462, 4096), (3000, 8192)]));
        assert!(!gpu_is_idle(&[]));
    }

    #[test]
    fn parses_nvidia_smi_memory_and_skips_bad_lines() {
        assert_eq!(parse_gpu_memory("462, 4096\r\n"), vec![(462, 4096)]);
        assert_eq!(parse_gpu_memory("462, 4096\n1024, 8192\n"), vec![(462, 4096), (1024, 8192)]);
        assert_eq!(parse_gpu_memory("[Not Supported], 4096\n"), Vec::new());
        assert_eq!(parse_gpu_memory(""), Vec::new());
    }

    #[test]
    fn describe_gives_one_phase_per_state() {
        assert_eq!(describe(true, true, true, true, None).0, Phase::PausedForJob);
        assert_eq!(describe(true, true, true, false, Some("x")).0, Phase::Error);
        assert_eq!(describe(false, false, true, false, None).0, Phase::Off);
        assert_eq!(describe(true, false, false, false, None).0, Phase::Off);
        assert_eq!(describe(true, true, true, false, None).0, Phase::Earning);
    }

    /// Drives the real Salad app on this PC: close it for a job, watch it during
    /// the job, then start it again. Needs Salad running and signed in first.
    /// Run with: cargo test live_salad_cycle -- --ignored --nocapture
    #[test]
    #[ignore = "drives the real Salad app on this PC"]
    fn live_salad_cycle() {
        let manager = SaladManager::new(Box::new(WindowsHost), Timing::LIVE, Box::new(|_: &SaladStatus| {}));
        assert!(!WindowsHost.app_processes().is_empty(), "start Salad and sign in first");

        manager.set_backup(true);
        eprintln!("backup on: {:?}", manager.status());

        let started = Instant::now();
        manager
            .preempt_for_job(true)
            .expect("Salad should close and the GPU should go idle");
        eprintln!("stop for job took {:.1}s; status: {:?}", started.elapsed().as_secs_f32(), manager.status());
        assert!(WindowsHost.app_processes().is_empty(), "Salad app still running after the stop");
        assert!(WindowsHost.engine_distros().is_empty(), "Salad engine still running after the stop");

        // Watchdog ticks during the job: does Salad (or its service) bring the app back?
        let mut came_back = 0;
        for second in 1..=4 {
            thread::sleep(Duration::from_secs(5));
            let running = !WindowsHost.app_processes().is_empty();
            if running {
                came_back += 1;
            }
            eprintln!("job running, {}s: app running before tick = {running}", second * 5);
            manager.tick();
        }
        eprintln!("times Salad came back during the job: {came_back}");

        manager.job_finished();
        let started = Instant::now();
        while WindowsHost.app_processes().is_empty() && started.elapsed() < Duration::from_secs(60) {
            thread::sleep(Duration::from_secs(1));
        }
        eprintln!("restart after job took {:.1}s; status: {:?}", started.elapsed().as_secs_f32(), manager.status());
        assert!(!WindowsHost.app_processes().is_empty(), "Salad did not restart after the job");

        manager.set_backup(false);
        eprintln!("backup off: {:?}", manager.status());
    }

    /// Turns the backup on so Volcore starts the real Salad app, then runs the quit
    /// path and checks that Salad and its engine are closed and stay closed. Needs
    /// Salad installed and signed in, and Salad closed before the test starts.
    /// Run with: cargo test live_salad_closes_on_quit -- --ignored --nocapture
    #[test]
    #[ignore = "drives the real Salad app on this PC"]
    fn live_salad_closes_on_quit() {
        assert!(WindowsHost.installed_exe().is_some(), "Salad is not installed");
        assert!(WindowsHost.app_processes().is_empty(), "close Salad before this test, so it only closes Salad it started");
        let manager = SaladManager::new(Box::new(WindowsHost), Timing::LIVE, Box::new(|_: &SaladStatus| {}));

        manager.set_backup(true);
        assert!(!WindowsHost.app_processes().is_empty(), "Salad did not start");
        thread::sleep(Duration::from_secs(10));
        eprintln!(
            "before quit: app running = {}, engines = {:?}",
            !WindowsHost.app_processes().is_empty(),
            WindowsHost.engine_distros()
        );

        let started = Instant::now();
        manager.shutdown();
        eprintln!("quit path took {:.1}s; status: {:?}", started.elapsed().as_secs_f32(), manager.status());
        assert!(WindowsHost.app_processes().is_empty(), "Salad app still running after quit");
        assert!(WindowsHost.engine_distros().is_empty(), "Salad engine still running after quit");

        manager.tick();
        thread::sleep(Duration::from_secs(3));
        assert!(WindowsHost.app_processes().is_empty(), "Salad restarted after quit");
    }
}
