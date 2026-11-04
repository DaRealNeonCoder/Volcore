import { useEffect, useState } from "react";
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
import "./services/realProvider";
import { installSandbox, resetSandbox, sandboxProblem, sandboxStatus, type SandboxReport } from "./services/sandbox";
import { initializeProvider, disconnectProvider, updateResources as pushResourcesToServer } from "./services/providerClient";
import type { ActivityCategory, ActivityEvent, HardwareFingerprint, HardwareSnapshot, Job, JobStatus, MetricsSnapshot, Page, PersistedPreferences, ResourceConfig, SharingState } from "./types";

type Hardware = typeof demoHardware;
type HardwareCheck = { matching: boolean; current: HardwareFingerprint | null; stored: string | null };

const initialPreferences: PersistedPreferences = {
  setupComplete: false,
  accountName: "Demo Host",
  sharingState: "ready",
  resources: defaultResources,
  hardwareFingerprint: null,
};

const navItems: Array<{ id: Page; label: string; icon: typeof LayoutDashboard }> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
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
  const [metrics, setMetrics] = useState<MetricsSnapshot>(() => demoMetrics());
  const [jobs, setJobs] = useState<Job[]>(demoJobs);
  const [activity, setActivity] = useState<ActivityEvent[]>(demoActivity);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [tick, setTick] = useState(0);
  const [hardwareCheck, setHardwareCheck] = useState<HardwareCheck | null>(null);
  const [verifyingHardware, setVerifyingHardware] = useState(false);
  const [realHardware, setRealHardware] = useState<HardwareSnapshot | null>(null);
  const [serverConnected, setServerConnected] = useState(false);

  const logActivity = (event: Omit<ActivityEvent, "id" | "time">) => {
    setActivity((current) => [{ ...event, id: `activity-${Date.now()}`, time: "Just now" }, ...current]);
  };

  useEffect(() => {
    detectHardware().then(setRealHardware).catch(console.error);
  }, []);

  useEffect(() => {
    void loadPreferences(initialPreferences).then(setPreferences);
  }, []);

  useEffect(() => {
    if (!preferences) return;
    void checkHardwareMatch();
  }, [preferences]);

  const checkHardwareMatch = async () => {
    if (!preferences) return;
    try {
      const current = await getHardwareFingerprint();
      const stored = preferences.hardwareFingerprint;
      setHardwareCheck({ matching: stored === current.fingerprint, current, stored });
      // First run: remember this machine's fingerprint.
      if (!stored) {
        setPreferences((prev) => (prev ? { ...prev, hardwareFingerprint: current.fingerprint } : prev));
      }
    } catch (error) {
      console.error("Hardware check failed:", error);
      setHardwareCheck({ matching: true, current: null, stored: preferences.hardwareFingerprint });
    }
  };

  const handleReverifyHardware = async () => {
    setVerifyingHardware(true);
    try {
      await reverifyHardware();
      await checkHardwareMatch();
      setRealHardware(await detectHardware());
      logActivity({ category: "system", title: "Hardware re-verified", detail: "Hardware fingerprint has been updated.", tone: "positive" });
    } catch (error) {
      console.error("Re-verification failed:", error);
      logActivity({ category: "system", title: "Hardware re-verification failed", detail: "Could not re-verify hardware configuration.", tone: "warning" });
    } finally {
      setVerifyingHardware(false);
    }
  };

  useEffect(() => {
    if (preferences) void savePreferences(preferences);
  }, [preferences]);

  useEffect(() => {
    if (!preferences?.setupComplete) return undefined;
    const timer = window.setInterval(() => {
      setTick((value) => value + 1);
      setMetrics(demoMetrics(tick + 1));
    }, 2600);
    return () => window.clearInterval(timer);
  }, [preferences?.setupComplete, tick]);

  useEffect(() => {
    if (preferences?.sharingState !== "working") return undefined;
    const timer = window.setInterval(() => {
      setJobs((current) => current.map((job) => {
        if (job.status !== "running" || job.progress === null) return job;
        const next = Math.min(100, job.progress + 2);
        return next === 100 ? { ...job, progress: next, status: "completed", runtime: "01:31:42" } : { ...job, progress: next };
      }));
    }, 3000);
    return () => window.clearInterval(timer);
  }, [preferences?.sharingState]);

  if (!preferences) {
    return <div className="loading-shell"><RefreshCw size={18} /> Loading…</div>;
  }

  const setSharingState = async (next: SharingState, message: string) => {
    if (next === "working" && hardwareCheck && !hardwareCheck.matching) {
      logActivity({ category: "system", title: "Hardware mismatch detected", detail: "Hardware has changed since last verification. Re-verify hardware in Settings before sharing.", tone: "warning" });
      return;
    }

    if (next === "working" && realHardware) {
      try {
        await initializeProvider(realHardware, toProviderResources(preferences.resources));
        setServerConnected(true);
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

  const saveResources = (resources: ResourceConfig) => {
    setPreferences((current) => (current ? { ...current, resources } : current));
    if (serverConnected) pushResourcesToServer(toProviderResources(resources));
    logActivity({ category: "settings", title: "Resource limits saved", detail: "New limits apply to the next accepted workload.", tone: "positive" });
  };

  if (!preferences.setupComplete) {
    return <Onboarding preferences={preferences} onComplete={setPreferences} />;
  }

  const hardware = realHardware ?? demoHardware;
  const runningCount = jobs.filter((job) => job.status === "running").length;

  return (
    <div className="app-shell">
      <Sidebar page={page} setPage={setPage} state={preferences.sharingState} accountName={preferences.accountName} serverConnected={serverConnected} runningCount={runningCount} />
      <main className="main-panel">
        <div className="page-content">
          {page === "overview" && <Overview metrics={metrics} jobs={jobs} state={preferences.sharingState} onStateChange={setSharingState} onNavigate={setPage} onSelectJob={setSelectedJob} hardware={hardware} />}
          {page === "resources" && <Resources resources={preferences.resources} hardware={hardware} metrics={metrics} onSave={saveResources} />}
          {page === "jobs" && <Jobs jobs={jobs} onSelectJob={setSelectedJob} />}
          {page === "earnings" && <Earnings resources={preferences.resources} />}
          {page === "activity" && <ActivityPage events={activity} />}
          {page === "settings" && <Settings preferences={preferences} onSave={setPreferences} hardwareCheck={hardwareCheck} onReverifyHardware={handleReverifyHardware} verifyingHardware={verifyingHardware} hardware={hardware} serverConnected={serverConnected} />}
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
    let fingerprint: string | null = null;
    try {
      fingerprint = (await getHardwareFingerprint()).fingerprint;
    } catch (error) {
      console.error("Failed to capture hardware fingerprint:", error);
    } finally {
      setCapturingFingerprint(false);
    }
    onComplete({ ...preferences, setupComplete: true, resources, sharingState: "ready", hardwareFingerprint: fingerprint });
  };

  const hardware = detectedHardware ?? demoHardware;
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
            <p className="wizard-copy">Account sign-in isn't available yet. Continue as a demo host to try the dashboard.</p>
            <div className="account-option selected">
              <div className="option-icon"><Sparkles size={17} /></div>
              <div><strong>Demo host</strong><span>No account or backend needed.</span></div>
              <Check size={18} />
            </div>
            <div className="account-option disabled">
              <div className="option-icon"><Wifi size={17} /></div>
              <div><strong>Volcore account</strong><span>Coming soon.</span></div>
            </div>
            <button className="primary-button full" onClick={next}>Continue as demo host</button>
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

function Overview({ metrics, jobs, state, onStateChange, onNavigate, onSelectJob, hardware }: { metrics: MetricsSnapshot; jobs: Job[]; state: SharingState; onStateChange: (state: SharingState, message: string) => void; onNavigate: (page: Page) => void; onSelectJob: (job: Job) => void; hardware: Hardware }) {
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
          <strong className="card-value">{formatCurrency(demoEarnings.today)}</strong>
          <MiniChart values={demoEarnings.chart} />
          <div className="earnings-foot">
            <span>This week <strong>{formatCurrency(demoEarnings.week)}</strong></span>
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

function Earnings({ resources }: { resources: ResourceConfig }) {
  const net = estimateNet(demoEarnings.today, 310, 8, resources.electricityRate);
  return (
    <div className="earnings-page">
      <PageHeader title="Earnings" text="All figures are estimates from demo rates, not finalized income." />
      <div className="earnings-cards">
        <EarningCard label="Today" value={demoEarnings.today} />
        <EarningCard label="This week" value={demoEarnings.week} />
        <EarningCard label="This month" value={demoEarnings.month} />
        <EarningCard label="Lifetime" value={demoEarnings.lifetime} />
      </div>
      <div className="earnings-columns">
        <section className="panel chart-panel">
          <div className="section-heading compact"><h2>Last 14 days</h2></div>
          <MiniChart values={demoEarnings.chart} />
          <div className="chart-axis"><span>Oct 11</span><span>Oct 18</span><span>Today</span></div>
        </section>
        <section className="panel net-panel">
          <div className="section-heading compact"><h2>Net after power</h2></div>
          <div className="net-value">{formatCurrency(net)}<small>today</small></div>
          <div className="net-breakdown">
            <SummaryRow label="Earnings" value={formatCurrency(demoEarnings.today)} />
            <SummaryRow label="Electricity" value={`− ${formatCurrency(demoEarnings.today - net)}`} />
            <SummaryRow label="Rate" value={`${formatCurrency(resources.electricityRate)} / kWh`} />
          </div>
          <p className="muted-note"><CircleHelp size={14} /> Assumes 310 W for 8 hours.</p>
        </section>
      </div>
      <section className="panel transactions-panel">
        <div className="section-heading compact"><h2>Recent transactions</h2></div>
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
      </section>
    </div>
  );
}

function EarningCard({ label, value }: { label: string; value: number }) {
  return <div className="earning-card"><span>{label}</span><strong>{formatCurrency(value)}</strong></div>;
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

function Settings({ preferences, onSave, hardwareCheck, onReverifyHardware, verifyingHardware, hardware, serverConnected }: { preferences: PersistedPreferences; onSave: (next: PersistedPreferences) => void; hardwareCheck: HardwareCheck | null; onReverifyHardware: () => void; verifyingHardware: boolean; hardware: Hardware; serverConnected: boolean }) {
  const [draft, setDraft] = useState(preferences);
  const dirty = JSON.stringify(draft) !== JSON.stringify(preferences);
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

        <section className="panel settings-panel">
          <PanelTitle icon={<ShieldCheck size={16} />} title="Hardware" detail={hardwareCheck ? (hardwareCheck.matching ? "Verified" : "Changed") : "Checking…"} />
          <div className="diagnostic-row"><span>CPU</span><strong>{hardware.cpuName}, {hardware.cpuCores} cores</strong></div>
          <div className="diagnostic-row"><span>RAM</span><strong>{hardware.ramTotalGb} GB</strong></div>
          <div className="diagnostic-row"><span>GPU</span><strong>{hardware.gpuName}, {hardware.gpuMemoryGb ?? "N/A"} GB</strong></div>
          {hardwareCheck && !hardwareCheck.matching && <p className="warning-note"><AlertTriangle size={15} /> Hardware changed since the last check. Re-verify to keep sharing.</p>}
          <div className="panel-actions">
            <button className="outline-button" onClick={onReverifyHardware} disabled={verifyingHardware}>
              <RefreshCw size={14} className={verifyingHardware ? "spin" : ""} /> {verifyingHardware ? "Verifying…" : "Re-verify hardware"}
            </button>
          </div>
        </section>

        <section className="panel settings-panel">
          <PanelTitle icon={<Wifi size={16} />} title="Connection" detail={serverConnected ? "Online" : "Offline"} />
          <p className="settings-note">{serverConnected ? "Connected to the Volcore network." : unavailableBackendMessage}</p>
        </section>
      </div>
    </div>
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
