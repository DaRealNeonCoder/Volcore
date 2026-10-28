import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bell,
  Check,
  ChevronDown,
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
  canResumeFromTemperature,
  defaultResources,
  demoActivity,
  demoEarnings,
  demoHardware,
  demoJobs,
  demoMetrics,
  estimateNet,
  formatCurrency,
} from "./services/demo";
import { appConfig, unavailableBackendMessage, type AppMode } from "./services/config";
import { loadPreferences, savePreferences } from "./services/preferences";
import { detectHardware, reverifyHardware, getHardwareFingerprint } from "./services/hardware";
import { listJobs, startJob, stopJob, createJob } from "./services/jobs";
import { realProvider } from "./services/realProvider";
import type { ActivityCategory, ActivityEvent, HardwareFingerprint, Job, JobStatus, MetricsSnapshot, Page, PersistedPreferences, ResourceConfig, SharingState } from "./types";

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

function App() {
  const [preferences, setPreferences] = useState<PersistedPreferences | null>(null);
  const [page, setPage] = useState<Page>("overview");
  const [metrics, setMetrics] = useState<MetricsSnapshot>(() => demoMetrics());
  const [jobs, setJobs] = useState<Job[]>(demoJobs);
  const [activity, setActivity] = useState<ActivityEvent[]>(demoActivity);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [tick, setTick] = useState(0);
  const [hardwareCheck, setHardwareCheck] = useState<{ matching: boolean; current: HardwareFingerprint | null; stored: string | null } | null>(null);
  const [verifyingHardware, setVerifyingHardware] = useState(false);

  useEffect(() => {
    void loadPreferences(initialPreferences).then(setPreferences);
  }, []);

  // Check hardware when preferences load
  useEffect(() => {
    if (!preferences) return;
    void checkHardwareMatch();
  }, [preferences]);

  const checkHardwareMatch = async () => {
    if (!preferences) return;
    try {
      const current = await getHardwareFingerprint();
      const stored = preferences.hardwareFingerprint;
      const matching = stored === current.fingerprint;
      setHardwareCheck({ matching, current, stored });

      // Update stored fingerprint if this is the first time
      if (!stored) {
        setPreferences(prev => prev ? { ...prev, hardwareFingerprint: current.fingerprint } : prev);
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
      setActivity(prev => [{
        id: `activity-${Date.now()}`,
        category: "system",
        title: "Hardware re-verified",
        detail: "Hardware fingerprint has been updated.",
        time: "Just now",
        tone: "positive",
      }, ...prev]);
    } catch (error) {
      console.error("Re-verification failed:", error);
      setActivity(prev => [{
        id: `activity-${Date.now()}`,
        category: "system",
        title: "Hardware re-verification failed",
        detail: "Could not re-verify hardware configuration.",
        time: "Just now",
        tone: "warning",
      }, ...prev]);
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
    return <div className="loading-shell"><RefreshCw size={18} /> Loading host preferences…</div>;
  }

  const setSharingState = async (next: SharingState, message: string) => {
    // Check hardware before starting sharing
    if (next === "working" && hardwareCheck && !hardwareCheck.matching) {
      setActivity((current) => [{
        id: `activity-${Date.now()}`,
        category: "system",
        title: "Hardware mismatch detected",
        detail: "Hardware has changed since last verification. Please re-verify hardware before starting sharing.",
        time: "Just now",
        tone: "warning",
      }, ...current]);
      return;
    }

    setPreferences((current) => current ? { ...current, sharingState: next } : current);
    setActivity((current) => [{
      id: `activity-${Date.now()}`,
      category: "sharing",
      title: message,
      detail: next === "paused" ? "New jobs will not be accepted while sharing is paused." : "The simulated runtime is accepting workloads within your limits.",
      time: "Just now",
      tone: next === "paused" ? "warning" : "positive",
    }, ...current]);
  };

  const updateResources = (resources: ResourceConfig) => {
    setPreferences((current) => current ? { ...current, resources } : current);
    setActivity((current) => [{
      id: `activity-${Date.now()}`,
      category: "settings",
      title: "Resource limits saved",
      detail: "Your demo provider will use the new limits for the next accepted workload.",
      time: "Just now",
      tone: "positive",
    }, ...current]);
  };

  if (!preferences.setupComplete) {
    return <Onboarding preferences={preferences} onComplete={(next) => setPreferences(next)} />;
  }

  const pageTitle = navItems.find((item) => item.id === page)?.label ?? "Overview";

  return (
    <div className="app-shell">
      <Sidebar page={page} setPage={setPage} state={preferences.sharingState} accountName={preferences.accountName} />
      <main className="main-panel">
        <header className="topbar">
          <div>
            <p className="eyebrow">VOLCORE HOST / DEMO ENVIRONMENT</p>
            <h1>{pageTitle}</h1>
          </div>
          <div className="topbar-actions">
            <span className="demo-badge"><Sparkles size={13} /> DEMO MODE</span>
            <button className="icon-button" title="Notifications"><Bell size={17} /></button>
            <div className="account-chip"><span className="avatar">DH</span><span>{preferences.accountName}</span><ChevronDown size={14} /></div>
          </div>
        </header>

        <div className="page-content">
          {page === "overview" && <Overview metrics={metrics} jobs={jobs} state={preferences.sharingState} onStateChange={setSharingState} onNavigate={setPage} onSelectJob={setSelectedJob} />}
          {page === "resources" && <Resources resources={preferences.resources} hardware={demoHardware} metrics={metrics} onSave={updateResources} />}
          {page === "jobs" && <Jobs jobs={jobs} onSelectJob={setSelectedJob} />}
          {page === "earnings" && <Earnings resources={preferences.resources} />}
          {page === "activity" && <ActivityPage events={activity} />}
          {page === "settings" && <Settings preferences={preferences} onSave={(next) => setPreferences(next)} onNavigate={setPage} hardwareCheck={hardwareCheck} onReverifyHardware={handleReverifyHardware} verifyingHardware={verifyingHardware} />}
        </div>
      </main>
      {selectedJob && <JobModal job={selectedJob} onClose={() => setSelectedJob(null)} />}
    </div>
  );
}

function Sidebar({ page, setPage, state, accountName }: { page: Page; setPage: (page: Page) => void; state: SharingState; accountName: string }) {
  const stateLabel = state === "working" ? "Sharing active" : state === "paused" ? "Sharing paused" : "Ready for jobs";
  const stateTone = state === "paused" ? "amber" : "green";
  return (
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark">V/</span><span>Volcore <small>HOST</small></span></div>
      <div className={`connection-card ${stateTone}`}>
        <div className="connection-header"><span className="status-dot" /> <span>{stateLabel}</span><span className="connection-live">DEMO</span></div>
        <p>{state === "paused" ? "No new workloads will be accepted." : "Local provider is connected."}</p>
      </div>
      <nav className="side-nav" aria-label="Main navigation">
        <p className="nav-label">Workspace</p>
        {navItems.map(({ id, label, icon: Icon }) => <button key={id} className={`nav-item ${page === id ? "active" : ""}`} onClick={() => setPage(id)}><Icon size={17} /><span>{label}</span>{id === "jobs" && <span className="nav-count">2</span>}</button>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="account-card"><span className="avatar">DH</span><div><strong>{accountName}</strong><span>Demo account</span></div><ShieldCheck size={16} /></div>
        <div className="version-line"><span>Volcore Host v{appConfig.version}</span><span className="online-pill"><span className="status-dot" /> local</span></div>
      </div>
    </aside>
  );
}

function Onboarding({ preferences, onComplete }: { preferences: PersistedPreferences; onComplete: (next: PersistedPreferences) => void }) {
  const [step, setStep] = useState(0);
  const [scanProgress, setScanProgress] = useState(0);
  const [resources, setResources] = useState(preferences.resources);
  const [hardwareFingerprint, setHardwareFingerprint] = useState<string | null>(null);
  const [capturingFingerprint, setCapturingFingerprint] = useState(false);
  const steps = ["Welcome", "Hardware scan", "Resource limits", "Account", "Ready"];
  useEffect(() => {
    if (step !== 1) return undefined;
    setScanProgress(0);
    const timer = window.setInterval(() => setScanProgress((value) => Math.min(100, value + 20)), 180);
    return () => window.clearInterval(timer);
  }, [step]);
  const next = () => setStep((value) => Math.min(4, value + 1));

  const handleComplete = async () => {
    setCapturingFingerprint(true);
    try {
      const result = await getHardwareFingerprint();
      setHardwareFingerprint(result.fingerprint);
      onComplete({ ...preferences, setupComplete: true, resources, sharingState: "ready", hardwareFingerprint: result.fingerprint });
    } catch (error) {
      console.error("Failed to capture hardware fingerprint:", error);
      onComplete({ ...preferences, setupComplete: true, resources, sharingState: "ready", hardwareFingerprint: null });
    } finally {
      setCapturingFingerprint(false);
    }
  };

  return (
    <div className="onboarding-shell">
      <div className="onboarding-grid" />
      <div className="onboarding-card">
        <div className="onboarding-brand"><span className="brand-mark">V/</span><span>Volcore <small>HOST</small></span><span className="demo-badge"><Sparkles size={13} /> DEMO MODE</span></div>
        <div className="stepper">{steps.map((label, index) => <div key={label} className={`step ${index <= step ? "active" : ""}`}><span>{index < step ? <Check size={13} /> : index + 1}</span><small>{label}</small></div>)}</div>
        {step === 0 && <div className="wizard-content"><div className="wizard-icon"><Laptop size={27} /></div><p className="eyebrow">LOCAL RESOURCE CONTRIBUTION</p><h1>Put your spare hardware to work.</h1><p className="wizard-copy">Volcore Host lets you share unused CPU, GPU, memory, and storage with the Volcore marketplace. This first run uses a local simulated provider so you can explore the complete host experience.</p><div className="notice"><CircleHelp size={16} /><span>Demo data is clearly labeled and never presented as finalized income.</span></div><button className="primary-button full" onClick={next}>Begin setup <ArrowRight size={16} /></button></div>}
        {step === 1 && <div className="wizard-content"><div className="wizard-icon scanning"><RefreshCw size={27} /></div><p className="eyebrow">STEP 02 / HARDWARE DETECTION</p><h1>Scanning this device.</h1><p className="wizard-copy">The demo scan shows the shape of real hardware detection. Missing values are reported as unavailable instead of guessed.</p><div className="scan-progress"><span style={{ width: `${scanProgress}%` }} /></div><div className="scan-list"><ScanRow label="CPU and memory" value={scanProgress >= 40 ? `${demoHardware.cpuName} · ${demoHardware.ramTotalGb} GB RAM` : "Scanning…"} done={scanProgress >= 40} /><ScanRow label="Graphics adapter" value={scanProgress >= 60 ? `${demoHardware.gpuName} · ${demoHardware.gpuMemoryGb} GB VRAM` : "Scanning…"} done={scanProgress >= 60} /><ScanRow label="Storage and operating system" value={scanProgress >= 100 ? `${demoHardware.storageTotalGb} GB · ${demoHardware.os}` : "Scanning…"} done={scanProgress >= 100} /></div><button className="primary-button full" onClick={next} disabled={scanProgress < 100}>Continue <ArrowRight size={16} /></button></div>}
        {step === 2 && <div className="wizard-content"><div className="wizard-icon"><SlidersHorizontal size={27} /></div><p className="eyebrow">STEP 03 / RESOURCE LIMITS</p><h1>Choose a safe starting point.</h1><p className="wizard-copy">These limits control the demo provider only. You can edit them any time from Resources.</p><div className="setup-controls"><label>CPU limit <strong>{resources.cpuLimit}%</strong><input type="range" min="10" max="90" value={resources.cpuLimit} onChange={(event) => setResources({ ...resources, cpuLimit: Number(event.target.value) })} /></label><label>RAM for Volcore <strong>{resources.ramLimitGb} GB</strong><input type="range" min="2" max={demoHardware.ramTotalGb - 2} value={resources.ramLimitGb} onChange={(event) => setResources({ ...resources, ramLimitGb: Number(event.target.value) })} /></label><label className="toggle-row"><span><strong>Enable GPU sharing</strong><small>Detected GPU: {demoHardware.gpuName}</small></span><input type="checkbox" checked={resources.gpuEnabled} onChange={(event) => setResources({ ...resources, gpuEnabled: event.target.checked })} /></label></div><button className="primary-button full" onClick={next}>Save and continue <ArrowRight size={16} /></button></div>}
        {step === 3 && <div className="wizard-content"><div className="wizard-icon"><ShieldCheck size={27} /></div><p className="eyebrow">STEP 04 / ACCOUNT</p><h1>Connect when you are ready.</h1><p className="wizard-copy">The real account service will connect here in a later phase. For now, continue as a local demo host to try the dashboard.</p><div className="account-option selected"><div className="option-icon"><Sparkles size={17} /></div><div><strong>Continue in demo mode</strong><span>No account or backend connection required.</span></div><Check size={18} /></div><div className="account-option disabled"><div className="option-icon"><Wifi size={17} /></div><div><strong>Connect Volcore account</strong><span>Unavailable until the backend service is connected.</span></div><span className="unavailable-label">Unavailable</span></div><button className="primary-button full" onClick={next}>Continue in demo mode <ArrowRight size={16} /></button></div>}
        {step === 4 && <div className="wizard-content"><div className="wizard-icon ready"><Check size={27} /></div><p className="eyebrow">SETUP COMPLETE</p><h1>Your host is ready.</h1><p className="wizard-copy">You can start sharing at any time. The dashboard will keep demo estimates, system totals, and Volcore’s share separate.</p><div className="ready-summary"><SummaryRow label="Provider" value="Local simulated runtime" /><SummaryRow label="GPU sharing" value={resources.gpuEnabled ? "Enabled" : "Disabled"} /><SummaryRow label="CPU limit" value={`${resources.cpuLimit}%`} /><SummaryRow label="Persistence" value="Local preferences" /></div><button className="primary-button full" onClick={handleComplete} disabled={capturingFingerprint}>{capturingFingerprint ? <><RefreshCw size={16} className="spin" /> Capturing hardware... <ArrowRight size={16} /></> : <>Open host dashboard <ArrowRight size={16} /></>}</button></div>}
      </div>
    </div>
  );
}

function ScanRow({ label, value, done }: { label: string; value: string; done: boolean }) { return <div className="scan-row"><span className={done ? "scan-check done" : "scan-check"}>{done ? <Check size={12} /> : <RefreshCw size={12} />}</span><span><strong>{label}</strong><small>{value}</small></span></div>; }
function SummaryRow({ label, value }: { label: string; value: string }) { return <div className="summary-row"><span>{label}</span><strong>{value}</strong></div>; }

function Overview({ metrics, jobs, state, onStateChange, onNavigate, onSelectJob }: { metrics: MetricsSnapshot; jobs: Job[]; state: SharingState; onStateChange: (state: SharingState, message: string) => void; onNavigate: (page: Page) => void; onSelectJob: (job: Job) => void }) {
  const runningJobs = jobs.filter((job) => job.status === "running");
  return <div className="overview-page"><div className="hero-row"><section className={`status-panel ${state}`}><div className="panel-kicker"><span className="status-dot" /> HOST STATUS</div><div className="status-main"><div><h2>{state === "paused" ? "Sharing is paused" : state === "working" ? "Volcore is working" : "Ready for jobs"}</h2><p>{state === "paused" ? "New workloads are blocked until you resume sharing." : state === "working" ? "Your configured resources are contributing to demo workloads." : "Start sharing when you want to contribute spare capacity."}</p></div><StateButton state={state} onStateChange={onStateChange} /></div><div className="status-meta"><span><span className="status-dot" /> Connected locally</span><span><ShieldCheck size={14} /> Limits respected</span><span><Sparkles size={14} /> Demo provider</span></div></section><section className="earnings-highlight"><div className="card-header"><div><p className="eyebrow">ESTIMATED EARNINGS / TODAY</p><strong>{formatCurrency(demoEarnings.today)}</strong></div><BarChart3 size={20} /></div><MiniChart values={demoEarnings.chart} /><div className="earnings-foot"><span>Week <strong>{formatCurrency(demoEarnings.week)}</strong></span><span>Pending <strong>{formatCurrency(demoEarnings.pending)}</strong></span><button className="text-button" onClick={() => onNavigate("earnings")}>View earnings <ArrowRight size={14} /></button></div></section></div><div className="section-heading"><div><p className="eyebrow">LIVE TELEMETRY</p><h2>Utilization</h2></div><span className="muted-note"><Sparkles size={14} /> Demo data · updates every few seconds</span></div><div className="metric-grid"><MetricCard label="CPU" icon={<Cpu size={16} />} total={metrics.cpuTotal} share={metrics.cpuVolcore} suffix="%" /><MetricCard label="Memory" icon={<MemoryStick size={16} />} total={metrics.ramTotal} share={metrics.ramVolcore} suffix="%" /><MetricCard label="GPU" icon={<MonitorCog size={16} />} total={metrics.gpuTotal} share={metrics.gpuVolcore} suffix="%" unavailable={metrics.gpuTotal === null} /><MetricCard label="GPU memory" icon={<Gauge size={16} />} total={metrics.gpuMemory} share={null} suffix="%" unavailable={metrics.gpuMemory === null} /></div><div className="overview-lower"><section className="panel jobs-panel"><div className="section-heading compact"><div><p className="eyebrow">SIMULATED RUNTIME</p><h2>Active jobs</h2></div><button className="text-button" onClick={() => onNavigate("jobs")}>See all <ArrowRight size={14} /></button></div>{runningJobs.length === 0 ? <EmptyState icon={<Check size={19} />} title="No active jobs" text="Start sharing to accept the next demo workload." /> : <div className="job-list">{runningJobs.map((job) => <JobRow key={job.id} job={job} onClick={() => onSelectJob(job)} />)}</div>}</section><section className="panel quick-panel"><div className="section-heading compact"><div><p className="eyebrow">SHORTCUTS</p><h2>Quick controls</h2></div></div><button className="quick-action" onClick={() => onStateChange(state === "paused" ? "working" : "paused", state === "paused" ? "Sharing resumed" : "Sharing paused")}><span className="quick-icon blue">{state === "paused" ? <Play size={17} /> : <Pause size={17} />}</span><span><strong>{state === "paused" ? "Resume sharing" : "Pause sharing"}</strong><small>Stops new jobs without losing settings</small></span><ArrowRight size={15} /></button><button className="quick-action" onClick={() => onNavigate("resources")}><span className="quick-icon purple"><SlidersHorizontal size={17} /></span><span><strong>Adjust resources</strong><small>Change limits and temperature caps</small></span><ArrowRight size={15} /></button><button className="quick-action" onClick={() => onNavigate("settings")}><span className="quick-icon amber"><Settings2 size={17} /></span><span><strong>Open settings</strong><small>Behavior, schedule, and diagnostics</small></span><ArrowRight size={15} /></button></section></div></div>;
}

function StateButton({ state, onStateChange }: { state: SharingState; onStateChange: (state: SharingState, message: string) => void }) { if (state === "paused") return <button className="primary-button" onClick={() => onStateChange("working", "Sharing resumed")}><Play size={15} /> Resume sharing</button>; if (state === "working") return <button className="secondary-button" onClick={() => onStateChange("paused", "Sharing paused")}><Pause size={15} /> Pause</button>; return <button className="primary-button" onClick={() => onStateChange("working", "Sharing started")}><Play size={15} /> Start sharing</button>; }
function MiniChart({ values }: { values: number[] }) { return <div className="mini-chart" aria-label="Estimated earnings trend">{values.map((value, index) => <span key={`${value}-${index}`} style={{ height: `${value}%` }} />)}</div>; }
function MetricCard({ label, icon, total, share, suffix, unavailable }: { label: string; icon: React.ReactNode; total: number | null; share: number | null; suffix: string; unavailable?: boolean }) { return <div className="metric-card"><div className="metric-header"><span className="metric-icon">{icon}</span><strong>{label}</strong><CircleHelp size={14} className="help-icon" /></div>{unavailable ? <div className="unavailable-value">Unavailable</div> : <><div className="metric-value">{total}{suffix}</div><div className="metric-bar"><span style={{ width: `${total ?? 0}%` }} /></div>{share !== null && <div className="metric-detail"><span>Total system <strong>{total}%</strong></span><span>Volcore <strong>{share}%</strong></span></div>}</>}</div>; }
function JobRow({ job, onClick }: { job: Job; onClick: () => void }) { return <button className="job-row" onClick={onClick}><span className="job-status running"><span className="status-dot" /></span><span className="job-primary"><strong>{job.name}</strong><small>{job.id} · {job.type}</small></span><span className="job-progress"><span><i style={{ width: `${job.progress ?? 0}%` }} /></span><small>{job.progress ?? "—"}%</small></span><span className="job-earning">{formatCurrency(job.earnings)}<small>estimate</small></span><ArrowRight size={15} /></button>; }

function Resources({ resources, hardware, metrics, onSave }: { resources: ResourceConfig; hardware: typeof demoHardware; metrics: MetricsSnapshot; onSave: (resources: ResourceConfig) => void }) {
  const [draft, setDraft] = useState(resources);
  const dirty = JSON.stringify(draft) !== JSON.stringify(resources);
  return <div className="resources-page"><PageIntro eyebrow="CAPACITY & LIMITS" title="Resources" text="Control how much of this device Volcore may use. Total system usage and Volcore’s measured share stay separate." action={dirty ? <button className="primary-button" onClick={() => onSave(draft)}><Check size={15} /> Apply changes</button> : <span className="saved-label"><Check size={14} /> All changes saved</span>} /><div className="resource-summary"><SummaryStat icon={<Cpu size={17} />} label="CPU limit" value={`${draft.cpuLimit}%`} /><SummaryStat icon={<MemoryStick size={17} />} label="RAM limit" value={`${draft.ramLimitGb} GB`} /><SummaryStat icon={<MonitorCog size={17} />} label="GPU sharing" value={draft.gpuEnabled ? "Enabled" : "Disabled"} /><SummaryStat icon={<HardDrive size={17} />} label="Storage cap" value={`${draft.storageLimitGb} GB`} /></div><div className="resource-columns"><section className="panel settings-panel"><PanelTitle icon={<Cpu size={16} />} title="CPU" badge="Detected" /><div className="hardware-line"><span>{hardware.cpuName}</span><strong>{hardware.cpuCores} cores</strong></div><RangeField label="Maximum CPU share" description="Percentage reserved for Volcore. This is a limit, not a promise of earnings." value={draft.cpuLimit} min={10} max={90} suffix="%" onChange={(value) => setDraft({ ...draft, cpuLimit: value })} /><div className="info-line"><Gauge size={15} /><span>Current total usage <strong>{metrics.cpuTotal}%</strong> · Volcore share <strong>{metrics.cpuVolcore}%</strong></span></div></section><section className="panel settings-panel"><PanelTitle icon={<MemoryStick size={16} />} title="Memory" badge={`${hardware.ramTotalGb} GB total`} /><div className="hardware-line"><span>Available to Volcore</span><strong>{draft.ramLimitGb} GB</strong></div><RangeField label="Maximum RAM allocation" description="Keeps the rest of your memory available for games and other apps." value={draft.ramLimitGb} min={2} max={hardware.ramTotalGb - 2} suffix=" GB" onChange={(value) => setDraft({ ...draft, ramLimitGb: value })} /><div className="info-line"><MemoryStick size={15} /><span>Total in use <strong>{metrics.ramTotal}%</strong> · Volcore share <strong>{metrics.ramVolcore}%</strong></span></div></section><section className="panel settings-panel gpu-panel"><PanelTitle icon={<MonitorCog size={16} />} title="GPU 01" badge={draft.gpuEnabled ? "Enabled" : "Disabled"} /><div className="hardware-line"><span>{hardware.gpuName}</span><strong>{hardware.gpuMemoryGb ?? "Unavailable"} GB VRAM</strong></div><Toggle label="Allow GPU sharing" description="Enable this adapter for simulated GPU workloads." value={draft.gpuEnabled} onChange={(value) => setDraft({ ...draft, gpuEnabled: value })} /><div className="info-line"><Thermometer size={15} /><span>Temperature <strong>{metrics.gpuTemp === null ? "Unavailable" : `${metrics.gpuTemp}°C`}</strong> · Limit <strong>{draft.maxGpuTemp}°C</strong></span></div></section><section className="panel settings-panel"><PanelTitle icon={<HardDrive size={16} />} title="Storage" badge={`${hardware.storageTotalGb} GB total`} /><div className="hardware-line"><span>Dedicated Volcore folder</span><strong>C:\Volcore\data</strong></div><RangeField label="Capacity limit" description="A dedicated folder keeps demo workload data separate from personal files." value={draft.storageLimitGb} min={25} max={Math.floor(hardware.storageTotalGb * 0.8)} suffix=" GB" onChange={(value) => setDraft({ ...draft, storageLimitGb: value })} /><button className="outline-button">Choose folder <ArrowRight size={14} /></button></section></div><div className="warning-note"><AlertTriangle size={16} /><span><strong>Changes apply to the next job.</strong> Running workloads keep their current allocation in demo mode.</span></div></div>;
}

function SummaryStat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) { return <div className="summary-stat"><span className="metric-icon">{icon}</span><span><small>{label}</small><strong>{value}</strong></span></div>; }
function PageIntro({ eyebrow, title, text, action }: { eyebrow: string; title: string; text: string; action?: React.ReactNode }) { return <div className="page-intro"><div><p className="eyebrow">{eyebrow}</p><h2>{title}</h2><p>{text}</p></div>{action}</div>; }
function PanelTitle({ icon, title, badge }: { icon: React.ReactNode; title: string; badge?: string }) { return <div className="panel-title"><span className="panel-title-icon">{icon}</span><h3>{title}</h3>{badge && <span className="panel-badge">{badge}</span>}</div>; }
function RangeField({ label, description, value, min, max, suffix, onChange }: { label: string; description: string; value: number; min: number; max: number; suffix: string; onChange: (value: number) => void }) { return <label className="range-field"><span className="field-label"><strong>{label}</strong><b>{value}{suffix}</b></span><input type="range" min={min} max={max} value={value} onChange={(event) => onChange(Number(event.target.value))} /><small>{description}</small></label>; }
function Toggle({ label, description, value, onChange }: { label: string; description: string; value: boolean; onChange: (value: boolean) => void }) { return <label className="toggle-row"><span><strong>{label}</strong><small>{description}</small></span><input type="checkbox" checked={value} onChange={(event) => onChange(event.target.checked)} /></label>; }

function Jobs({ jobs, onSelectJob }: { jobs: Job[]; onSelectJob: (job: Job) => void }) {
  const [filter, setFilter] = useState<"all" | JobStatus>("all");
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [script, setScript] = useState(`import torch
import time

print("Starting GPU computation...")
if torch.cuda.is_available():
    device = torch.device("cuda")
    print(f"Using GPU: {torch.cuda.get_device_name(0)}")
    # Matrix multiplication on GPU
    a = torch.randn(1000, 1000, device=device)
    b = torch.randn(1000, 1000, device=device)
    start = time.time()
    c = torch.matmul(a, b)
    elapsed = time.time() - start
    print(f"GPU computation completed in {elapsed:.2f}s")
    print(f"Result shape: {c.shape}")
else:
    print("CUDA not available, using CPU")
    a = torch.randn(1000, 1000)
    b = torch.randn(1000, 1000)
    start = time.time()
    c = torch.matmul(a, b)
    elapsed = time.time() - start
    print(f"CPU computation completed in {elapsed:.2f}s")

print("Job completed successfully!")`);
  const [jobName, setJobName] = useState("PyTorch GPU Test");
  const [gpuEnabled, setGpuEnabled] = useState(true);
  const [payoutAmount, setPayoutAmount] = useState(0.50);

  const filtered = filter === "all" ? jobs : jobs.filter((job) => job.status === filter);
  const tabs: Array<[typeof filter, string]> = [["all", "All"], ["running", "Running"], ["queued", "Queued"], ["completed", "Completed"], ["failed", "Failed"], ["cancelled", "Cancelled"]];

  const handleSubmitJob = async () => {
    if (!script.trim()) return;
    setSubmitting(true);
    try {
      // Create the job via Tauri
      const newJob = await createJob({
        name: jobName,
        script,
        gpuEnabled,
        cpuLimit: 50,
        memoryLimitMb: 4096,
        payoutAmount,
      });
      // Start the job
      await startJob(newJob.id);
      setShowSubmitModal(false);
      setScript(`import torch
import time

print("Starting GPU computation...")
if torch.cuda.is_available():
    device = torch.device("cuda")
    print(f"Using GPU: {torch.cuda.get_device_name(0)}")
    a = torch.randn(1000, 1000, device=device)
    b = torch.randn(1000, 1000, device=device)
    start = time.time()
    c = torch.matmul(a, b)
    elapsed = time.time() - start
    print(f"GPU computation completed in {elapsed:.2f}s")
    print(f"Result shape: {c.shape}")
else:
    print("CUDA not available, using CPU")
    a = torch.randn(1000, 1000)
    b = torch.randn(1000, 1000)
    start = time.time()
    c = torch.matmul(a, b)
    elapsed = time.time() - start
    print(f"CPU computation completed in {elapsed:.2f}s")

print("Job completed successfully!")`);
      setJobName("PyTorch GPU Test");
    } catch (error) {
      console.error("Failed to submit job:", error);
      alert("Failed to submit job: " + (error as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="jobs-page">
      <PageIntro
        eyebrow="WORKLOAD QUEUE"
        title="Jobs"
        text="Every workload below is labeled demo data and comes from the simulated runtime interface."
        action={
          <>
            <span className="runtime-pill"><span className="status-dot" /> Runtime connected</span>
            <button className="primary-button" onClick={() => setShowSubmitModal(true)}>
              <Zap size={14} /> Submit Job
            </button>
          </>
        }
      />
      <div className="panel table-panel">
        <div className="tabs">
          {tabs.map(([id, label]) => <button key={id} className={filter === id ? "active" : ""} onClick={() => setFilter(id)}>{label}<span>{id === "all" ? jobs.length : jobs.filter((job) => job.status === id).length}</span></button>)}
        </div>
        <div className="table-head"><span>Workload</span><span>Status</span><span>Allocation</span><span>Progress</span><span>Earnings</span><span /></div>
        {filtered.length === 0 ? <EmptyState icon={<Square size={19} />} title="No jobs in this view" text="The simulated runtime has no matching workloads." /> : filtered.map((job) => <button className="table-row" key={job.id} onClick={() => onSelectJob(job)}><span className="job-primary"><strong>{job.name}</strong><small>{job.id} · {job.type}</small></span><span><StatusLabel status={job.status} /></span><span className="table-muted">{job.allocation}</span><span className="table-progress">{job.progress === null ? "—" : <><i style={{ width: `${job.progress}%` }} /><small>{job.progress}%</small></>}</span><span className="table-earnings">{formatCurrency(job.earnings)}<small>Estimated</small></span><ArrowRight size={15} /></button>)}
      </div>
      {showSubmitModal && (
        <div className="modal-backdrop" onClick={() => setShowSubmitModal(false)}>
          <section className="job-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">SUBMIT NEW JOB</p>
                <h2>Execute Python Script</h2>
              </div>
              <button className="icon-button" onClick={() => setShowSubmitModal(false)} title="Close"><X size={18} /></button>
            </div>
            <div className="modal-body" style={{padding: "20px", display: "grid", gap: "16px", maxHeight: "70vh", overflow: "auto"}}>
              <label style={{display: "grid", gap: "8px"}}>
                <strong>Job Name</strong>
                <input type="text" value={jobName} onChange={(e) => setJobName(e.target.value)} style={{padding: "8px", borderRadius: "6px", border: "1px solid var(--line)", background: "var(--panel)", color: "var(--text)"}} />
              </label>
              <label style={{display: "grid", gap: "8px"}}>
                <strong>Payout Amount (USD)</strong>
                <input type="number" step="0.01" min="0" value={payoutAmount} onChange={(e) => setPayoutAmount(Number(e.target.value))} style={{padding: "8px", borderRadius: "6px", border: "1px solid var(--line)", background: "var(--panel)", color: "var(--text)"}} />
              </label>
              <label className="toggle-row" style={{marginTop: "8px"}}>
                <span><strong>Enable GPU</strong><small>Run with CUDA if available</small></span>
                <input type="checkbox" checked={gpuEnabled} onChange={(e) => setGpuEnabled(e.target.checked)} />
              </label>
              <label style={{display: "grid", gap: "8px"}}>
                <strong>Python Script</strong>
                <textarea
                  value={script}
                  onChange={(e) => setScript(e.target.value)}
                  rows={20}
                  style={{padding: "12px", borderRadius: "6px", border: "1px solid var(--line)", background: "#0d1117", color: "#e6edf3", fontFamily: "monospace", fontSize: "12px", lineHeight: "1.5", resize: "vertical"}}
                  spellCheck={false}
                />
              </label>
              <div style={{display: "flex", gap: "12px", justifyContent: "flex-end", marginTop: "8px"}}>
                <button className="secondary-button" onClick={() => setShowSubmitModal(false)}>Cancel</button>
                <button className="primary-button" onClick={handleSubmitJob} disabled={submitting}>
                  {submitting ? <><RefreshCw size={14} className="spin" /> Submitting...</> : <>Submit Job <ArrowRight size={14} /></>}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
function StatusLabel({ status }: { status: JobStatus }) { return <span className={`status-label ${status}`}><span className="status-dot" />{status[0].toUpperCase() + status.slice(1)}</span>; }

function Earnings({ resources }: { resources: ResourceConfig }) { const net = estimateNet(demoEarnings.today, 310, 8, resources.electricityRate); return <div className="earnings-page"><PageIntro eyebrow="ESTIMATES & TRANSACTIONS" title="Earnings" text="Estimated earnings are based on demo workload rates. They are not finalized income or a payout balance." action={<span className="demo-badge"><Sparkles size={13} /> All values are demo data</span>} /><div className="earnings-cards"><EarningCard label="Today" value={demoEarnings.today} detail="Estimated" /><EarningCard label="This week" value={demoEarnings.week} detail="Estimated" /><EarningCard label="This month" value={demoEarnings.month} detail="Estimated" /><EarningCard label="Lifetime" value={demoEarnings.lifetime} detail="Estimated" /></div><div className="earnings-columns"><section className="panel chart-panel"><div className="section-heading compact"><div><p className="eyebrow">LAST 14 DAYS</p><h2>Estimated earnings</h2></div><select defaultValue="14"><option value="14">Last 14 days</option><option value="30">Last 30 days</option></select></div><MiniChart values={demoEarnings.chart} /><div className="chart-axis"><span>Oct 11</span><span>Oct 18</span><span>Today</span></div></section><section className="panel net-panel"><div className="section-heading compact"><div><p className="eyebrow">POWER COST MODEL</p><h2>Estimated net</h2></div><CircleHelp size={15} /></div><div className="net-value">{formatCurrency(net)}<small>today after electricity estimate</small></div><div className="net-breakdown"><SummaryRow label="Estimated earnings" value={formatCurrency(demoEarnings.today)} /><SummaryRow label="Electricity estimate" value={`− ${formatCurrency(demoEarnings.today - net)}`} /><SummaryRow label="Rate assumption" value={`${formatCurrency(resources.electricityRate)} / kWh`} /></div><p className="muted-note"><CircleHelp size={14} /> Assumes 310 W for 8 hours. Actual power data is unavailable in demo mode.</p></section></div><section className="panel transactions-panel"><div className="section-heading compact"><div><p className="eyebrow">LEDGER</p><h2>Recent transactions</h2></div><button className="outline-button">Export report <ArrowRight size={14} /></button></div><div className="transaction-row"><span className="transaction-icon green"><Check size={16} /></span><span><strong>job_2B84A · Protein folding sample</strong><small>Yesterday · Demo workload</small></span><b>+ {formatCurrency(4.12)}</b><StatusLabel status="completed" /></div><div className="transaction-row"><span className="transaction-icon amber"><RefreshCw size={16} /></span><span><strong>job_7F3A2 · Llama 3.1 batch inference</strong><small>Today · Demo workload</small></span><b>+ {formatCurrency(1.84)}</b><span className="estimated-label">Estimated</span></div></section></div>; }
function EarningCard({ label, value, detail }: { label: string; value: number; detail: string }) { return <div className="earning-card"><span>{label}</span><strong>{formatCurrency(value)}</strong><small><Sparkles size={12} /> {detail}</small></div>; }

function ActivityPage({ events }: { events: ActivityEvent[] }) { const [filter, setFilter] = useState<"all" | ActivityCategory>("all"); const visible = filter === "all" ? events : events.filter((event) => event.category === filter); return <div className="activity-page"><PageIntro eyebrow="AUDIT TRAIL" title="Activity" text="A clear local history of connection, sharing, job, settings, and earnings events." action={<button className="outline-button"><Bell size={14} /> Notification settings</button>} /><div className="activity-toolbar"><div className="filter-pills">{(["all", "sharing", "job", "settings", "earnings", "system"] as const).map((item) => <button key={item} className={filter === item ? "active" : ""} onClick={() => setFilter(item)}>{item === "all" ? "All events" : item[0].toUpperCase() + item.slice(1)}</button>)}</div><span className="muted-note">{visible.length} events</span></div><div className="activity-list">{visible.map((event) => <div className="activity-item" key={event.id}><span className={`activity-icon ${event.tone}`}><Activity size={16} /></span><div><strong>{event.title}</strong><p>{event.detail}</p><small>{event.time} · {event.category}</small></div><ChevronDown size={15} /></div>)}</div></div>; }

function Settings({ preferences, onSave, onNavigate, hardwareCheck, onReverifyHardware, verifyingHardware }: { preferences: PersistedPreferences; onSave: (next: PersistedPreferences) => void; onNavigate: (page: Page) => void; hardwareCheck: { matching: boolean; current: HardwareFingerprint | null; stored: string | null } | null; onReverifyHardware: () => void; verifyingHardware: boolean }) { const [draft, setDraft] = useState(preferences); const dirty = JSON.stringify(draft) !== JSON.stringify(preferences); return <div className="settings-page"><PageIntro eyebrow="PREFERENCES & DIAGNOSTICS" title="Settings" text="Manage host behavior, local preferences, and the connection boundary." action={dirty ? <button className="primary-button" onClick={() => onSave(draft)}><Check size={15} /> Save settings</button> : <span className="saved-label"><Check size={14} /> Saved</span>} /><div className="settings-grid"><section className="panel settings-panel"><PanelTitle icon={<Power size={16} />} title="General" /><Toggle label="Start sharing automatically" description="Start the simulated provider when the app opens." value={draft.sharingState === "working"} onChange={(value) => setDraft({ ...draft, sharingState: value ? "working" : "ready" })} /><Toggle label="Pause when fullscreen app is detected" description="Best-effort heuristic; this is not a measurement of user intent." value={draft.resources.pauseOnFullscreen} onChange={(value) => setDraft({ ...draft, resources: { ...draft.resources, pauseOnFullscreen: value } })} /><div className="setting-line"><span><strong>Theme</strong><small>Dark theme is currently the only supported theme.</small></span><span className="panel-badge">Dark</span></div></section><section className="panel settings-panel"><PanelTitle icon={<Thermometer size={16} />} title="Temperature limits" /><RangeField label="Maximum GPU temperature" description="New jobs stop when this limit is reached. Resume has a 5°C hysteresis margin." value={draft.resources.maxGpuTemp} min={65} max={90} suffix="°C" onChange={(value) => setDraft({ ...draft, resources: { ...draft.resources, maxGpuTemp: value } })} /><RangeField label="Maximum CPU temperature" description="Unavailable sensors are not enforced and are shown as unavailable." value={draft.resources.maxCpuTemp} min={70} max={100} suffix="°C" onChange={(value) => setDraft({ ...draft, resources: { ...draft.resources, maxCpuTemp: value } })} /></section><section className="panel settings-panel"><PanelTitle icon={<Wifi size={16} />} title="Network & connection" badge="Demo only" /><div className="connection-detail"><span className="status-dot" /><div><strong>Local demo provider</strong><small>Backend connection is not configured.</small></div><span className="unavailable-label">Unavailable</span></div><p className="settings-note">{unavailableBackendMessage}</p><button className="outline-button" onClick={() => onNavigate("activity")}><Activity size={14} /> View connection activity</button></section><section className="panel settings-panel"><PanelTitle icon={<ShieldCheck size={16} />} title="Diagnostics" /><div className="diagnostic-row"><span><Check size={15} /> Frontend demo provider</span><strong>Healthy</strong></div><div className="diagnostic-row"><span><AlertTriangle size={15} /> Native hardware metrics</span><strong className="amber-text">Pending Phase 2</strong></div><div className="diagnostic-row"><span><AlertTriangle size={15} /> Backend services</span><strong className="amber-text">Unavailable</strong></div><button className="outline-button">Export diagnostics <ArrowRight size={14} /></button></section><section className="panel settings-panel"><PanelTitle icon={<RefreshCw size={16} />} title="Hardware Verification" /><div className="diagnostic-row"><span><RefreshCw size={15} /> Hardware fingerprint</span><strong>{hardwareCheck?.matching ? "Matches" : hardwareCheck ? "MISMATCH" : "Checking..."}</strong></div>{hardwareCheck && !hardwareCheck.matching && <div className="settings-note" style={{color: "#f59e0b"}}><AlertTriangle size={14} /><span> Hardware has changed since last verification. Sharing will be blocked until re-verified.</span></div>}<button className="outline-button" onClick={onReverifyHardware} disabled={verifyingHardware}><RefreshCw size={14} className={verifyingHardware ? "spin" : ""} /> {verifyingHardware ? "Verifying..." : "Re-verify Hardware"}</button></section></div></div>; }

function EmptyState({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) { return <div className="empty-state"><span className="empty-icon">{icon}</span><strong>{title}</strong><p>{text}</p></div>; }
function JobModal({ job, onClose }: { job: Job; onClose: () => void }) { return <div className="modal-backdrop" onClick={onClose}><section className="job-modal" onClick={(event) => event.stopPropagation()}><div className="modal-header"><div><p className="eyebrow">JOB DETAIL · DEMO DATA</p><h2>{job.name}</h2></div><button className="icon-button" onClick={onClose} title="Close"><X size={18} /></button></div><div className="modal-status"><StatusLabel status={job.status} /><span>{job.id}</span></div><p className="modal-copy">{job.detail}</p><div className="modal-grid"><SummaryRow label="Workload type" value={job.type} /><SummaryRow label="Assigned resources" value={job.allocation} /><SummaryRow label="Started" value={job.startedAt} /><SummaryRow label="Runtime" value={job.runtime} /><SummaryRow label="Progress" value={job.progress === null ? "Not reported" : `${job.progress}%`} /><SummaryRow label="Earnings" value={`${formatCurrency(job.earnings)} estimated`} /></div><div className="notice"><CircleHelp size={16} /><span>Cancellation and runtime logs will connect to the WorkloadRuntime interface in a later phase.</span></div><button className="secondary-button full" onClick={onClose}>Close details</button></section></div>; }

export default App;
