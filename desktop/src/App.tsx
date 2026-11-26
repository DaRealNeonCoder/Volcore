import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { LocalAI } from "./LocalAI";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check,
  CircleHelp,
  Cpu,
  Gauge,
  HardDrive,
  Laptop,
  LayoutDashboard,
  Link2,
  MemoryStick,
  MonitorCog,
  Pause,
  Play,
  Power,
  RefreshCw,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Thermometer,
  Wallet,
  Wifi,
  X,
  Zap,
} from "lucide-react";
import {
  defaultResources,
  demoActivity,
  demoEarnings,
  demoHardware,
  demoJobs,
  demoMetrics,
  estimateNet,
  formatCurrency,
} from "./services/demo";
import { appConfig, unavailableBackendMessage } from "./services/config";
import { loadPreferences, savePreferences } from "./services/preferences";
import { detectHardware, reverifyHardware, getHardwareFingerprint } from "./services/hardware";
import { evaluateHardware, sharingBlockReason, type HardwareCheck } from "./services/hardwareCheck";
import { realProvider } from "./services/realProvider";
import { installSandbox, resetSandbox, sandboxProblem, sandboxStatus, type SandboxReport } from "./services/sandbox";
import { onSaladStatus, saladActivityFor, saladBadge, saladStatus, setSaladBackup, type SaladStatus } from "./services/salad";
import { initializeProvider, disconnectProvider, redeemInvite, requestLinkCode, updateResources as pushResourcesToServer } from "./services/providerClient";
import type { ActivityCategory, ActivityEvent, EarningsSnapshot, HardwareSnapshot, Job, JobStatus, MetricsSnapshot, Page, PersistedPreferences, ResourceConfig, SharingState } from "./types";
import type { PayoutInfo } from "./services/contracts";

type Hardware = typeof demoHardware;

// Real mode never shows demo numbers: until the first reading arrives it shows zeros.
const realMode = appConfig.mode === "real";
const unknownHardware: Hardware = { cpuName: "Reading hardware…", cpuCores: 0, ramTotalGb: 0, gpuName: "Reading hardware…", gpuMemoryGb: null, storageTotalGb: 0, os: "" };
const emptyMetrics: MetricsSnapshot = { cpuTotal: 0, cpuVolcore: 0, ramTotal: 0, ramVolcore: 0, gpuTotal: null, gpuVolcore: null, gpuMemory: null, disk: 0, network: 0, gpuTemp: null, cpuTemp: null };
const emptyEarnings: EarningsSnapshot = { today: 0, week: 0, month: 0, lifetime: 0, pending: 0, chart: new Array<number>(14).fill(0) };

type EarningTransaction = { id: string; description: string; amount: number; status: "estimated" | "finalized" };

const initialPreferences: PersistedPreferences = {
  setupComplete: false,
  accountName: realMode ? "This machine" : "Demo Host",
  sharingState: "ready",
  resources: defaultResources,
  hardwareFingerprint: null,
  saladBackup: true,
};

const navItems: Array<{ id: Page; label: string; icon: typeof LayoutDashboard }> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "local-ai", label: "Local AI", icon: Sparkles },
  { id: "resources", label: "Resources", icon: SlidersHorizontal },
  { id: "jobs", label: "Jobs", icon: Zap },
  { id: "earnings", label: "Earnings", icon: Wallet },
  { id: "activity", label: "Activity", icon: Activity },
  { id: "settings", label: "Settings", icon: Settings2 },
];

function toProviderResources(resources: ResourceConfig) {
  return {
    cpuLimit: resources.cpuLimit,
    ramLimitGb: resources.ramLimitGb,
    gpuEnabled: resources.gpuEnabled,
    storageLimitGb: resources.storageLimitGb,
    electricityRate: resources.electricityRate,
    pauseOnInput: resources.pauseOnInput,
    pauseOnFullscreen: resources.pauseOnFullscreen,
    maxGpuTemp: resources.maxGpuTemp,
    maxCpuTemp: resources.maxCpuTemp,
  };
}

function App() {
  const [preferences, setPreferences] = useState<PersistedPreferences | null>(null);
  const [page, setPage] = useState<Page>("overview");
  const [metrics, setMetrics] = useState<MetricsSnapshot>(() => (realMode ? emptyMetrics : demoMetrics()));
  const [jobs, setJobs] = useState<Job[]>(realMode ? [] : demoJobs);
  const [activity, setActivity] = useState<ActivityEvent[]>(realMode ? [] : demoActivity);
  const [earnings, setEarnings] = useState<EarningsSnapshot>(realMode ? emptyEarnings : demoEarnings);
  const [transactions, setTransactions] = useState<EarningTransaction[]>([]);
  const [payout, setPayout] = useState<PayoutInfo | null>(null);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [tick, setTick] = useState(0);
  const [hardwareCheck, setHardwareCheck] = useState<HardwareCheck | null>(null);
  const [verifyingHardware, setVerifyingHardware] = useState(false);
  const [realHardware, setRealHardware] = useState<HardwareSnapshot | null>(null);
  const [serverConnected, setServerConnected] = useState(false);
  const [salad, setSalad] = useState<SaladStatus | null>(null);

  const logActivity = (event: Omit<ActivityEvent, "id" | "time">) => {
    setActivity((current) => [{ ...event, id: `activity-${Date.now()}`, time: "Just now" }, ...current]);
  };

  useEffect(() => {
    detectHardware().then(setRealHardware).catch(console.error);
  }, []);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    let previous: SaladStatus | null = null;
    const handleSalad = (status: SaladStatus) => {
      const entry = saladActivityFor(previous, status);
      previous = status;
      setSalad(status);
      if (entry) logActivity({ category: "sharing", ...entry });
    };
    // Browser preview has no native side; the card then just shows "Checking".
    void saladStatus().then(handleSalad).catch(() => undefined);
    void onSaladStatus(handleSalad)
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    void loadPreferences(initialPreferences).then(setPreferences);
  }, []);

  // Check once a profile exists (and again when onboarding finishes), not on every preference change.
  const profileReady = preferences?.setupComplete ?? false;
  useEffect(() => {
    if (!profileReady) return;
    void runHardwareCheck(preferences?.hardwareFingerprint ?? null);
  }, [profileReady]);

  const runHardwareCheck = async (stored: string | null) => {
    let current: string | null = null;
    try {
      current = (await getHardwareFingerprint()).fingerprint;
    } catch (error) {
      console.error("Hardware check failed:", error);
    }
    const check = evaluateHardware(stored, current);
    setHardwareCheck(check);
    // Legacy profile with no saved fingerprint: take this reading as the baseline.
    if (check.status === "verified" && stored === null && current !== null) {
      setPreferences((prev) => (prev && !prev.hardwareFingerprint ? { ...prev, hardwareFingerprint: current } : prev));
    }
  };

  const handleReverifyHardware = async () => {
    setVerifyingHardware(true);
    try {
      const { fingerprint } = await reverifyHardware();
      const previous = preferences?.hardwareFingerprint ?? null;
      const changed = previous !== null && previous !== fingerprint;
      // Re-verifying is the owner accepting the current hardware. The server
      // also checks the hardware it is sent, so this only lifts the local block.
      setPreferences((prev) => (prev ? { ...prev, hardwareFingerprint: fingerprint } : prev));
      setHardwareCheck({ status: "verified", stored: fingerprint, current: fingerprint });
      setRealHardware(await detectHardware());
      logActivity(
        changed
          ? { category: "system", title: "Hardware change accepted", detail: "The new hardware profile is saved. Review your sharing limits before you start.", tone: "warning" }
          : { category: "system", title: "Hardware re-verified", detail: "Hardware matches the saved profile.", tone: "positive" },
      );
    } catch (error) {
      console.error("Re-verification failed:", error);
      logActivity({ category: "system", title: "Hardware re-verification failed", detail: "Could not read this machine's hardware. The saved profile is unchanged.", tone: "warning" });
    } finally {
      setVerifyingHardware(false);
    }
  };

  useEffect(() => {
    if (preferences) void savePreferences(preferences);
  }, [preferences]);

  // Demo mode animates made-up numbers. Real mode reads this machine every few seconds.
  useEffect(() => {
    if (!preferences?.setupComplete) return undefined;
    if (realMode) {
      const sample = () => { void realProvider.metrics.snapshot().then(setMetrics).catch(() => undefined); };
      sample();
      const timer = window.setInterval(sample, 3000);
      return () => window.clearInterval(timer);
    }
    const timer = window.setInterval(() => {
      setTick((value) => value + 1);
      setMetrics(demoMetrics(tick + 1));
    }, 2600);
    return () => window.clearInterval(timer);
  }, [preferences?.setupComplete, tick]);

  useEffect(() => {
    if (realMode || preferences?.sharingState !== "working") return undefined;
    const timer = window.setInterval(() => {
      setJobs((current) => current.map((job) => {
        if (job.status !== "running" || job.progress === null) return job;
        const next = Math.min(100, job.progress + 2);
        return next === 100 ? { ...job, progress: next, status: "completed", runtime: "01:31:42" } : { ...job, progress: next };
      }));
    }, 3000);
    return () => window.clearInterval(timer);
  }, [preferences?.sharingState]);

  // Real mode: the local job list, plus the server's earnings and payout status while the app runs.
  // The server answers only while connected, so a failed read keeps the last values.
  useEffect(() => {
    if (!realMode || !preferences?.setupComplete) return undefined;
    let active = true;
    const refreshJobs = () => {
      realProvider.jobs.history().then((list) => { if (active) setJobs(list); }).catch(() => undefined);
    };
    const refreshEarnings = () => {
      realProvider.earnings.summary().then((summary) => { if (active) setEarnings(summary); }).catch(() => undefined);
      realProvider.earnings.transactions().then((list) => { if (active) setTransactions(list); }).catch(() => undefined);
      realProvider.earnings.payoutInfo().then((info) => { if (active) setPayout(info); }).catch(() => undefined);
    };
    refreshJobs();
    refreshEarnings();
    const jobsTimer = window.setInterval(refreshJobs, 3000);
    const earningsTimer = window.setInterval(refreshEarnings, 30000);
    return () => {
      active = false;
      window.clearInterval(jobsTimer);
      window.clearInterval(earningsTimer);
    };
  }, [preferences?.setupComplete]);

  if (!preferences) {
    return <div className="loading-shell"><RefreshCw size={18} /> Loading…</div>;
  }

  /** Salad only runs while Volcore is connected and the owner wants the backup. */
  const applySaladBackup = (connected: boolean) => {
    void setSaladBackup(connected && preferences.saladBackup).catch((error) => console.error("Salad backup:", error));
  };

  const toggleSaladBackup = (enabled: boolean) => {
    setPreferences((current) => (current ? { ...current, saladBackup: enabled } : current));
    void setSaladBackup(enabled && serverConnected).catch((error) => console.error("Salad backup:", error));
    logActivity({
      category: "settings",
      title: enabled ? "Salad backup turned on" : "Salad backup turned off",
      detail: enabled ? "Salad runs while no Volcore job needs the GPU." : "Salad is no longer started by Volcore.",
      tone: "neutral",
    });
  };

  const setSharingState = async (next: SharingState, message: string, resources: ResourceConfig = preferences.resources) => {
    const blockReason = next === "working" ? sharingBlockReason(hardwareCheck) : null;
    if (blockReason) {
      logActivity({ category: "system", title: "Sharing not started", detail: blockReason, tone: "warning" });
      return;
    }

    if (next === "working" && realHardware) {
      try {
        if (isTauri() && (await invoke<{ active: boolean }>("local_ai_status")).active) {
          throw new Error("Stop local AI before starting marketplace sharing.");
        }
        await initializeProvider(realHardware, toProviderResources(resources));
        setServerConnected(true);
        applySaladBackup(true);
        logActivity({ category: "sharing", title: "Connected to Volcore network", detail: "Your hardware is now visible in the marketplace.", tone: "positive" });
      } catch (error) {
        // Never share without a healthy sandbox and a verified connection.
        console.error("Could not start sharing:", error);
        logActivity({ category: "system", title: "Sharing not started", detail: error instanceof Error ? error.message : String(error), tone: "warning" });
        return;
      }
    } else if (next !== "working") {
      disconnectProvider();
      setServerConnected(false);
      applySaladBackup(false);
      logActivity({ category: "sharing", title: "Disconnected from Volcore network", detail: "Your hardware is no longer visible in the marketplace.", tone: "neutral" });
    }

    setPreferences((current) => (current ? { ...current, sharingState: next } : current));
    logActivity({
      category: "sharing",
      title: message,
      detail: next === "paused" ? "New jobs will not be accepted while sharing is paused." : "Your configured resources are now accepting workloads from the network.",
      tone: next === "paused" ? "warning" : "positive",
    });
  };

  /**
   * Settings saves go through the same gate as the Overview button. Only the
   * fields Settings edits are copied back: its draft can be stale (for example
   * the fingerprint may have been re-verified while Settings was open).
   */
  const saveSettings = async (next: PersistedPreferences) => {
    setPreferences((current) => (current ? { ...current, resources: next.resources } : current));
    if (next.sharingState !== preferences.sharingState) {
      const message = next.sharingState === "working" ? "Sharing started" : next.sharingState === "paused" ? "Sharing paused" : "Sharing stopped";
      await setSharingState(next.sharingState, message, next.resources);
    }
  };

  const saveResources = (resources: ResourceConfig) => {
    setPreferences((current) => (current ? { ...current, resources } : current));
    if (serverConnected) pushResourcesToServer(toProviderResources(resources));
    logActivity({ category: "settings", title: "Resource limits saved", detail: "New limits apply to the next accepted workload.", tone: "positive" });
  };

  if (!preferences.setupComplete) {
    return <Onboarding preferences={preferences} onComplete={setPreferences} />;
  }

  const hardware = realHardware ?? (realMode ? unknownHardware : demoHardware);
  const runningCount = jobs.filter((job) => job.status === "running").length;

  return (
    <div className="app-shell">
      <Sidebar page={page} setPage={setPage} state={preferences.sharingState} accountName={preferences.accountName} serverConnected={serverConnected} runningCount={runningCount} />
      <main className="main-panel">
        <div className="page-content">
          {page === "local-ai" && <LocalAI sharing={serverConnected || preferences.sharingState === "working"} />}
          {page === "overview" && <Overview metrics={metrics} jobs={jobs} state={preferences.sharingState} onStateChange={setSharingState} onNavigate={setPage} onSelectJob={setSelectedJob} hardware={hardware} earnings={earnings} />}
          {page === "resources" && <Resources resources={preferences.resources} hardware={hardware} metrics={metrics} onSave={saveResources} />}
          {page === "jobs" && <Jobs jobs={jobs} onSelectJob={setSelectedJob} />}
          {page === "earnings" && <Earnings resources={preferences.resources} earnings={earnings} transactions={transactions} payout={payout} />}
          {page === "activity" && <ActivityPage events={activity} />}
          {page === "settings" && <Settings preferences={preferences} onSave={saveSettings} hardwareCheck={hardwareCheck} onReverifyHardware={handleReverifyHardware} verifyingHardware={verifyingHardware} hardware={hardware} serverConnected={serverConnected} salad={salad} onSaladToggle={toggleSaladBackup} />}
        </div>
      </main>
      {selectedJob && <JobModal job={selectedJob} onClose={() => setSelectedJob(null)} />}
    </div>
  );
}

/* ---------- Shell ---------- */

function Sidebar({ page, setPage, state, accountName, serverConnected, runningCount }: { page: Page; setPage: (page: Page) => void; state: SharingState; accountName: string; serverConnected: boolean; runningCount: number }) {
  const stateLabel = state === "working" ? "Sharing" : state === "paused" ? "Paused" : "Ready";
  return (
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark">V/</span><span>Volcore Host</span></div>
      <nav className="side-nav" aria-label="Main navigation">
        {navItems.map(({ id, label, icon: Icon }) => (
          <button key={id} className={`nav-item ${page === id ? "active" : ""}`} onClick={() => setPage(id)} aria-current={page === id ? "page" : undefined}>
            <Icon size={17} />
            <span>{label}</span>
            {id === "jobs" && runningCount > 0 && <span className="nav-count">{runningCount}</span>}
          </button>
        ))}
      </nav>
      <div className="sidebar-foot">
        <div className={`host-status ${state}`}>
          <span className="status-dot" />
          <span>{stateLabel}</span>
          <small>{serverConnected ? "Online" : "Demo"}</small>
        </div>
        <div className="sidebar-meta"><span>{accountName}</span><span>v{appConfig.version}</span></div>
      </div>
    </aside>
  );
}

function PageHeader({ title, text, action }: { title: string; text?: string; action?: React.ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {text && <p>{text}</p>}
      </div>
      {action}
    </header>
  );
}

function SaveAction({ dirty, onSave, label }: { dirty: boolean; onSave: () => void; label: string }) {
  return dirty
    ? <button className="primary-button" onClick={onSave}><Check size={15} /> {label}</button>
    : <span className="saved-label"><Check size={14} /> Saved</span>;
}

/* ---------- Onboarding ---------- */

function Onboarding({ preferences, onComplete }: { preferences: PersistedPreferences; onComplete: (next: PersistedPreferences) => void }) {
  const [step, setStep] = useState(0);
  const [scanProgress, setScanProgress] = useState(0);
  const [resources, setResources] = useState(preferences.resources);
  const [capturingFingerprint, setCapturingFingerprint] = useState(false);
  const [enrollError, setEnrollError] = useState<string | null>(null);
  const [detectedHardware, setDetectedHardware] = useState<HardwareSnapshot | null>(null);
  const [detectingHardware, setDetectingHardware] = useState(false);
  const steps = ["Welcome", "Hardware", "Limits", "Account", "Ready"];

  useEffect(() => {
    if (step === 1 && !detectedHardware && !detectingHardware) {
      setDetectingHardware(true);
      detectHardware()
        .then((hw) => { setDetectedHardware(hw); setDetectingHardware(false); })
        .catch(() => setDetectingHardware(false));
    }
  }, [step, detectedHardware, detectingHardware]);

  useEffect(() => {
    if (step !== 1) return undefined;
    setScanProgress(0);
    const timer = window.setInterval(() => setScanProgress((value) => Math.min(100, value + 20)), 180);
    return () => window.clearInterval(timer);
  }, [step]);

  const next = () => setStep((value) => Math.min(4, value + 1));

  const handleComplete = async () => {
    setCapturingFingerprint(true);
    setEnrollError(null);
    try {
      const { fingerprint } = await getHardwareFingerprint();
      onComplete({ ...preferences, setupComplete: true, resources, sharingState: "ready", hardwareFingerprint: fingerprint });
    } catch (error) {
      console.error("Failed to capture hardware fingerprint:", error);
      setEnrollError("Could not read this machine's hardware, so the profile was not saved. Check that the GPU driver is installed, then try again.");
    } finally {
      setCapturingFingerprint(false);
    }
  };

  const hardware = detectedHardware ?? (realMode ? unknownHardware : demoHardware);
  const scanValue = (threshold: number, text: string) => (scanProgress >= threshold ? text : detectingHardware ? "Detecting…" : "Scanning…");

  return (
    <div className="onboarding-shell">
      <div className="onboarding-card">
        <div className="onboarding-brand"><span className="brand-mark">V/</span><span>Volcore Host</span></div>
        <ol className="stepper">
          {steps.map((label, index) => (
            <li key={label} className={`step ${index <= step ? "active" : ""}`}>
              <span>{index < step ? <Check size={13} /> : index + 1}</span>
              <small>{label}</small>
            </li>
          ))}
        </ol>

        {step === 0 && (
          <div className="wizard-content">
            <div className="wizard-icon"><Laptop size={26} /></div>
            <h1>Put your spare hardware to work.</h1>
            <p className="wizard-copy">Share unused CPU, GPU, memory, and storage with the Volcore marketplace. This first run uses a simulated provider so you can explore safely.</p>
            <button className="primary-button full" onClick={next}>Begin setup</button>
          </div>
        )}

        {step === 1 && (
          <div className="wizard-content">
            <div className="wizard-icon scanning"><RefreshCw size={26} /></div>
            <h1>Scanning this device.</h1>
            <p className="wizard-copy">Anything we can't detect is shown as unavailable, never guessed.</p>
            <div className="scan-progress"><span style={{ width: `${scanProgress}%` }} /></div>
            <div className="scan-list">
              <ScanRow label="CPU and memory" value={scanValue(40, `${hardware.cpuName}, ${hardware.ramTotalGb} GB RAM`)} done={scanProgress >= 40 && !!detectedHardware} />
              <ScanRow label="Graphics" value={scanValue(60, `${hardware.gpuName}, ${hardware.gpuMemoryGb ?? "N/A"} GB VRAM`)} done={scanProgress >= 60 && !!detectedHardware} />
              <ScanRow label="Storage and OS" value={scanValue(100, `${hardware.storageTotalGb} GB, ${hardware.os}`)} done={scanProgress >= 100 && !!detectedHardware} />
            </div>
            <button className="primary-button full" onClick={next} disabled={scanProgress < 100 || !detectedHardware}>Continue</button>
          </div>
        )}

        {step === 2 && (
          <div className="wizard-content">
            <div className="wizard-icon"><SlidersHorizontal size={26} /></div>
            <h1>Choose a safe starting point.</h1>
            <p className="wizard-copy">You can change these any time from Resources.</p>
            <div className="setup-controls">
              <RangeField label="CPU limit" value={resources.cpuLimit} min={10} max={90} suffix="%" onChange={(value) => setResources({ ...resources, cpuLimit: value })} />
              <RangeField label="RAM for Volcore" value={resources.ramLimitGb} min={2} max={hardware.ramTotalGb - 2} suffix=" GB" onChange={(value) => setResources({ ...resources, ramLimitGb: value })} />
              <Toggle label="Share GPU" description={hardware.gpuName} value={resources.gpuEnabled} onChange={(value) => setResources({ ...resources, gpuEnabled: value })} />
            </div>
            <button className="primary-button full" onClick={next}>Save and continue</button>
          </div>
        )}

        {step === 3 && (
          <div className="wizard-content">
            <div className="wizard-icon"><ShieldCheck size={26} /></div>
            <h1>Connect when you're ready.</h1>
            <p className="wizard-copy">{realMode ? "This machine joins Volcore the first time you start sharing. Nothing is shared before then." : "Account sign-in isn't available yet. Continue as a demo host to try the dashboard."}</p>
            <div className="account-option selected">
              <div className="option-icon"><Sparkles size={17} /></div>
              <div>{realMode ? <><strong>This machine</strong><span>Joins Volcore when you start sharing.</span></> : <><strong>Demo host</strong><span>No account or backend needed.</span></>}</div>
              <Check size={18} />
            </div>
            <div className="account-option">
              <div className="option-icon"><Wifi size={17} /></div>
              <div><strong>Website account</strong><span>{realMode ? "Optional. Link this machine from Settings to see it on the website." : "Not used in demo mode."}</span></div>
            </div>
            <button className="primary-button full" onClick={next}>{realMode ? "Continue" : "Continue as demo host"}</button>
          </div>
        )}

        {step === 4 && (
          <div className="wizard-content">
            <div className="wizard-icon ready"><Check size={26} /></div>
            <h1>Your host is ready.</h1>
            <p className="wizard-copy">Start sharing whenever you like from the Overview page.</p>
            <div className="ready-summary">
              <SummaryRow label="CPU limit" value={`${resources.cpuLimit}%`} />
              <SummaryRow label="RAM for Volcore" value={`${resources.ramLimitGb} GB`} />
              <SummaryRow label="GPU sharing" value={resources.gpuEnabled ? "On" : "Off"} />
            </div>
            {enrollError && <p className="warning-note"><AlertTriangle size={15} /> {enrollError}</p>}
            <button className="primary-button full" onClick={handleComplete} disabled={capturingFingerprint}>
              {capturingFingerprint ? <><RefreshCw size={16} className="spin" /> Saving hardware profile…</> : "Open dashboard"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function ScanRow({ label, value, done }: { label: string; value: string; done: boolean }) {
  return (
    <div className="scan-row">
      <span className={done ? "scan-check done" : "scan-check"}>{done ? <Check size={12} /> : <RefreshCw size={12} />}</span>
      <span><strong>{label}</strong><small>{value}</small></span>
    </div>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return <div className="summary-row"><span>{label}</span><strong>{value}</strong></div>;
}

/* ---------- Overview ---------- */

function Overview({ metrics, jobs, state, onStateChange, onNavigate, onSelectJob, hardware, earnings }: { metrics: MetricsSnapshot; jobs: Job[]; state: SharingState; onStateChange: (state: SharingState, message: string) => void; onNavigate: (page: Page) => void; onSelectJob: (job: Job) => void; hardware: Hardware; earnings: EarningsSnapshot }) {
  const runningJobs = jobs.filter((job) => job.status === "running");
  const headline = state === "paused" ? "Sharing is paused" : state === "working" ? "Sharing is on" : "Ready to share";
  const blurb = state === "paused"
    ? "New jobs are blocked until you resume."
    : state === "working"
      ? "Your spare capacity is accepting jobs from the network."
      : "Start sharing when you want to contribute spare capacity.";

  return (
    <div className="overview-page">
      <PageHeader title="Overview" />

      <div className="hero-row">
        <section className={`status-panel ${state}`}>
          <div className="status-main">
            <div>
              <h2>{headline}</h2>
              <p>{blurb}</p>
            </div>
            <StateButton state={state} onStateChange={onStateChange} />
          </div>
          <p className="status-hardware">{hardware.cpuName} <span>/</span> {hardware.gpuName}</p>
        </section>

        <section className="earnings-highlight">
          <span className="card-label">Estimated today</span>
          <strong className="card-value">{formatCurrency(earnings.today)}</strong>
          <MiniChart values={earnings.chart} />
          <div className="earnings-foot">
            <span>This week <strong>{formatCurrency(earnings.week)}</strong></span>
            <button className="text-button" onClick={() => onNavigate("earnings")}>Details</button>
          </div>
        </section>
      </div>

      <div className="section-heading">
        <h2>Utilization</h2>
        <span className="muted-note">Demo data</span>
      </div>
      <div className="metric-grid">
        <MetricCard label="CPU" icon={<Cpu size={16} />} total={metrics.cpuTotal} share={metrics.cpuVolcore} />
        <MetricCard label="Memory" icon={<MemoryStick size={16} />} total={metrics.ramTotal} share={metrics.ramVolcore} />
        <MetricCard label="GPU" icon={<MonitorCog size={16} />} total={metrics.gpuTotal} share={metrics.gpuVolcore} />
        <MetricCard label="GPU memory" icon={<Gauge size={16} />} total={metrics.gpuMemory} share={null} />
      </div>

      <section className="panel jobs-panel">
        <div className="section-heading compact">
          <h2>Active jobs</h2>
          <button className="text-button" onClick={() => onNavigate("jobs")}>All jobs</button>
        </div>
        {runningJobs.length === 0
          ? <EmptyState icon={<Check size={19} />} title="No active jobs" text="Start sharing to accept the next workload." />
          : <div className="job-list">{runningJobs.map((job) => <JobRow key={job.id} job={job} onClick={() => onSelectJob(job)} />)}</div>}
      </section>
    </div>
  );
}

function StateButton({ state, onStateChange }: { state: SharingState; onStateChange: (state: SharingState, message: string) => void }) {
  if (state === "working") return <button className="secondary-button" onClick={() => onStateChange("paused", "Sharing paused")}><Pause size={15} /> Pause</button>;
  if (state === "paused") return <button className="primary-button" onClick={() => onStateChange("working", "Sharing resumed")}><Play size={15} /> Resume sharing</button>;
  return <button className="primary-button" onClick={() => onStateChange("working", "Sharing started")}><Play size={15} /> Start sharing</button>;
}

function MiniChart({ values }: { values: number[] }) {
  return <div className="mini-chart" aria-label="Estimated earnings trend">{values.map((value, index) => <span key={`${value}-${index}`} style={{ height: `${value}%` }} />)}</div>;
}

function MetricCard({ label, icon, total, share }: { label: string; icon: React.ReactNode; total: number | null; share: number | null }) {
  return (
    <div className="metric-card">
      <div className="metric-header"><span className="metric-icon">{icon}</span>{label}</div>
      {total === null ? <div className="unavailable-value">Unavailable</div> : (
        <>
          <div className="metric-value">{total}%</div>
          <div className="metric-bar"><span style={{ width: `${total}%` }} /></div>
          {share !== null && <div className="metric-detail">Volcore <strong>{share}%</strong></div>}
        </>
      )}
    </div>
  );
}

function JobRow({ job, onClick }: { job: Job; onClick: () => void }) {
  return (
    <button className="job-row" onClick={onClick}>
      <span className="job-primary"><strong>{job.name}</strong><small>{job.type}</small></span>
      <span className="job-progress"><span><i style={{ width: `${job.progress ?? 0}%` }} /></span><small>{job.progress ?? "—"}%</small></span>
      <span className="job-earning">{formatCurrency(job.earnings)}</span>
      <ArrowRight size={15} />
    </button>
  );
}

/* ---------- Resources ---------- */

function Resources({ resources, hardware, metrics, onSave }: { resources: ResourceConfig; hardware: Hardware; metrics: MetricsSnapshot; onSave: (resources: ResourceConfig) => void }) {
  const [draft, setDraft] = useState(resources);
  const dirty = JSON.stringify(draft) !== JSON.stringify(resources);
  return (
    <div className="resources-page">
      <PageHeader
        title="Resources"
        text="Limit how much of this device Volcore may use. Changes apply to the next job."
        action={<SaveAction dirty={dirty} onSave={() => onSave(draft)} label="Apply changes" />}
      />
      <div className="card-grid">
        <section className="panel settings-panel">
          <PanelTitle icon={<Cpu size={16} />} title="CPU" detail={`${hardware.cpuName}, ${hardware.cpuCores} cores`} />
          <RangeField label="Maximum CPU share" value={draft.cpuLimit} min={10} max={90} suffix="%" onChange={(value) => setDraft({ ...draft, cpuLimit: value })} />
          <p className="info-line">Now using <strong>{metrics.cpuTotal}%</strong> total, <strong>{metrics.cpuVolcore}%</strong> for Volcore</p>
        </section>
        <section className="panel settings-panel">
          <PanelTitle icon={<MemoryStick size={16} />} title="Memory" detail={`${hardware.ramTotalGb} GB total`} />
          <RangeField label="Maximum RAM" value={draft.ramLimitGb} min={2} max={hardware.ramTotalGb - 2} suffix=" GB" onChange={(value) => setDraft({ ...draft, ramLimitGb: value })} />
          <p className="info-line">Now using <strong>{metrics.ramTotal}%</strong> total, <strong>{metrics.ramVolcore}%</strong> for Volcore</p>
        </section>
        <section className="panel settings-panel">
          <PanelTitle icon={<MonitorCog size={16} />} title="GPU" detail={`${hardware.gpuName}, ${hardware.gpuMemoryGb ?? "?"} GB`} />
          <Toggle label="Share GPU" description="Allow GPU workloads on this adapter." value={draft.gpuEnabled} onChange={(value) => setDraft({ ...draft, gpuEnabled: value })} />
          <p className="info-line">Temperature <strong>{metrics.gpuTemp === null ? "unavailable" : `${metrics.gpuTemp}°C`}</strong>, limit <strong>{draft.maxGpuTemp}°C</strong></p>
        </section>
        <section className="panel settings-panel">
          <PanelTitle icon={<HardDrive size={16} />} title="Storage" detail={`${hardware.storageTotalGb} GB total`} />
          <RangeField label="Capacity limit" value={draft.storageLimitGb} min={25} max={Math.floor(hardware.storageTotalGb * 0.8)} suffix=" GB" onChange={(value) => setDraft({ ...draft, storageLimitGb: value })} />
          <p className="info-line">Job data is kept in <strong>C:\Volcore\data</strong>, apart from your files.</p>
        </section>
      </div>
    </div>
  );
}

function PanelTitle({ icon, title, detail }: { icon: React.ReactNode; title: string; detail?: string }) {
  return (
    <div className="panel-title">
      <span className="panel-title-icon">{icon}</span>
      <h3>{title}</h3>
      {detail && <span className="panel-detail">{detail}</span>}
    </div>
  );
}

function RangeField({ label, value, min, max, suffix, onChange }: { label: string; value: number; min: number; max: number; suffix: string; onChange: (value: number) => void }) {
  return (
    <label className="range-field">
      <span className="field-label"><span>{label}</span><b>{value}{suffix}</b></span>
      <input type="range" min={min} max={max} value={value} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  );
}

function Toggle({ label, description, value, onChange }: { label: string; description?: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="toggle-row">
      <span><strong>{label}</strong>{description && <small>{description}</small>}</span>
      <input type="checkbox" checked={value} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

/* ---------- Jobs ---------- */

function Jobs({ jobs, onSelectJob }: { jobs: Job[]; onSelectJob: (job: Job) => void }) {
  const [filter, setFilter] = useState<"all" | JobStatus>("all");
  const filtered = filter === "all" ? jobs : jobs.filter((job) => job.status === filter);
  const tabs: Array<[typeof filter, string]> = [["all", "All"], ["running", "Running"], ["queued", "Queued"], ["completed", "Completed"], ["failed", "Failed"], ["cancelled", "Cancelled"]];

  return (
    <div className="jobs-page">
      <PageHeader title="Jobs" text="Jobs arrive from the Volcore network and run in an isolated sandbox on this machine." />
      <div className="panel table-panel">
        <div className="tabs" role="tablist">
          {tabs.map(([id, label]) => {
            const count = id === "all" ? jobs.length : jobs.filter((job) => job.status === id).length;
            return <button key={id} role="tab" aria-selected={filter === id} className={filter === id ? "active" : ""} onClick={() => setFilter(id)}>{label}{count > 0 && <span>{count}</span>}</button>;
          })}
        </div>
        <div className="table-head"><span>Workload</span><span>Status</span><span>Allocation</span><span>Progress</span><span>Earnings</span><span /></div>
        {filtered.length === 0
          ? <EmptyState icon={<Square size={19} />} title="Nothing here yet" text="Jobs will show up once the network sends them." />
          : filtered.map((job) => (
            <button className="table-row" key={job.id} onClick={() => onSelectJob(job)}>
              <span className="job-primary"><strong>{job.name}</strong><small>{job.type}</small></span>
              <span><StatusLabel status={job.status} /></span>
              <span className="table-muted">{job.allocation}</span>
              <span className="table-progress">{job.progress === null ? "—" : <><span><i style={{ width: `${job.progress}%` }} /></span><small>{job.progress}%</small></>}</span>
              <span className="table-earnings">{formatCurrency(job.earnings)}</span>
              <ArrowRight size={15} />
            </button>
          ))}
      </div>
    </div>
  );
}

function StatusLabel({ status }: { status: JobStatus }) {
  return <span className={`status-label ${status}`}><span className="status-dot" />{status[0].toUpperCase() + status.slice(1)}</span>;
}

/* ---------- Earnings ---------- */

function Earnings({ resources, earnings, transactions, payout }: { resources: ResourceConfig; earnings: EarningsSnapshot; transactions: EarningTransaction[]; payout: PayoutInfo | null }) {
  const net = estimateNet(earnings.today, 310, 8, resources.electricityRate);
  return (
    <div className="earnings-page">
      <PageHeader title="Earnings" text={realMode ? "Earnings are recorded per completed job. They count as paid only once a payout is sent." : "All figures are estimates from demo rates, not finalized income."} />
      <div className="earnings-cards">
        <EarningCard label="Today" value={earnings.today} />
        <EarningCard label="This week" value={earnings.week} />
        <EarningCard label="This month" value={earnings.month} />
        <EarningCard label="Lifetime" value={earnings.lifetime} />
      </div>
      <div className="earnings-columns">
        <section className="panel chart-panel">
          <div className="section-heading compact"><h2>Last 14 days</h2></div>
          <MiniChart values={earnings.chart} />
          <div className="chart-axis">{realMode ? <><span>14 days ago</span><span>7 days ago</span><span>Today</span></> : <><span>Oct 11</span><span>Oct 18</span><span>Today</span></>}</div>
        </section>
        <section className="panel net-panel">
          <div className="section-heading compact"><h2>Net after power</h2></div>
          <div className="net-value">{formatCurrency(net)}<small>today</small></div>
          <div className="net-breakdown">
            <SummaryRow label="Earnings" value={formatCurrency(earnings.today)} />
            <SummaryRow label="Electricity" value={`− ${formatCurrency(earnings.today - net)}`} />
            <SummaryRow label="Rate" value={`${formatCurrency(resources.electricityRate)} / kWh`} />
          </div>
          <p className="muted-note"><CircleHelp size={14} /> Assumes 310 W for 8 hours.</p>
        </section>
      </div>
      <section className="panel transactions-panel">
        <div className="section-heading compact"><h2>Recent transactions</h2></div>
        {realMode ? (
          transactions.length === 0
            ? <p className="settings-note">No earnings yet. Completed jobs appear here.</p>
            : transactions.map((t) => (
              <div className="transaction-row" key={t.id}>
                <span><strong>{t.description}</strong></span>
                <b>+ {formatCurrency(t.amount)}</b>
                {t.status === "finalized" ? <StatusLabel status="completed" /> : <span className="estimated-label">Pending</span>}
              </div>
            ))
        ) : (
          <>
            <div className="transaction-row">
              <span><strong>Protein folding sample</strong><small>Yesterday</small></span>
              <b>+ {formatCurrency(4.12)}</b>
              <StatusLabel status="completed" />
            </div>
            <div className="transaction-row">
              <span><strong>Llama 3.1 batch inference</strong><small>Today</small></span>
              <b>+ {formatCurrency(1.84)}</b>
              <span className="estimated-label">Pending</span>
            </div>
          </>
        )}
      </section>
      {realMode && payout && (
        <section className="panel transactions-panel">
          <div className="section-heading compact"><h2>Payout account</h2></div>
          <p className="settings-note">{payout.message}</p>
          {payout.actionUrl && <PayoutLink url={payout.actionUrl} />}
        </section>
      )}
    </div>
  );
}

function EarningCard({ label, value }: { label: string; value: number }) {
  return <div className="earning-card"><span>{label}</span><strong>{formatCurrency(value)}</strong></div>;
}

/** Copies a Stripe onboarding link. The desktop app has no browser opener, so the owner pastes it into a browser. */
function PayoutLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="panel-actions">
      <input className="text-input" readOnly value={url} onFocus={(event) => event.currentTarget.select()} />
      <button className="outline-button" onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true)).catch(() => undefined)}>
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}

/** Links this machine to a website account. The owner enters the code on the website; codes work once. */
function LinkPanel({ serverConnected }: { serverConnected: boolean }) {
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<{ code: string; expiresAt: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const getCode = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const reply = await requestLinkCode();
      if (reply.ok) setIssued({ code: reply.code, expiresAt: reply.expiresAt });
      else setMessage(reply.error);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not get a link code right now.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel settings-panel">
      <PanelTitle icon={<Link2 size={16} />} title="Website account" />
      <p className="settings-note">Get a code here, then enter it on the Volcore website under Provider, Machines. The code lasts 10 minutes and works once.</p>
      <div className="panel-actions">
        <button className="outline-button" onClick={() => void getCode()} disabled={busy || !serverConnected}>
          {busy ? "Getting code…" : issued ? "Get a new code" : "Get link code"}
        </button>
      </div>
      {issued && (
        <p className="settings-note" aria-live="polite">
          <span className="link-code">{issued.code}</span> expires at {new Date(issued.expiresAt).toLocaleTimeString()}
        </p>
      )}
      {!serverConnected && <p className="settings-note">Start sharing first. Codes come from the Volcore network.</p>}
      {message && <p className="settings-note">{message}</p>}
    </section>
  );
}

/** Partner invite codes make this machine a verified host. The code must be redeemed while connected. */
function InvitePanel({ serverConnected }: { serverConnected: boolean }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const redeem = async () => {
    setBusy(true);
    setResult(null);
    try {
      const reply = await redeemInvite(code);
      if (reply.ok) setCode("");
      setResult(reply.ok ? "Invite accepted. This machine is now a verified host." : reply.error ?? "That invite code was not accepted.");
    } catch (error) {
      setResult(error instanceof Error ? error.message : "Could not redeem the invite right now.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel settings-panel">
      <PanelTitle icon={<ShieldCheck size={16} />} title="Partner invite" />
      <p className="settings-note">Vetted partners receive an invite code from Volcore. Redeeming it makes this machine a verified host. Start sharing first.</p>
      <div className="panel-actions">
        <input className="text-input" value={code} onChange={(event) => setCode(event.target.value)} placeholder="Invite code" autoComplete="off" spellCheck={false} />
        <button className="outline-button" onClick={() => void redeem()} disabled={busy || code.trim() === "" || !serverConnected}>
          {busy ? "Redeeming…" : "Redeem"}
        </button>
      </div>
      {result && <p className="settings-note">{result}</p>}
    </section>
  );
}

/* ---------- Activity ---------- */

function ActivityPage({ events }: { events: ActivityEvent[] }) {
  const [filter, setFilter] = useState<"all" | ActivityCategory>("all");
  const visible = filter === "all" ? events : events.filter((event) => event.category === filter);
  return (
    <div className="activity-page">
      <PageHeader title="Activity" text="Connection, sharing, job, and settings history on this device." />
      <div className="filter-pills">
        {(["all", "sharing", "job", "settings", "earnings", "system"] as const).map((item) => (
          <button key={item} className={filter === item ? "active" : ""} onClick={() => setFilter(item)}>{item === "all" ? "All" : item[0].toUpperCase() + item.slice(1)}</button>
        ))}
      </div>
      {visible.length === 0
        ? <EmptyState icon={<Activity size={19} />} title="No events" text="Nothing in this category yet." />
        : (
          <div className="activity-list">
            {visible.map((event) => (
              <div className="activity-item" key={event.id}>
                <span className={`activity-dot ${event.tone}`} />
                <div>
                  <strong>{event.title}</strong>
                  <p>{event.detail}</p>
                </div>
                <small>{event.time}</small>
              </div>
            ))}
          </div>
        )}
    </div>
  );
}

/* ---------- Settings ---------- */

function Settings({ preferences, onSave, hardwareCheck, onReverifyHardware, verifyingHardware, hardware, serverConnected, salad, onSaladToggle }: { preferences: PersistedPreferences; onSave: (next: PersistedPreferences) => void; hardwareCheck: HardwareCheck | null; onReverifyHardware: () => void; verifyingHardware: boolean; hardware: Hardware; serverConnected: boolean; salad: SaladStatus | null; onSaladToggle: (enabled: boolean) => void }) {
  const [draft, setDraft] = useState(preferences);
  const dirty = draft.sharingState !== preferences.sharingState || JSON.stringify(draft.resources) !== JSON.stringify(preferences.resources);
  const hardwareLabel = !hardwareCheck ? "Checking…" : hardwareCheck.status === "verified" ? "Verified" : hardwareCheck.status === "changed" ? "Changed" : "Unavailable";
  const setResource = (patch: Partial<ResourceConfig>) => setDraft({ ...draft, resources: { ...draft.resources, ...patch } });

  return (
    <div className="settings-page">
      <PageHeader title="Settings" action={<SaveAction dirty={dirty} onSave={() => onSave(draft)} label="Save settings" />} />
      <div className="card-grid">
        <section className="panel settings-panel">
          <PanelTitle icon={<Power size={16} />} title="General" />
          <Toggle label="Start sharing when the app opens" value={draft.sharingState === "working"} onChange={(value) => setDraft({ ...draft, sharingState: value ? "working" : "ready" })} />
          <Toggle label="Pause during fullscreen apps" description="Best effort, e.g. while gaming." value={draft.resources.pauseOnFullscreen} onChange={(value) => setResource({ pauseOnFullscreen: value })} />
        </section>

        <section className="panel settings-panel">
          <PanelTitle icon={<Thermometer size={16} />} title="Temperature limits" />
          <RangeField label="Max GPU temperature" value={draft.resources.maxGpuTemp} min={65} max={90} suffix="°C" onChange={(value) => setResource({ maxGpuTemp: value })} />
          <RangeField label="Max CPU temperature" value={draft.resources.maxCpuTemp} min={70} max={100} suffix="°C" onChange={(value) => setResource({ maxCpuTemp: value })} />
          <p className="settings-note">New jobs stop at the limit and resume 5°C below it.</p>
        </section>

        <SandboxPanel />

        <SaladPanel status={salad} enabled={preferences.saladBackup} onToggle={onSaladToggle} />

        <section className="panel settings-panel">
          <PanelTitle icon={<ShieldCheck size={16} />} title="Hardware" detail={hardwareLabel} />
          <div className="diagnostic-row"><span>CPU</span><strong>{hardware.cpuName}, {hardware.cpuCores} cores</strong></div>
          <div className="diagnostic-row"><span>RAM</span><strong>{hardware.ramTotalGb} GB</strong></div>
          <div className="diagnostic-row"><span>GPU</span><strong>{hardware.gpuName}, {hardware.gpuMemoryGb ?? "N/A"} GB</strong></div>
          {hardwareCheck && hardwareCheck.status !== "verified" && <p className="warning-note"><AlertTriangle size={15} /> {sharingBlockReason(hardwareCheck)}</p>}
          <div className="panel-actions">
            <button className="outline-button" onClick={onReverifyHardware} disabled={verifyingHardware}>
              <RefreshCw size={14} className={verifyingHardware ? "spin" : ""} /> {verifyingHardware ? "Verifying…" : "Re-verify hardware"}
            </button>
          </div>
        </section>

        <section className="panel settings-panel">
          <PanelTitle icon={<Wifi size={16} />} title="Connection" detail={serverConnected ? "Online" : "Offline"} />
          <p className="settings-note">{serverConnected ? "Connected to the Volcore network." : realMode ? "Not connected. Start sharing to connect this machine to Volcore." : unavailableBackendMessage}</p>
        </section>
        {realMode && <LinkPanel serverConnected={serverConnected} />}
        {realMode && <InvitePanel serverConnected={serverConnected} />}
      </div>
    </div>
  );
}

/** Salad backup: the owner's Salad app earns while no Volcore job needs the GPU. Signing in to Salad is the only manual step. */
function SaladPanel({ status, enabled, onToggle }: { status: SaladStatus | null; enabled: boolean; onToggle: (enabled: boolean) => void }) {
  return (
    <section className="panel settings-panel">
      <PanelTitle icon={<Zap size={16} />} title="Salad backup" detail={saladBadge(status)} />
      <Toggle label="Run Salad when no Volcore job is running" description="Volcore closes Salad before a job and starts it again afterwards." value={enabled} onChange={onToggle} />
      {status?.phase === "error"
        ? <p className="warning-note"><AlertTriangle size={15} /> {status.message}</p>
        : <p className="settings-note">{status?.message ?? "Checking Salad…"}</p>}
    </section>
  );
}

/** Status of the isolated VM that runs renter jobs, with install/repair. */
function SandboxPanel() {
  const [report, setReport] = useState<SandboxReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refresh = async () => {
    try { setReport(await sandboxStatus()); setError(null); }
    catch (e) { setError(String(e)); }
  };
  useEffect(() => { void refresh(); }, []);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try { await action(); setError(null); } catch (e) { setError(String(e)); } finally { setBusy(false); void refresh(); }
  };
  const problem = report ? sandboxProblem(report) : null;
  const canInstall = report && !report.installed && !report.error;
  const needsReset = report && report.installed && (report.tamperEvents > 0 || !report.healthy);

  return (
    <section className="panel settings-panel">
      <PanelTitle icon={<ShieldCheck size={16} />} title="Job sandbox" detail={!report ? "Checking…" : problem ? "Needs attention" : "Protected"} />
      <p className="settings-note">Jobs run in a separate Linux VM with no access to your files, other programs, or home network.</p>
      <div className="diagnostic-row"><span>WSL</span><strong>{report?.wslVersion ?? "Not detected"}</strong></div>
      <div className="diagnostic-row"><span>GPU passthrough</span><strong>{report?.gpu ? "Available" : "Off"}</strong></div>
      {(problem || error) && <p className="warning-note"><AlertTriangle size={15} /> {error ?? problem}</p>}
      <div className="panel-actions">
        {canInstall && <button className="primary-button" disabled={busy} onClick={() => run(installSandbox)}>{busy ? "Installing…" : "Install sandbox"}</button>}
        {needsReset && <button className="outline-button" disabled={busy} onClick={() => run(resetSandbox)}><RefreshCw size={14} /> {busy ? "Resetting…" : "Reset sandbox"}</button>}
        <button className="outline-button" disabled={busy} onClick={() => void refresh()}><RefreshCw size={14} /> Re-check</button>
      </div>
    </section>
  );
}

/* ---------- Shared ---------- */

function EmptyState({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return <div className="empty-state"><span className="empty-icon">{icon}</span><strong>{title}</strong><p>{text}</p></div>;
}

function JobModal({ job, onClose }: { job: Job; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="job-modal" role="dialog" aria-label={job.name} onClick={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>{job.name}</h2>
            <div className="modal-status"><StatusLabel status={job.status} /><span>{job.id}</span></div>
          </div>
          <button className="icon-button" onClick={onClose} title="Close"><X size={18} /></button>
        </div>
        <p className="modal-copy">{job.detail}</p>
        <div className="modal-grid">
          <SummaryRow label="Type" value={job.type} />
          <SummaryRow label="Resources" value={job.allocation} />
          <SummaryRow label="Started" value={job.startedAt} />
          <SummaryRow label="Runtime" value={job.runtime} />
          <SummaryRow label="Progress" value={job.progress === null ? "Not reported" : `${job.progress}%`} />
          <SummaryRow label="Earnings (est.)" value={formatCurrency(job.earnings)} />
        </div>
      </section>
    </div>
  );
}

export default App;
