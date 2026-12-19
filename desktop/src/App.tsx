import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { LocalAI, type LocalAiShortcutRequest } from "./LocalAI";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check,
  CircleHelp,
  Cpu,
  Gauge,
  HardDrive,
  Keyboard,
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
  canResumeFromTemperature,
  clampResources,
  defaultResources,
  estimateNet,
  formatCurrency,
  temperatureLimitReason,
} from "./services/resources";
import { appVersion, serverConfigError } from "./services/config";
import { loadPreferences, savePreferences } from "./services/preferences";
import { detectHardware, reverifyHardware, getHardwareFingerprint, isNativeShell, isPortableDesktop } from "./services/hardware";
import { evaluateHardware, sharingBlockReason, type HardwareCheck } from "./services/hardwareCheck";
import {
  payoutInfoFrom,
  toEarningTransactions,
  toEarningsSnapshot,
  type EarningTransaction,
  type PayoutInfo,
} from "./services/earnings";
import { cancelJob, listJobs, toDashboardJob } from "./services/jobs";
import { hostMetrics } from "./services/metrics";
import { installSandbox, resetSandbox, sandboxProblem, sandboxStatus, type SandboxReport } from "./services/sandbox";
import { onSaladStatus, saladActivityFor, saladBadge, saladStatus, setSaladBackup, type SaladStatus } from "./services/salad";
import {
  disconnectProvider,
  getProviderId,
  initializeProvider,
  onConnectionChange,
  redeemInvite,
  requestEarnings,
  requestLinkCode,
  requestPayoutAccount,
  setAcceptingJobs,
  updateResources as pushResourcesToServer,
} from "./services/providerClient";
import type {
  ActivityEvent,
  EarningsSnapshot,
  HardwareSnapshot,
  Job,
  JobStatus,
  MetricsSnapshot,
  Page,
  PersistedPreferences,
  ResourceConfig,
  SharingState,
} from "./types";
import { AutomationPanel } from "./AutomationPanel";
import { idleSchedule, releaseSchedule, runSchedule, winningRule, type AutomationRule, type ScheduleIo, type ScheduleState } from "./services/automation";
import { idleSeconds, isFullscreenApp } from "./services/idle";
import { localAiStatus, startScheduledLocalAi, stopLocalAiAndWait } from "./services/localAiHost";
import {
  comboFromEvent,
  DEFAULT_SHORTCUTS,
  matchesShortcut,
  SHORTCUT_LABELS,
  type ShortcutAction,
  type ShortcutMap,
} from "./services/shortcuts";

/** Formats a numeric metric with at most 1 decimal place (strips trailing .0). */
function fmt1(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return String(Math.round(value * 10) / 10);
}

const unknownHardware: HardwareSnapshot = {
  cpuName: "Reading hardware…",
  cpuCores: 0,
  ramTotalGb: 0,
  gpuName: "Reading hardware…",
  gpuMemoryGb: null,
  storageTotalGb: 0,
  os: "",
};
const unavailableHardware: HardwareSnapshot = {
  cpuName: "Desktop app required",
  cpuCores: 0,
  ramTotalGb: 0,
  gpuName: "Unavailable outside desktop app",
  gpuMemoryGb: null,
  storageTotalGb: 0,
  os: "",
};
const emptyMetrics: MetricsSnapshot = {
  cpuTotal: 0,
  cpuVolcore: 0,
  ramTotal: 0,
  ramVolcore: 0,
  gpuTotal: null,
  gpuVolcore: null,
  gpuMemory: null,
  disk: 0,
  network: 0,
  gpuTemp: null,
  cpuTemp: null,
};
const emptyEarnings: EarningsSnapshot = {
  today: 0,
  week: 0,
  month: 0,
  lifetime: 0,
  pending: 0,
  chart: [],
};

/** How often schedules are checked. Windows change on the minute, and idle time changes slowly. */
const SCHEDULE_TICK_MS = 15_000;
/** Who asked for a sharing change: the owner, a schedule, or the start-on-open setting. */
type SharingChange = "user" | "schedule" | "launch";

const initialPreferences: PersistedPreferences = {
  setupComplete: false,
  accountName: "This machine",
  sharingState: "ready",
  resources: defaultResources,
  hardwareFingerprint: null,
  saladBackup: true,
  startSharingOnLaunch: false,
  automation: [],
  shortcuts: DEFAULT_SHORTCUTS,
};

const navItems: Array<{ id: Page; label: string; icon: typeof LayoutDashboard }> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "local-ai", label: "Local AI", icon: Sparkles },
  { id: "resources", label: "Resources", icon: SlidersHorizontal },
  { id: "jobs", label: "Jobs", icon: Zap },
  { id: "earnings", label: "Earnings", icon: Wallet },
  { id: "settings", label: "Settings", icon: Settings2 },
];

function App() {
  const [preferences, setPreferences] = useState<PersistedPreferences | null>(null);
  const [page, setPage] = useState<Page>("overview");
  const [metrics, setMetrics] = useState<MetricsSnapshot>(emptyMetrics);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [activity, setActivity] = useState<ActivityEvent[]>([]);
  const [earnings, setEarnings] = useState<EarningsSnapshot>(emptyEarnings);
  const [transactions, setTransactions] = useState<EarningTransaction[]>([]);
  const [payout, setPayout] = useState<PayoutInfo | null>(null);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [hardwareCheck, setHardwareCheck] = useState<HardwareCheck | null>(null);
  const [verifyingHardware, setVerifyingHardware] = useState(false);
  const [realHardware, setRealHardware] = useState<HardwareSnapshot | null>(null);
  const [serverConnected, setServerConnected] = useState(false);
  const [quarantined, setQuarantined] = useState(false);
  const [sharingError, setSharingError] = useState<string | null>(null);
  const [guardPauseReason, setGuardPauseReason] = useState<string | null>(null);
  const [localAiActive, setLocalAiActive] = useState(false);
  const [localAiShortcut, setLocalAiShortcut] = useState<LocalAiShortcutRequest | null>(null);
  const [salad, setSalad] = useState<SaladStatus | null>(null);
  const [scheduleRuleId, setScheduleRuleId] = useState<string | null>(null);
  // Schedule bookkeeping and the latest values its timer reads. Refs, because the timer outlives renders.
  const scheduleRef = useRef<ScheduleState>(idleSchedule);
  const scheduleBusy = useRef(false);
  const scheduleInputs = useRef<{ rules: AutomationRule[]; io: ScheduleIo; launch: () => void } | null>(null);
  const sharingRef = useRef<SharingState>("ready");
  const launchChecked = useRef(false);
  const guardRef = useRef<{ kind: "temp" | "fullscreen" | null; reason: string | null }>({ kind: null, reason: null });

  const logActivity = (event: Omit<ActivityEvent, "id" | "time">) => {
    setActivity((current) => [{ ...event, id: `activity-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, time: "Just now" }, ...current]);
  };

  useEffect(() => {
    if (!isNativeShell() || isPortableDesktop()) return;
    detectHardware().then(setRealHardware).catch(console.error);
  }, []);

  useEffect(() => {
    return onConnectionChange((state) => {
      setServerConnected(state.connected);
      setQuarantined(state.quarantined);
      if (state.connected) {
        const id = getProviderId();
        if (id) {
          setPreferences((prev) => (prev && prev.accountName === "This machine" ? { ...prev, accountName: `Host ${id.slice(5, 13)}` } : prev));
        }
      }
      if (state.fatalError) {
        sharingRef.current = "ready";
        guardRef.current = { kind: null, reason: null };
        setGuardPauseReason(null);
        setSharingError(state.fatalError);
        setPreferences((prev) => (prev ? { ...prev, sharingState: "ready" } : prev));
        void setSaladBackup(false).catch(() => undefined);
        logActivity({ category: "system", title: "Disconnected from Volcore", detail: state.fatalError, tone: "warning" });
      }
    });
  }, []);

  useEffect(() => {
    if (!isTauri()) return undefined;
    let active = true;
    const poll = () => {
      void localAiStatus().then((status) => { if (active) setLocalAiActive(status.active); }).catch(() => undefined);
    };
    poll();
    const timer = window.setInterval(poll, 2000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (isPortableDesktop()) return undefined;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    let previous: SaladStatus | null = null;
    const handleSalad = (status: SaladStatus) => {
      const entry = saladActivityFor(previous, status);
      previous = status;
      setSalad(status);
      if (entry) logActivity({ category: "sharing", ...entry });
    };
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
    // Nothing survives a restart, so sharing is never still on when the app opens.
    void loadPreferences(initialPreferences).then((loaded) => setPreferences({ ...loaded, sharingState: "ready" }));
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
    if (!isNativeShell()) {
      logActivity({ category: "system", title: "Desktop app required", detail: "Hardware verification runs inside the Volcore Host desktop app.", tone: "warning" });
      return;
    }
    setVerifyingHardware(true);
    try {
      const { fingerprint } = await reverifyHardware();
      const previous = preferences?.hardwareFingerprint ?? null;
      const changed = previous !== null && previous !== fingerprint;
      // Re-verifying is the owner accepting the current hardware.
      setPreferences((prev) => (prev ? { ...prev, hardwareFingerprint: fingerprint } : prev));
      setHardwareCheck({ status: "verified", stored: fingerprint, current: fingerprint });
      setRealHardware(await detectHardware());
      setSharingError(null);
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

  // Schedules: one timer decides which window owns the GPU, and acts only when that changes.
  const scheduleReady = profileReady && hardwareCheck !== null;
  useEffect(() => {
    if (!scheduleReady) return undefined;
    const tickSchedule = async () => {
      const inputs = scheduleInputs.current;
      if (!inputs || scheduleBusy.current) return;
      scheduleBusy.current = true;
      try {
        const before = scheduleRef.current;
        const after = await runSchedule(before, inputs.rules, inputs.io, new Date(), await idleSeconds().catch(() => null));
        // The owner may have acted during this pass. Their release wins.
        scheduleRef.current = scheduleRef.current === before ? after : { ...after, owned: after.owned && scheduleRef.current.owned };
        setScheduleRuleId(scheduleRef.current.ruleId);
        if (!launchChecked.current) {
          launchChecked.current = true;
          if (!isPortableDesktop() && preferences?.startSharingOnLaunch && !scheduleRef.current.owned && !winningRule(inputs.rules, new Date(), null)) {
            inputs.launch();
          }
        }
      } catch (error) {
        console.error("Schedule check failed:", error);
      } finally {
        scheduleBusy.current = false;
      }
    };
    void tickSchedule();
    const timer = window.setInterval(() => void tickSchedule(), SCHEDULE_TICK_MS);
    return () => window.clearInterval(timer);
  }, [scheduleReady]);

  useEffect(() => {
    if (preferences) void savePreferences(preferences);
  }, [preferences]);

  // Poll live hardware metrics from the native host while the app is open.
  useEffect(() => {
    if (!preferences?.setupComplete || !isNativeShell()) return undefined;
    let active = true;
    const sample = () => {
      void hostMetrics().then((m) => { if (active && m) setMetrics(m); }).catch(() => undefined);
    };
    sample();
    const timer = window.setInterval(sample, 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, [preferences?.setupComplete]);

  // Enforce temperature limits (with 5°C hysteresis) and fullscreen pause while sharing is active.
  useEffect(() => {
    if (!preferences?.setupComplete || preferences.sharingState !== "working" || !serverConnected) {
      if (guardRef.current.kind !== null) {
        guardRef.current = { kind: null, reason: null };
        setGuardPauseReason(null);
        void setAcceptingJobs(true).catch(() => undefined);
      }
      return undefined;
    }

    let cancelled = false;
    const evaluateGuards = async () => {
      const res = preferences.resources;
      const tempReason = temperatureLimitReason(metrics, res);
      const fullscreen = res.pauseOnFullscreen ? await isFullscreenApp().catch(() => false) : false;
      if (cancelled) return;

      const prev = guardRef.current;
      let nextKind: "temp" | "fullscreen" | null = null;
      let nextReason: string | null = null;

      if (tempReason) {
        nextKind = "temp";
        nextReason = `${tempReason} New jobs resume 5°C below the limit.`;
      } else if (prev.kind === "temp" && !canResumeFromTemperature(metrics, res)) {
        nextKind = "temp";
        nextReason = prev.reason;
      } else if (fullscreen) {
        nextKind = "fullscreen";
        nextReason = "Paused new jobs while a fullscreen app is active.";
      }

      if (nextKind === prev.kind && nextReason === prev.reason) return;
      guardRef.current = { kind: nextKind, reason: nextReason };
      setGuardPauseReason(nextReason);

      const accept = nextKind === null;
      await setAcceptingJobs(accept).catch(() => undefined);
      void setSaladBackup(accept && preferences.saladBackup).catch(() => undefined);

      if (nextKind === "temp" && nextReason) {
        logActivity({ category: "system", title: "Temperature limit reached", detail: nextReason, tone: "warning" });
      } else if (nextKind === "fullscreen" && nextReason) {
        logActivity({ category: "sharing", title: "Paused for fullscreen app", detail: nextReason, tone: "neutral" });
      } else if (prev.kind !== null && nextKind === null) {
        logActivity({
          category: "sharing",
          title: "Resumed accepting jobs",
          detail: prev.kind === "temp" ? "Temperatures cooled below the resume threshold." : "Fullscreen app is no longer active.",
          tone: "positive",
        });
      }
    };

    void evaluateGuards();
    return () => { cancelled = true; };
  }, [
    preferences?.setupComplete,
    preferences?.sharingState,
    preferences?.resources,
    preferences?.saladBackup,
    serverConnected,
    metrics,
  ]);

  // Refresh local job list from Rust while the app runs.
  useEffect(() => {
    if (!preferences?.setupComplete || !isNativeShell()) return undefined;
    let active = true;
    const refreshJobs = () => {
      listJobs().then((list) => {
        if (!active) return;
        const mapped = list.map(toDashboardJob);
        setJobs(mapped);
        setSelectedJob((curr) => (curr ? mapped.find((j) => j.id === curr.id) ?? curr : null));
      }).catch(() => undefined);
    };
    refreshJobs();
    const jobsTimer = window.setInterval(refreshJobs, 3000);
    return () => {
      active = false;
      window.clearInterval(jobsTimer);
    };
  }, [preferences?.setupComplete]);

  // Refresh earnings and payout account status from the server while connected.
  useEffect(() => {
    if (!preferences?.setupComplete || !serverConnected) return undefined;
    let active = true;
    const refreshEarnings = () => {
      requestEarnings()
        .then((raw) => {
          if (!active) return;
          setEarnings(toEarningsSnapshot(raw));
          setTransactions(toEarningTransactions(raw));
        })
        .catch(() => undefined);
      requestPayoutAccount()
        .then((reply) => { if (active) setPayout(payoutInfoFrom(reply)); })
        .catch((error) => {
          if (active) setPayout({ supported: false, message: error instanceof Error ? error.message : "Payout status is unavailable right now." });
        });
    };
    refreshEarnings();
    const earningsTimer = window.setInterval(refreshEarnings, 30000);
    return () => {
      active = false;
      window.clearInterval(earningsTimer);
    };
  }, [preferences?.setupComplete, serverConnected]);

  const shortcutHandlerRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => shortcutHandlerRef.current(event);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (!preferences) {
    return <div className="loading-shell"><RefreshCw size={18} /> Loading…</div>;
  }

  const applySaladBackup = (connected: boolean) => {
    void setSaladBackup(connected && preferences.saladBackup).catch((error) => console.error("Salad backup:", error));
  };

  const toggleSaladBackup = (enabled: boolean) => {
    setPreferences((current) => (current ? { ...current, saladBackup: enabled } : current));
    void setSaladBackup(enabled && serverConnected && guardRef.current.kind === null).catch((error) => console.error("Salad backup:", error));
    logActivity({
      category: "settings",
      title: enabled ? "Salad backup turned on" : "Salad backup turned off",
      detail: enabled ? "Salad runs while no Volcore job needs the GPU." : "Salad is no longer started by Volcore.",
      tone: "neutral",
    });
  };

  const setSharingState = async (next: SharingState, message: string, resources: ResourceConfig = preferences.resources, by: SharingChange = "user"): Promise<boolean> => {
    setSharingError(null);
    const blockReason = next === "working" ? sharingBlockReason(hardwareCheck) : null;
    if (blockReason) {
      setSharingError(blockReason);
      logActivity({ category: "system", title: "Sharing not started", detail: blockReason, tone: "warning" });
      return false;
    }

    if (next === "working") {
      try {
        if (isPortableDesktop()) {
          throw new Error("Marketplace sharing requires the Windows WSL2 sandbox.");
        }
        if (!isNativeShell()) {
          throw new Error("Marketplace sharing requires the Volcore Host desktop app.");
        }
        if (!realHardware) {
          throw new Error("Reading this machine's hardware. Try again in a moment.");
        }
        if (isTauri() && (await localAiStatus()).active) {
          throw new Error("Stop local AI before starting marketplace sharing.");
        }
        const safeResources = clampResources(resources, realHardware);
        await initializeProvider(realHardware, safeResources);
        applySaladBackup(true);
        logActivity({ category: "sharing", title: "Connected to Volcore network", detail: "Your hardware is now visible in the marketplace.", tone: "positive" });
      } catch (error) {
        console.error("Could not start sharing:", error);
        const detail = error instanceof Error ? error.message : String(error);
        setSharingError(detail);
        logActivity({ category: "system", title: "Sharing not started", detail, tone: "warning" });
        return false;
      }
    } else {
      const wasWorking = sharingRef.current === "working" || serverConnected;
      disconnectProvider();
      applySaladBackup(false);
      guardRef.current = { kind: null, reason: null };
      setGuardPauseReason(null);
      if (wasWorking) {
        logActivity({ category: "sharing", title: "Disconnected from Volcore network", detail: "Your hardware is no longer visible in the marketplace.", tone: "neutral" });
      }
    }

    sharingRef.current = next;
    // Anything the owner does by hand hands the workload back to them, so a schedule will not stop it later.
    if (by === "user") scheduleRef.current = releaseSchedule(scheduleRef.current, "marketplace");
    setPreferences((current) => (current ? { ...current, sharingState: next } : current));
    logActivity({
      category: "sharing",
      title: message,
      detail: next === "paused" ? "New jobs will not be accepted while sharing is paused." : "Your configured resources are now accepting workloads from the network.",
      tone: next === "paused" ? "warning" : "positive",
    });
    return true;
  };

  const saveSettings = (next: PersistedPreferences) => {
    const safe = clampResources(next.resources, realHardware);
    setPreferences((current) => (current ? { ...current, resources: safe, startSharingOnLaunch: next.startSharingOnLaunch } : current));
    if (serverConnected) void pushResourcesToServer(safe);
    logActivity({ category: "settings", title: "Settings saved", detail: "Updated sharing preferences.", tone: "positive" });
  };

  const saveResources = (resources: ResourceConfig) => {
    const safe = clampResources(resources, realHardware);
    setPreferences((current) => (current ? { ...current, resources: safe } : current));
    if (serverConnected) void pushResourcesToServer(safe);
    logActivity({ category: "settings", title: "Resource limits saved", detail: "New limits apply to the next accepted workload.", tone: "positive" });
  };

  const saveElectricityRate = (rate: number) => {
    const safeRate = Number.isFinite(rate) && rate >= 0 ? Math.round(rate * 1000) / 1000 : 0;
    setPreferences((current) => (current ? { ...current, resources: { ...current.resources, electricityRate: safeRate } } : current));
  };

  const saveAutomation = (rules: AutomationRule[]) => {
    setPreferences((current) => (current ? { ...current, automation: rules } : current));
  };

  const saveShortcuts = (shortcuts: ShortcutMap) => {
    setPreferences((current) => (current ? { ...current, shortcuts } : current));
  };

  const handleCancelJob = async (jobId: string) => {
    await cancelJob(jobId);
    logActivity({ category: "job", title: "Job cancellation requested", detail: `Requested stop for ${jobId.slice(0, 12)}.`, tone: "warning" });
    const list = await listJobs().catch(() => null);
    if (list) {
      const mapped = list.map(toDashboardJob);
      setJobs(mapped);
      setSelectedJob((curr) => (curr ? mapped.find((j) => j.id === curr.id) ?? null : null));
    }
  };

  // What the schedule timer uses. Refreshed on every render, so the timer never acts on stale values.
  scheduleInputs.current = {
    rules: isPortableDesktop() ? preferences.automation.filter((rule) => rule.action === "local-ai") : preferences.automation,
    launch: () => {
      if (sharingRef.current !== "working") void setSharingState("working", "Sharing started when the app opened", preferences.resources, "launch");
    },
    io: {
      sharingOn: () => sharingRef.current === "working",
      startSharing: () => setSharingState("working", "Scheduled sharing started", preferences.resources, "schedule"),
      stopSharing: async () => {
        await setSharingState("ready", "Scheduled sharing stopped", preferences.resources, "schedule");
      },
      localAiStatus,
      startLocalAi: startScheduledLocalAi,
      stopLocalAi: stopLocalAiAndWait,
      log: ({ category, title, detail, tone }) => logActivity({ category, title, detail, tone }),
    },
  };

  shortcutHandlerRef.current = (event: KeyboardEvent) => {
    if (!preferences.setupComplete) return;
    if (document.body.dataset.recordingShortcut === "true") return;
    const target = event.target as HTMLElement | null;
    const editing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
    if (editing && !event.ctrlKey && !event.metaKey && !event.altKey) return;

    const shortcuts = preferences.shortcuts ?? DEFAULT_SHORTCUTS;
    if (matchesShortcut(event, shortcuts.startLocalInference)) {
      event.preventDefault();
      setPage("local-ai");
      setLocalAiShortcut((prev) => ({ mode: "inference", seq: (prev?.seq ?? 0) + 1 }));
      return;
    }
    if (matchesShortcut(event, shortcuts.startLocalVolunteer)) {
      event.preventDefault();
      setPage("local-ai");
      setLocalAiShortcut((prev) => ({ mode: "volunteer", seq: (prev?.seq ?? 0) + 1 }));
      return;
    }
    if (matchesShortcut(event, shortcuts.stopLocalAi) && localAiActive) {
      event.preventDefault();
      void stopLocalAiAndWait();
      return;
    }
    if (!isPortableDesktop() && matchesShortcut(event, shortcuts.toggleSharing)) {
      event.preventDefault();
      if (preferences.sharingState === "working") {
        void setSharingState("paused", "Sharing paused via shortcut");
      } else {
        void setSharingState("working", "Sharing started via shortcut");
      }
    }
  };

  if (!preferences.setupComplete) {
    return <Onboarding preferences={preferences} onComplete={(next) => { setPreferences(next); setPage("overview"); }} />;
  }

  const hardware = realHardware ?? (isNativeShell() ? unknownHardware : unavailableHardware);
  const runningCount = jobs.filter((job) => job.status === "running").length;

  return (
    <div className="app-shell">
      <Sidebar
        page={page}
        setPage={setPage}
        state={preferences.sharingState}
        accountName={preferences.accountName}
        serverConnected={serverConnected}
        quarantined={quarantined}
        guardPaused={guardPauseReason !== null}
        localAiActive={localAiActive}
        runningCount={runningCount}
      />
      <main className="main-panel">
        <div className="page-content">
          {page === "local-ai" && (
            <LocalAI
              sharing={serverConnected || preferences.sharingState === "working"}
              onManualChange={() => { scheduleRef.current = releaseSchedule(scheduleRef.current, "local-ai"); }}
              shortcutRequest={localAiShortcut}
            />
          )}
          {page === "overview" && (
            <Overview
              metrics={metrics}
              jobs={jobs}
              activity={activity}
              state={preferences.sharingState}
              serverConnected={serverConnected}
              quarantined={quarantined}
              guardPauseReason={guardPauseReason}
              sharingError={sharingError}
              localAiActive={localAiActive}
              onStateChange={setSharingState}
              onNavigate={setPage}
              onSelectJob={setSelectedJob}
              hardware={hardware}
              earnings={earnings}
              salad={salad}
            />
          )}
          {!isPortableDesktop() && page === "resources" && <Resources resources={preferences.resources} hardware={hardware} metrics={metrics} onSave={saveResources} />}
          {!isPortableDesktop() && page === "jobs" && <Jobs jobs={jobs} onSelectJob={setSelectedJob} />}
          {!isPortableDesktop() && page === "earnings" && (
            <Earnings
              resources={preferences.resources}
              earnings={earnings}
              transactions={transactions}
              payout={payout}
              serverConnected={serverConnected}
              onRateChange={saveElectricityRate}
            />
          )}
          {page === "settings" && (
            <Settings
              preferences={preferences}
              onSave={saveSettings}
              onResetSetup={() => setPreferences((current) => (current ? { ...current, setupComplete: false } : current))}
              hardwareCheck={hardwareCheck}
              onReverifyHardware={handleReverifyHardware}
              verifyingHardware={verifyingHardware}
              hardware={hardware}
              serverConnected={serverConnected}
              quarantined={quarantined}
              salad={salad}
              onSaladToggle={toggleSaladBackup}
              activeRuleId={scheduleRuleId}
              onAutomationChange={saveAutomation}
              onShortcutsChange={saveShortcuts}
            />
          )}
        </div>
      </main>
      {selectedJob && <JobModal job={selectedJob} onCancel={handleCancelJob} onClose={() => setSelectedJob(null)} />}
    </div>
  );
}

/* ---------- Shell ---------- */

function Sidebar({
  page,
  setPage,
  state,
  accountName,
  serverConnected,
  quarantined,
  guardPaused,
  localAiActive,
  runningCount,
}: {
  page: Page;
  setPage: (page: Page) => void;
  state: SharingState;
  accountName: string;
  serverConnected: boolean;
  quarantined: boolean;
  guardPaused: boolean;
  localAiActive: boolean;
  runningCount: number;
}) {
  const stateLabel = localAiActive
    ? "Local AI"
    : guardPaused || state === "paused"
      ? "Paused"
      : state === "working"
        ? (serverConnected ? "Sharing" : "Connecting")
        : "Ready";
  const statusClass = localAiActive ? "local-ai" : guardPaused ? "paused" : state;
  const modeLabel = quarantined ? "Quarantined" : serverConnected ? "Online" : "Offline";
  return (
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark">V/</span><span>Volcore Host</span></div>
      <nav className="side-nav" aria-label="Main navigation">
        {navItems.filter(({ id }) => !isPortableDesktop() || id === "overview" || id === "local-ai" || id === "settings").map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            className={`nav-item ${page === id ? "active" : ""}`}
            onClick={() => setPage(id)}
            aria-current={page === id ? "page" : undefined}
          >
            <Icon size={17} />
            <span>{label}</span>
            {id === "jobs" && runningCount > 0 && <span className="nav-count">{runningCount}</span>}
          </button>
        ))}
      </nav>
      <div className="sidebar-foot">
        <div className={`host-status ${statusClass}`}>
          <span className="status-dot" />
          <span>{stateLabel}</span>
          <small>{modeLabel}</small>
        </div>
        <div className="sidebar-meta"><span>{accountName}</span><span>v{appVersion}</span></div>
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
  const [scanError, setScanError] = useState<string | null>(null);
  const [detectedHardware, setDetectedHardware] = useState<HardwareSnapshot | null>(null);
  const [detectingHardware, setDetectingHardware] = useState(false);
  const portable = isPortableDesktop();
  const steps = portable ? ["Welcome", "Hardware", "Ready"] : ["Welcome", "Hardware", "Limits", "Account", "Ready"];
  const finalStep = steps.length - 1;
  const native = isNativeShell();

  useEffect(() => {
    if (step === 1 && !detectedHardware && !detectingHardware) {
      if (!native) {
        setScanError("Hardware scanning requires the Volcore Host desktop app.");
        return;
      }
      setDetectingHardware(true);
      setScanError(null);
      detectHardware()
        .then((hw) => {
          setDetectedHardware(hw);
          setResources((curr) => clampResources(curr, hw));
          setDetectingHardware(false);
        })
        .catch((err) => {
          setScanError(err instanceof Error ? err.message : "Could not read this machine's hardware.");
          setDetectingHardware(false);
        });
    }
  }, [step, detectedHardware, detectingHardware, native]);

  useEffect(() => {
    if (step !== 1) return undefined;
    setScanProgress(0);
    const timer = window.setInterval(() => setScanProgress((value) => Math.min(100, value + 20)), 180);
    return () => window.clearInterval(timer);
  }, [step]);

  const next = () => setStep((value) => Math.min(finalStep, value + 1));

  const handleComplete = async () => {
    setCapturingFingerprint(true);
    setEnrollError(null);
    try {
      const { fingerprint } = await getHardwareFingerprint();
      onComplete({
        ...preferences,
        setupComplete: true,
        resources: clampResources(resources, detectedHardware),
        sharingState: "ready",
        hardwareFingerprint: fingerprint,
      });
    } catch (error) {
      console.error("Failed to capture hardware fingerprint:", error);
      setEnrollError("Could not read this machine's hardware, so the profile was not saved. Open Volcore Host and check your GPU driver, then try again.");
    } finally {
      setCapturingFingerprint(false);
    }
  };

  const hardware = detectedHardware ?? unknownHardware;
  const scanValue = (threshold: number, text: string) => (scanProgress >= threshold ? text : detectingHardware ? "Detecting…" : "Scanning…");
  const ramMax = Math.max(2, Math.floor(hardware.ramTotalGb - 2));
  const clampedRam = Math.min(resources.ramLimitGb, ramMax);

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
            <p className="wizard-copy">{isPortableDesktop() ? "Run AI models privately on this machine or volunteer GPU time to the Volcore swarm." : "Share unused CPU, GPU, and memory with the Volcore marketplace, or volunteer your GPU in Local AI. Nothing is shared before you start."}</p>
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
            {scanError && <p className="warning-note"><AlertTriangle size={15} /> {scanError}</p>}
            <button className="primary-button full" onClick={next} disabled={scanProgress < 100 || !detectedHardware}>Continue</button>
          </div>
        )}

        {!portable && step === 2 && (
          <div className="wizard-content">
            <div className="wizard-icon"><SlidersHorizontal size={26} /></div>
            <h1>Choose a safe starting point.</h1>
            <p className="wizard-copy">You can change these any time from Resources.</p>
            <div className="setup-controls">
              <RangeField label="CPU limit" value={resources.cpuLimit} min={10} max={90} suffix="%" onChange={(value) => setResources({ ...resources, cpuLimit: value })} />
              <RangeField label="RAM for Volcore" value={clampedRam} min={2} max={ramMax} suffix=" GB" disabled={hardware.ramTotalGb <= 2} onChange={(value) => setResources({ ...resources, ramLimitGb: value })} />
              <Toggle label="Share GPU" description={hardware.gpuName} value={resources.gpuEnabled} onChange={(value) => setResources({ ...resources, gpuEnabled: value })} />
            </div>
            <button className="primary-button full" onClick={() => { setResources(clampResources({ ...resources, ramLimitGb: clampedRam }, detectedHardware)); next(); }}>Save and continue</button>
          </div>
        )}

        {!portable && step === 3 && (
          <div className="wizard-content">
            <div className="wizard-icon"><ShieldCheck size={26} /></div>
            <h1>Connect when you're ready.</h1>
            <p className="wizard-copy">This machine joins Volcore the first time you start marketplace sharing. Nothing is shared before then.</p>
            <div className="account-option selected">
              <div className="option-icon"><Sparkles size={17} /></div>
              <div><strong>This machine</strong><span>Joins Volcore when you start sharing.</span></div>
              <Check size={18} />
            </div>
            <div className="account-option">
              <div className="option-icon"><Wifi size={17} /></div>
              <div><strong>Website account</strong><span>Optional. Link this machine from Settings to see it on the website.</span></div>
            </div>
            <button className="primary-button full" onClick={next}>Continue</button>
          </div>
        )}

        {step === finalStep && (
          <div className="wizard-content">
            <div className="wizard-icon ready"><Check size={26} /></div>
            <h1>Your host is ready.</h1>
            <p className="wizard-copy">{portable ? "Open Local AI to choose a model for personal inference or swarm volunteering." : "Start sharing whenever you like from the Overview page, or open Local AI for personal inference and swarm volunteering."}</p>
            {!portable && <div className="ready-summary">
              <SummaryRow label="CPU limit" value={`${resources.cpuLimit}%`} />
              <SummaryRow label="RAM for Volcore" value={`${clampedRam} GB`} />
              <SummaryRow label="GPU sharing" value={resources.gpuEnabled ? "On" : "Off"} />
            </div>}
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

function Overview({
  metrics,
  jobs,
  activity,
  state,
  serverConnected,
  quarantined,
  guardPauseReason,
  sharingError,
  localAiActive,
  onStateChange,
  onNavigate,
  onSelectJob,
  hardware,
  earnings,
  salad,
}: {
  metrics: MetricsSnapshot;
  jobs: Job[];
  activity: ActivityEvent[];
  state: SharingState;
  serverConnected: boolean;
  quarantined: boolean;
  guardPauseReason: string | null;
  sharingError: string | null;
  localAiActive: boolean;
  onStateChange: (state: SharingState, message: string) => void;
  onNavigate: (page: Page) => void;
  onSelectJob: (job: Job) => void;
  hardware: HardwareSnapshot;
  earnings: EarningsSnapshot;
  salad: SaladStatus | null;
}) {
  const runningJobs = jobs.filter((job) => job.status === "running");
  const recentEvents = activity.slice(0, 6);
  const headline = localAiActive
    ? "Local AI is active"
    : quarantined
      ? "Host quarantined"
      : guardPauseReason
        ? "Accepting paused"
        : state === "paused"
          ? "Sharing is paused"
          : state === "working"
            ? (serverConnected ? "Sharing is on" : "Connecting to Volcore…")
            : isPortableDesktop() ? "Ready for Local AI" : "Ready to share";
  const blurb = localAiActive
    ? "Local AI is currently using your GPU. Open Local AI to chat, switch between personal inference and swarm volunteering, or stop it."
    : quarantined
      ? "This machine is quarantined by Volcore and cannot accept new jobs until cleared."
      : guardPauseReason
        ? guardPauseReason
        : state === "paused"
          ? "New jobs are blocked until you resume."
          : state === "working"
            ? (serverConnected ? "Your spare capacity is accepting jobs from the network." : "Reconnecting to the Volcore coordination server…")
            : isPortableDesktop()
              ? "Run models privately or volunteer GPU time to the Volcore swarm."
              : "Start sharing to earn on the marketplace, or open Local AI for personal inference and swarm volunteering.";
  const panelTone = localAiActive ? "local-ai" : guardPauseReason ? "paused" : state;

  return (
    <div className={isPortableDesktop() ? "overview-page portable-overview" : "overview-page"}>
      <PageHeader title="Overview" />

      <div className="hero-row">
        <section className={`status-panel ${panelTone}`}>
          <div className="status-main">
            <div>
              <h2>{headline}</h2>
              <p>{blurb}</p>
            </div>
            {localAiActive || isPortableDesktop()
              ? <button className="primary-button" onClick={() => onNavigate("local-ai")}><Sparkles size={15} /> Open Local AI</button>
              : <StateButton state={state} onStateChange={onStateChange} />}
          </div>
          {sharingError && <p role="alert" className="warning-note"><AlertTriangle size={15} /> {sharingError}</p>}
          {salad && (salad.saladRunning || salad.phase === "paused-for-job" || salad.phase === "error") && (
            <div className="status-hardware" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", marginTop: "8px" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                <Zap size={13} />
                Salad: <strong>{saladBadge(salad)}</strong>
                {salad.saladRunning ? " · Salad app is running" : salad.phase === "paused-for-job" ? " · Paused for Volcore job" : ` · ${salad.message}`}
              </span>
              <button className="text-button" type="button" onClick={() => onNavigate("settings")}>Settings</button>
            </div>
          )}
          <p className="status-hardware">{hardware.cpuName} <span>/</span> {hardware.gpuName}</p>
        </section>

        {!isPortableDesktop() && <section className="earnings-highlight">
          <span className="card-label">Earned today</span>
          <strong className="card-value">{formatCurrency(earnings.today)}</strong>
          <MiniChart values={earnings.chart} />
          <div className="earnings-foot">
            <span>This week <strong>{formatCurrency(earnings.week)}</strong></span>
            <button className="text-button" onClick={() => onNavigate("earnings")}>Details</button>
          </div>
        </section>}
      </div>

      <div className="section-heading">
        <h2>Utilization</h2>
        <span className="muted-note">{isNativeShell() ? "Live hardware" : "Desktop app required"}</span>
      </div>
      <div className="metric-grid">
        <MetricCard label="CPU" icon={<Cpu size={16} />} total={metrics.cpuTotal} share={metrics.cpuVolcore} />
        <MetricCard label="Memory" icon={<MemoryStick size={16} />} total={metrics.ramTotal} share={metrics.ramVolcore} />
        <MetricCard label="GPU" icon={<MonitorCog size={16} />} total={metrics.gpuTotal} share={metrics.gpuVolcore} />
        <MetricCard label="GPU memory" icon={<Gauge size={16} />} total={metrics.gpuMemory} share={null} />
      </div>

      <div className="overview-bottom">
        {!isPortableDesktop() && <section className="panel jobs-panel">
          <div className="section-heading compact">
            <h2>Active jobs</h2>
            <button className="text-button" onClick={() => onNavigate("jobs")}>All jobs</button>
          </div>
          {runningJobs.length === 0
            ? <EmptyState icon={<Check size={19} />} title="No active jobs" text={state === "working" ? "Waiting for the next workload." : state === "paused" ? "Resume sharing to accept new workloads." : "Start sharing to accept the next workload."} />
            : <div className="job-list">{runningJobs.map((job) => <JobRow key={job.id} job={job} onClick={() => onSelectJob(job)} />)}</div>}
        </section>}

        <section className="panel jobs-panel">
          <div className="section-heading compact">
            <h2>Recent activity</h2>
            <span className="muted-note">{activity.length} {activity.length === 1 ? "event" : "events"}</span>
          </div>
          {recentEvents.length === 0
            ? <EmptyState icon={<Activity size={19} />} title="No recent events" text="Sharing, job, and settings updates appear here." />
            : (
              <div className="overview-activity-list">
                {recentEvents.map((event) => (
                  <div className="overview-activity-item" key={event.id}>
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
        </section>
      </div>
    </div>
  );
}

function StateButton({ state, onStateChange }: { state: SharingState; onStateChange: (state: SharingState, message: string) => void }) {
  if (state === "working") return <button className="secondary-button" onClick={() => onStateChange("paused", "Sharing paused")}><Pause size={15} /> Pause</button>;
  if (state === "paused") return <button className="primary-button" onClick={() => onStateChange("working", "Sharing resumed")}><Play size={15} /> Resume sharing</button>;
  return <button className="primary-button" onClick={() => onStateChange("working", "Sharing started")}><Play size={15} /> Start sharing</button>;
}

function MiniChart({ values }: { values: number[] }) {
  if (values.length === 0) {
    return <div className="mini-chart-empty" aria-label="Earnings trend">No settled earnings yet</div>;
  }
  return <div className="mini-chart" aria-label="Earnings trend">{values.map((value, index) => <span key={`${value}-${index}`} style={{ height: `${value}%` }} />)}</div>;
}

function MetricCard({ label, icon, total, share }: { label: string; icon: React.ReactNode; total: number | null; share: number | null }) {
  const clamped = total === null ? 0 : Math.max(0, Math.min(100, total));
  return (
    <div className="metric-card">
      <div className="metric-header"><span className="metric-icon">{icon}</span>{label}</div>
      {total === null ? <div className="unavailable-value">Unavailable</div> : (
        <>
          <div className="metric-value">{fmt1(total)}%</div>
          <div className="metric-bar"><span style={{ width: `${clamped}%` }} /></div>
          {share !== null && <div className="metric-detail">Volcore <strong>{fmt1(share)}%</strong></div>}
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

function Resources({ resources, hardware, metrics, onSave }: { resources: ResourceConfig; hardware: HardwareSnapshot; metrics: MetricsSnapshot; onSave: (resources: ResourceConfig) => void }) {
  const [draft, setDraft] = useState(resources);
  useEffect(() => { setDraft(resources); }, [resources]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(resources);
  const ramMax = Math.max(2, Math.floor(hardware.ramTotalGb - 2));
  const ramValue = Math.min(draft.ramLimitGb, ramMax);
  const scratchMb = Math.min(65536, Math.floor(ramValue * 1024 * 0.25));
  const gpuDetail = hardware.gpuName === "No GPU detected" ? "No NVIDIA GPU detected" : `${hardware.gpuName}, ${hardware.gpuMemoryGb ? `${hardware.gpuMemoryGb} GB` : "VRAM N/A"}`;

  return (
    <div className="resources-page">
      <PageHeader
        title="Resources"
        text="Limit how much of this device Volcore may use. Changes apply to the next job."
        action={<SaveAction dirty={dirty} onSave={() => onSave({ ...draft, ramLimitGb: ramValue })} label="Apply changes" />}
      />
      <div className="card-grid">
        <section className="panel settings-panel">
          <PanelTitle icon={<Cpu size={16} />} title="CPU" detail={`${hardware.cpuName}, ${hardware.cpuCores} cores`} />
          <RangeField label="Maximum CPU share" value={draft.cpuLimit} min={10} max={90} suffix="%" onChange={(value) => setDraft({ ...draft, cpuLimit: value })} />
          <p className="info-line">Now using <strong>{fmt1(metrics.cpuTotal)}%</strong> total, <strong>{fmt1(metrics.cpuVolcore)}%</strong> for Volcore</p>
        </section>
        <section className="panel settings-panel">
          <PanelTitle icon={<MemoryStick size={16} />} title="Memory" detail={`${fmt1(hardware.ramTotalGb)} GB total`} />
          <RangeField label="Maximum RAM" value={ramValue} min={2} max={ramMax} suffix=" GB" disabled={hardware.ramTotalGb <= 2} onChange={(value) => setDraft({ ...draft, ramLimitGb: value })} />
          <p className="info-line">Now using <strong>{fmt1(metrics.ramTotal)}%</strong> total, <strong>{fmt1(metrics.ramVolcore)}%</strong> for Volcore</p>
        </section>
        <section className="panel settings-panel">
          <PanelTitle icon={<MonitorCog size={16} />} title="GPU" detail={gpuDetail} />
          <Toggle label="Share GPU" description="Allow GPU workloads on this adapter." value={draft.gpuEnabled} onChange={(value) => setDraft({ ...draft, gpuEnabled: value })} />
          <p className="info-line">Temperature <strong>{metrics.gpuTemp === null ? "unavailable" : `${fmt1(metrics.gpuTemp)}°C`}</strong>, limit <strong>{draft.maxGpuTemp}°C</strong></p>
        </section>
        <section className="panel settings-panel">
          <PanelTitle icon={<HardDrive size={16} />} title="Storage" detail={`${Math.round(hardware.storageTotalGb)} GB total`} />
          <div className="diagnostic-row"><span>Disk used</span><strong>{fmt1(metrics.disk)}%</strong></div>
          <div className="diagnostic-row"><span>Job scratch budget (in RAM)</span><strong>{fmt1(scratchMb / 1024)} GB</strong></div>
          <p className="info-line">Job scratch runs in VM memory (25% of your RAM limit), and app data stays separate from your personal files.</p>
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

function RangeField({ label, value, min, max, suffix, disabled, onChange }: { label: string; value: number; min: number; max: number; suffix: string; disabled?: boolean; onChange: (value: number) => void }) {
  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;
  return (
    <label className="range-field">
      <span className="field-label"><span>{label}</span><b>{fmt1(value)}{suffix}</b></span>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        disabled={disabled}
        style={{ "--pct": `${pct}%` } as React.CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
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
      <PageHeader title="Jobs" text="Marketplace jobs arrive from the Volcore network and run in an isolated sandbox on this machine." />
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

function Earnings({
  resources,
  earnings,
  transactions,
  payout,
  serverConnected,
  onRateChange,
}: {
  resources: ResourceConfig;
  earnings: EarningsSnapshot;
  transactions: EarningTransaction[];
  payout: PayoutInfo | null;
  serverConnected: boolean;
  onRateChange: (rate: number) => void;
}) {
  const net = estimateNet(earnings.today, 310, 8, resources.electricityRate);
  const [rateText, setRateText] = useState(String(resources.electricityRate));
  useEffect(() => { setRateText(String(resources.electricityRate)); }, [resources.electricityRate]);

  return (
    <div className="earnings-page">
      <PageHeader title="Earnings" text="Marketplace earnings are recorded per completed job. They count as paid only once a payout is sent." />
      <div className="earnings-cards">
        <EarningCard label="Today" value={earnings.today} />
        <EarningCard label="This week" value={earnings.week} />
        <EarningCard label="This month" value={earnings.month} />
        <EarningCard label="Lifetime" value={earnings.lifetime} />
      </div>
      <div className="earnings-columns">
        <section className="panel chart-panel">
          <div className="section-heading compact"><h2>Pending payout</h2></div>
          <div className="net-value">{formatCurrency(earnings.pending)}<small>unpaid balance</small></div>
          <MiniChart values={earnings.chart} />
          <p className="muted-note">Earnings settle per completed marketplace job and batch monthly at $25.00 minimum.</p>
        </section>
        <section className="panel net-panel">
          <div className="section-heading compact"><h2>Net after power (estimate)</h2></div>
          <div className="net-value">{formatCurrency(net)}<small>today</small></div>
          <div className="net-breakdown">
            <SummaryRow label="Earnings" value={formatCurrency(earnings.today)} />
            <SummaryRow label="Electricity" value={`− ${formatCurrency(Math.max(0, earnings.today - net))}`} />
            <div className="summary-row rate-row">
              <label htmlFor="electricity-rate">Rate ($ / kWh)</label>
              <input
                id="electricity-rate"
                className="text-input rate-input"
                type="number"
                min={0}
                max={5}
                step={0.01}
                value={rateText}
                onChange={(event) => {
                  setRateText(event.target.value);
                  const parsed = Number.parseFloat(event.target.value);
                  if (Number.isFinite(parsed) && parsed >= 0) onRateChange(parsed);
                }}
              />
            </div>
          </div>
          <p className="muted-note"><CircleHelp size={14} /> Estimate assumes 310 W for 8 hours.</p>
        </section>
      </div>
      <section className="panel transactions-panel">
        <div className="section-heading compact"><h2>Recent transactions</h2></div>
        {transactions.length === 0
          ? <p className="settings-note">{serverConnected ? "No earnings yet. Completed marketplace jobs appear here." : "Start sharing to load your earnings history from Volcore."}</p>
          : transactions.map((t) => (
            <div className="transaction-row" key={t.id}>
              <span><strong>{t.description}</strong></span>
              <b>+ {formatCurrency(t.amount)}</b>
              {t.status === "finalized" ? <StatusLabel status="completed" /> : <span className="status-label queued"><span className="status-dot" />Pending</span>}
            </div>
          ))}
      </section>
      <section className="panel transactions-panel">
        <div className="section-heading compact"><h2>Payout account</h2></div>
        <p className="settings-note">
          {payout?.message ?? (serverConnected ? "Checking payout account…" : "Start sharing to check or configure your Stripe payout account.")}
        </p>
        {payout?.actionUrl && <PayoutLink url={payout.actionUrl} />}
      </section>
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

/* ---------- Settings ---------- */

function Settings({
  preferences,
  onSave,
  onResetSetup,
  hardwareCheck,
  onReverifyHardware,
  verifyingHardware,
  hardware,
  serverConnected,
  quarantined,
  salad,
  onSaladToggle,
  activeRuleId,
  onAutomationChange,
  onShortcutsChange,
}: {
  preferences: PersistedPreferences;
  onSave: (next: PersistedPreferences) => void;
  onResetSetup: () => void;
  hardwareCheck: HardwareCheck | null;
  onReverifyHardware: () => void;
  verifyingHardware: boolean;
  hardware: HardwareSnapshot;
  serverConnected: boolean;
  quarantined: boolean;
  salad: SaladStatus | null;
  onSaladToggle: (enabled: boolean) => void;
  activeRuleId: string | null;
  onAutomationChange: (rules: AutomationRule[]) => void;
  onShortcutsChange: (shortcuts: ShortcutMap) => void;
}) {
  const [draft, setDraft] = useState(preferences);
  useEffect(() => { setDraft(preferences); }, [preferences]);
  const dirty = draft.startSharingOnLaunch !== preferences.startSharingOnLaunch || JSON.stringify(draft.resources) !== JSON.stringify(preferences.resources);
  const hardwareLabel = !isNativeShell() ? "Desktop only" : !hardwareCheck ? "Checking…" : hardwareCheck.status === "verified" ? "Verified" : hardwareCheck.status === "changed" ? "Changed" : "Unavailable";
  const setResource = (patch: Partial<ResourceConfig>) => setDraft({ ...draft, resources: { ...draft.resources, ...patch } });
  const cfgErr = serverConfigError();

  return (
    <div className="settings-page">
      <PageHeader title="Settings" action={<SaveAction dirty={dirty} onSave={() => onSave(draft)} label="Save settings" />} />

      <div className="settings-sections">
        {!isPortableDesktop() && <div className="settings-group">
          <h2 className="settings-group-title">General & Safety</h2>
          <div className="card-grid equal-grid">
            <section className="panel settings-panel">
              <PanelTitle icon={<Power size={16} />} title="General" />
              <Toggle label="Start sharing when the app opens" description="Starts marketplace sharing once the hardware check has passed." value={draft.startSharingOnLaunch} onChange={(value) => setDraft({ ...draft, startSharingOnLaunch: value })} />
              <Toggle label="Pause during fullscreen apps" description="Best effort, e.g. while gaming." value={draft.resources.pauseOnFullscreen} onChange={(value) => setResource({ pauseOnFullscreen: value })} />
              <div className="panel-actions">
                <button className="outline-button" type="button" onClick={onResetSetup}>Re-run setup wizard</button>
              </div>
            </section>

            <section className="panel settings-panel">
              <PanelTitle icon={<Thermometer size={16} />} title="Temperature limits" />
              <RangeField label="Max GPU temperature" value={draft.resources.maxGpuTemp} min={65} max={90} suffix="°C" onChange={(value) => setResource({ maxGpuTemp: value })} />
              <RangeField label="Max CPU temperature" value={draft.resources.maxCpuTemp} min={70} max={100} suffix="°C" onChange={(value) => setResource({ maxCpuTemp: value })} />
              <p className="info-line">New jobs stop at the limit and resume 5°C below it.</p>
            </section>
          </div>
        </div>}

        <div className="settings-group">
          <h2 className="settings-group-title">Shortcuts & Automation</h2>
          <div className="card-grid equal-grid">
            <ShortcutsPanel shortcuts={preferences.shortcuts ?? DEFAULT_SHORTCUTS} onChange={onShortcutsChange} />
            <AutomationPanel rules={preferences.automation} activeRuleId={activeRuleId} onChange={onAutomationChange} />
          </div>
        </div>

        {!isPortableDesktop() && <div className="settings-group">
          <h2 className="settings-group-title">Execution & Backup</h2>
          <div className="card-grid equal-grid">
            <SandboxPanel />
            <SaladPanel status={salad} enabled={preferences.saladBackup} onToggle={onSaladToggle} />
          </div>
        </div>}

        <div className="settings-group">
          <h2 className="settings-group-title">System & Account</h2>
          <div className="card-grid equal-grid">
            <section className="panel settings-panel">
              <PanelTitle icon={<ShieldCheck size={16} />} title="Hardware" detail={hardwareLabel} />
              <div className="diagnostic-row"><span>CPU</span><strong>{hardware.cpuName}, {hardware.cpuCores} cores</strong></div>
              <div className="diagnostic-row"><span>RAM</span><strong>{fmt1(hardware.ramTotalGb)} GB</strong></div>
              <div className="diagnostic-row"><span>GPU</span><strong>{hardware.gpuName}, {hardware.gpuMemoryGb ? `${fmt1(hardware.gpuMemoryGb)} GB` : "N/A"}</strong></div>
              {!isNativeShell() && <p className="settings-note">Hardware verification runs inside the Volcore Host desktop app.</p>}
              {isNativeShell() && hardwareCheck && hardwareCheck.status !== "verified" && <p className="warning-note"><AlertTriangle size={15} /> {sharingBlockReason(hardwareCheck)}</p>}
              <div className="panel-actions">
                <button className="outline-button" onClick={onReverifyHardware} disabled={verifyingHardware || !isNativeShell()}>
                  <RefreshCw size={14} className={verifyingHardware ? "spin" : ""} /> {verifyingHardware ? "Verifying…" : "Re-verify hardware"}
                </button>
              </div>
            </section>

            {isPortableDesktop() ? <section className="panel settings-panel">
              <PanelTitle icon={<Power size={16} />} title="General" />
              <p className="settings-note">Paid marketplace jobs and Salad backup require Windows.</p>
              <div className="panel-actions">
                <button className="outline-button" type="button" onClick={onResetSetup}>Re-run setup wizard</button>
              </div>
            </section> : <>
            <section className="panel settings-panel">
              <PanelTitle icon={<Wifi size={16} />} title="Connection" detail={quarantined ? "Quarantined" : serverConnected ? "Online" : "Offline"} />
              {quarantined && <p className="warning-note"><AlertTriangle size={15} /> This machine is quarantined by Volcore due to a sandbox integrity or tamper event. Reset the sandbox and contact support to clear quarantine.</p>}
              {cfgErr && <p className="warning-note"><AlertTriangle size={15} /> {cfgErr}</p>}
              <p className="settings-note">{serverConnected ? "Connected to the Volcore network." : "Not connected. Start sharing to connect this machine to Volcore."}</p>
            </section>

            <LinkPanel serverConnected={serverConnected} />
            <InvitePanel serverConnected={serverConnected} />
            </>}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Keyboard shortcuts panel in Settings: click any binding to record a new key combination. */
function ShortcutsPanel({ shortcuts, onChange }: { shortcuts: ShortcutMap; onChange: (next: ShortcutMap) => void }) {
  const [recording, setRecording] = useState<ShortcutAction | null>(null);

  useEffect(() => {
    if (!recording) {
      delete document.body.dataset.recordingShortcut;
      return undefined;
    }
    document.body.dataset.recordingShortcut = "true";
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        setRecording(null);
        return;
      }
      if (event.key === "Backspace" || event.key === "Delete") {
        onChange({ ...shortcuts, [recording]: "" });
        setRecording(null);
        return;
      }
      const combo = comboFromEvent(event);
      if (combo) {
        onChange({ ...shortcuts, [recording]: combo });
        setRecording(null);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      delete document.body.dataset.recordingShortcut;
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [recording, shortcuts, onChange]);

  return (
    <section className="panel settings-panel">
      <PanelTitle icon={<Keyboard size={16} />} title="Keyboard shortcuts" detail="Click to rebind" />
      <p className="settings-note">Click a binding and press a new key combination. Backspace clears the binding and Esc cancels.</p>
      <div className="shortcut-list">
        {SHORTCUT_LABELS.filter(({ action }) => !isPortableDesktop() || action !== "toggleSharing").map(({ action, label, description }) => (
          <div className="shortcut-row" key={action}>
            <span>
              <strong>{label}</strong>
              <small>{description}</small>
            </span>
            <button
              type="button"
              className={`shortcut-key-btn ${recording === action ? "recording" : ""}`}
              onClick={() => setRecording(recording === action ? null : action)}
            >
              {recording === action ? "Press keys…" : shortcuts[action] || "Unbound"}
            </button>
          </div>
        ))}
      </div>
      <div className="panel-actions">
        <button type="button" className="outline-button" onClick={() => { setRecording(null); onChange(DEFAULT_SHORTCUTS); }}>
          Reset defaults
        </button>
      </div>
    </section>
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
  const native = isNativeShell();
  const problem = native && report ? sandboxProblem(report) : null;
  const canInstall = native && report && !report.installed && !report.error;
  const needsReset = native && report && report.installed && (report.tamperEvents > 0 || !report.healthy);

  return (
    <section className="panel settings-panel">
      <PanelTitle icon={<ShieldCheck size={16} />} title="Job sandbox" detail={!report ? "Checking…" : !native ? "Desktop only" : problem ? "Needs attention" : "Protected"} />
      <p className="settings-note">Jobs run in a separate Linux VM with no access to your files, other programs, or home network.</p>
      <div className="diagnostic-row"><span>WSL</span><strong>{report?.wslVersion ?? "Not detected"}</strong></div>
      <div className="diagnostic-row"><span>GPU passthrough</span><strong>{report?.gpu ? "Available" : "Off"}</strong></div>
      {!native && <p className="settings-note">Sandbox checks run inside the Volcore Host desktop app.</p>}
      {(problem || error) && <p className="warning-note"><AlertTriangle size={15} /> {error ?? problem}</p>}
      <div className="panel-actions">
        {canInstall && <button className="primary-button" disabled={busy} onClick={() => run(installSandbox)}>{busy ? "Installing…" : "Install sandbox"}</button>}
        {needsReset && <button className="outline-button" disabled={busy} onClick={() => run(resetSandbox)}><RefreshCw size={14} /> {busy ? "Resetting…" : "Reset sandbox"}</button>}
        <button className="outline-button" disabled={busy || !native} onClick={() => void refresh()}><RefreshCw size={14} /> Re-check</button>
      </div>
    </section>
  );
}

/* ---------- Shared ---------- */

function EmptyState({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return <div className="empty-state"><span className="empty-icon">{icon}</span><strong>{title}</strong><p>{text}</p></div>;
}

function JobModal({ job, onCancel, onClose }: { job: Job; onCancel: (jobId: string) => Promise<void>; onClose: () => void }) {
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const handleCancel = async () => {
    setCancelling(true);
    setCancelError(null);
    try {
      await onCancel(job.id);
    } catch (error) {
      setCancelError(error instanceof Error ? error.message : String(error));
    } finally {
      setCancelling(false);
    }
  };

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
          <SummaryRow label="Max payout" value={formatCurrency(job.earnings)} />
        </div>
        {cancelError && <p className="warning-note"><AlertTriangle size={15} /> {cancelError}</p>}
        {job.status === "running" && (
          <div className="panel-actions">
            <button className="outline-button" disabled={cancelling} onClick={() => void handleCancel()}>
              <Square size={14} /> {cancelling ? "Stopping…" : "Cancel job"}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

export default App;
