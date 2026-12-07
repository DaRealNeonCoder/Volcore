import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ArrowLeftRight, Check, Copy, Play, RefreshCw, Send, Square, Trash2 } from "lucide-react";
import catalog from "./local-ai-models.json";
import { volcoreSiteUrl } from "./services/config";
import { detectHardware } from "./services/hardware";
import {
  clearInferenceOffer,
  connectForInference,
  onInferenceActivity,
  type InferenceActivity,
} from "./services/providerClient";
import {
  defaultInferenceProfile,
  formatBytes,
  formatMib,
  placementLabels,
  type CacheStatus,
  type DriveHealth,
  type FlashAttnMode,
  type HostResources,
  type InferencePlan,
  type InferenceProfile,
  type KvPlacement,
  type KvType,
  type LazyMode,
  type LoadMode,
  type MeasuredAllocation,
  type PlacementMode,
  type ReadProbeResult,
  type RuntimeCapabilities,
} from "./services/localAiPlan";
import {
  fits,
  hubCacheName,
  normalizeRepoInput,
  recommendFile,
  requiredMiB,
  validRepo,
  type HubFile,
  type Source,
} from "./services/localAiSource";

type Device = { id: string; name: string; freeMib: number; totalMib: number };
type RuntimeOrigin = "bundled" | "appManaged" | "systemPath";
type RuntimeInfo = {
  installed: boolean;
  source: RuntimeOrigin | null;
  canInstall: boolean;
  installing: boolean;
  message: string;
  error: string | null;
  downloadLabel: string | null;
  downloadBytes: number | null;
};
type Inventory = {
  devices: Device[];
  installed: string[];
  partial: string[];
  error: string | null;
  runtime?: RuntimeInfo;
  capabilities?: RuntimeCapabilities | null;
  resources?: HostResources;
};
type Mode = "volunteer" | "inference" | "marketplace";
type Status = {
  active: boolean;
  message: string;
  mode?: Mode | null;
  ready?: boolean;
  endpoint?: string | null;
  runtime?: RuntimeInfo;
  effectivePlan?: InferencePlan | null;
  measuredAllocation?: MeasuredAllocation | null;
};
type Lookup = { repo: string; revision: string; files: HubFile[] };
type LocalFile = { name: string; path: string; bytes: number };
type Tab = "standard" | "hub" | "local";
type ChatMessage = { id: string; role: "user" | "assistant"; content: string; tokens?: number; streaming?: boolean };
type ChatResponse = { content: string; finishReason?: string | null; promptTokens?: number | null; completionTokens?: number | null };
type ChatDeltaEvent = { requestId: string; delta: string };

const modes: Record<Mode, string> = {
  volunteer: "Volunteer for swarm",
  inference: "Personal inference",
  marketplace: "Offer on marketplace",
};
const tabs: Record<Tab, string> = { standard: "Standard", hub: "Hugging Face", local: "Local file" };
const runtimeOrigins: Record<RuntimeOrigin, string> = {
  bundled: "bundled",
  appManaged: "managed",
  systemPath: "system PATH",
};
const site = volcoreSiteUrl;
const siteHost = site.replace(/^https?:\/\//, "");
const runtimeUrl = "https://github.com/ggml-org/llama.cpp/releases/tag/b12655";
const gib = (mib: number) => (mib / 1024).toFixed(1);
const gb = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;

async function waitUntilStopped(timeoutMs = 15_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const current = await invoke<Status>("local_ai_status");
    if (!current.active) return true;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  return false;
}

export type LocalAiShortcutRequest = { mode: Mode; seq: number };

/** `onManualChange` runs after the owner starts or stops local AI, so a schedule stops managing it. */
export function LocalAI({
  sharing,
  onManualChange,
  shortcutRequest,
}: {
  sharing: boolean;
  onManualChange: () => void;
  shortcutRequest?: LocalAiShortcutRequest | null;
}) {
  const [mode, setMode] = useState<Mode>("volunteer");
  const [portText, setPortText] = useState("11435");
  const [tab, setTab] = useState<Tab>("standard");
  const [inventory, setInventory] = useState<Inventory | null>(null);
  const [deviceId, setDevice] = useState("");
  const [modelId, setModel] = useState("");
  const [quant, setQuant] = useState("Q4_K_M");
  const [repoText, setRepoText] = useState("");
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [hubPath, setHubPath] = useState("");
  const [pathText, setPathText] = useState("");
  const [local, setLocal] = useState<LocalFile | null>(null);
  const [status, setStatus] = useState<Status>({ active: false, message: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [switchingMode, setSwitchingMode] = useState<Mode | null>(null);
  const [checking, setChecking] = useState(false);
  const [revision, reload] = useState(0);
  const [systemPrompt, setSystemPrompt] = useState("");
  const [showSystemPrompt, setShowSystemPrompt] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [promptText, setPromptText] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [profile, setProfile] = useState<InferenceProfile>(defaultInferenceProfile);
  const [plan, setPlan] = useState<InferencePlan | null>(null);
  const [probeResult, setProbeResult] = useState<ReadProbeResult | null>(null);
  const [probingSsd, setProbingSsd] = useState(false);
  const [driveHealth, setDriveHealth] = useState<DriveHealth | null>(null);
  const [cacheStatus, setCacheStatus] = useState<CacheStatus | null>(null);
  const [inputRateText, setInputRateText] = useState("0.15");
  const [outputRateText, setOutputRateText] = useState("0.60");
  const [marketModelIdText, setMarketModelIdText] = useState("");
  const [marketActivity, setMarketActivity] = useState<InferenceActivity>({ connected: false, served: 0, active: 0, lastError: null });
  const [marketError, setMarketError] = useState("");
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const activeRequestIdRef = useRef<string | null>(null);
  const handledShortcutSeqRef = useRef<number>(0);

  useEffect(() => onInferenceActivity(setMarketActivity), []);

  useEffect(() => {
    if (!isTauri()) return;
    let mounted = true;
    invoke<InferenceProfile>("local_ai_get_profile")
      .then(p => { if (mounted) setProfile(p); })
      .catch(() => {});
    invoke<DriveHealth>("local_ai_drive_health")
      .then(h => { if (mounted) setDriveHealth(h); })
      .catch(() => {});
    invoke<CacheStatus>("local_ai_cache_status")
      .then(c => { if (mounted) setCacheStatus(c); })
      .catch(() => {});
    return () => { mounted = false; };
  }, [revision]);

  useEffect(() => {
    if (!isTauri()) return;
    let mounted = true;
    invoke<Inventory>("local_ai_inventory").then(data => {
      if (mounted) setInventory(data);
    }).catch(e => { if (mounted) setError(String(e)); });
    return () => { mounted = false; };
  }, [revision]);

  useEffect(() => {
    if (!isTauri()) return;
    let mounted = true;
    let timer: ReturnType<typeof setTimeout>;
    let wasActive = false;
    let wasInstalling = false;
    async function poll() {
      try {
        const current = await invoke<Status>("local_ai_status");
        if (!mounted) return;
        setStatus(current);
        if (current.active && current.mode && !switchingMode) setMode(current.mode);
        const installing = Boolean(current.runtime?.installing);
        if ((wasActive && !current.active) || (wasInstalling && !installing)) reload(n => n + 1);
        wasActive = current.active;
        wasInstalling = installing;
      } catch (e) { if (mounted) setError(String(e)); }
      if (mounted) timer = setTimeout(poll, 1000);
    }
    void poll();
    return () => { mounted = false; clearTimeout(timer); };
  }, [switchingMode]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<ChatDeltaEvent>("local-ai-chat-delta", event => {
      const { requestId, delta } = event.payload;
      if (!delta || activeRequestIdRef.current !== requestId) return;
      setMessages(prev => prev.map(m => (m.id === requestId ? { ...m, content: m.content + delta } : m)));
    }).then(stop => {
      if (disposed) stop();
      else unlisten = stop;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  const devices = inventory?.devices ?? [];
  const device = devices.find(d => d.id === deviceId) ?? [...devices].sort((a, b) => b.freeMib - a.freeMib)[0];
  const freeMib = device?.freeMib ?? 0;
  const recommended = catalog.filter(m => fits(m.variants[0].bytes, freeMib)).at(-1);
  const model = catalog.find(m => m.name === modelId) ?? recommended ?? catalog[0];
  const variant = model.variants.find(v => v.quant === quant) ?? model.variants[0];
  const hubFile = lookup ? (lookup.files.find(f => f.path === hubPath) ?? recommendFile(lookup.files, freeMib)) : undefined;

  const source: Source | null = tab === "standard" ? { kind: "standard", model: model.name, quant: variant.quant }
    : tab === "hub" && lookup && hubFile ? { kind: "hub", repo: lookup.repo, revision: lookup.revision, file: hubFile.path, sha256: hubFile.sha256 }
    : tab === "local" && local ? { kind: "local", path: local.path }
    : null;
  const bytes = tab === "standard" ? variant.bytes
    : tab === "hub" ? (hubFile?.bytes ?? 0)
    : (local?.bytes ?? 0);
  const cacheFile = tab === "standard" ? variant.file
    : tab === "hub" && hubFile ? hubCacheName(hubFile.sha256)
    : null;
  const installed = cacheFile !== null && !!inventory?.installed.includes(cacheFile);
  const partial = cacheFile !== null && !!inventory?.partial.includes(cacheFile);
  const runtime = status.runtime ?? inventory?.runtime;
  const installingRuntime = Boolean(runtime?.installing);
  const locked = busy || checking || status.active || installingRuntime;
  const parsedPort = Number.parseInt(portText.trim(), 10);
  const validPort = Number.isInteger(parsedPort) && parsedPort >= 1024 && parsedPort <= 65535;
  const parsedInputRate = Number.parseFloat(inputRateText.trim());
  const parsedOutputRate = Number.parseFloat(outputRateText.trim());
  const validRates = Number.isFinite(parsedInputRate) && parsedInputRate >= 0.01 && parsedInputRate <= 50
    && Number.isFinite(parsedOutputRate) && parsedOutputRate >= 0.01 && parsedOutputRate <= 50;
  const usesProfile = mode === "inference" || mode === "marketplace";
  const defaultMarketModelId = tab === "standard"
    ? model.name
    : tab === "hub" && lookup
      ? lookup.repo
      : (local?.name.replace(/\.gguf$/i, "") ?? "local-model");
  const effectiveMarketModelId = (marketModelIdText.trim() || defaultMarketModelId).replace(/[^A-Za-z0-9._:/-]/g, "-").slice(0, 128);
  const effectiveQuant = tab === "standard" ? variant.quant : null;
  const needsAck = usesProfile
    && Boolean(plan?.acknowledgementKey && plan?.acknowledgementPrompt)
    && profile.ssd.readProbeAcknowledgedKey !== plan?.acknowledgementKey;
  const blocked = !isTauri() ? undefined
    : !inventory ? undefined
    : installingRuntime ? "Installing the llama.cpp runtime…"
    : runtime && !runtime.installed ? "Install the llama.cpp runtime above to enable Local AI."
    : mode === "volunteer" && !device ? "No GPU is available. Install or reinstall a GPU build of llama.cpp, then refresh."
    : sharing ? "Pause marketplace sharing first. Local AI and sharing take turns on the GPU."
    : mode === "inference" && !validPort ? "Choose a port between 1024 and 65535."
    : mode === "marketplace" && !validRates ? "Set input and output rates between $0.01 and $50.00 per 1M tokens."
    : !source ? undefined
    : mode === "volunteer" && device && !fits(bytes, device.freeMib) ? "This model needs more free GPU memory than this device has. Choose a smaller model or quantization."
    : usesProfile && plan && !plan.feasible ? plan.blockers[0]
    : needsAck ? "Confirm the SSD read-traffic acknowledgement below before starting."
    : undefined;
  const modelCard = tab === "standard" ? `https://huggingface.co/${model.repo}/tree/${model.revision}`
    : tab === "hub" && lookup ? `https://huggingface.co/${lookup.repo}/tree/${lookup.revision}`
    : null;

  const normalizedRepo = normalizeRepoInput(repoText);

  useEffect(() => {
    if (!isTauri() || !source || !usesProfile) {
      setPlan(null);
      return;
    }
    let cancelled = false;
    invoke<InferencePlan>("local_ai_plan", { source, profile, useFitProbe: false })
      .then(p => { if (!cancelled) setPlan(p); })
      .catch(() => { if (!cancelled) setPlan(null); });
    return () => { cancelled = true; };
  }, [usesProfile, source, profile, inventory, revision]);

  // Publish or clear the marketplace model offer whenever Marketplace mode becomes ready or stops.
  useEffect(() => {
    if (!isTauri()) return;
    if (status.active && status.mode === "marketplace" && status.ready) {
      let cancelled = false;
      setMarketError("");
      void detectHardware()
        .then((hw) => {
          if (cancelled) return;
          const ctx = status.effectivePlan?.effectiveCtxSize ?? profile.ctxSize ?? 4096;
          return connectForInference(hw, {
            modelId: effectiveMarketModelId,
            displayName: defaultMarketModelId,
            quant: effectiveQuant,
            contextLength: ctx,
            maxOutputTokens: Math.min(4096, Math.max(512, Math.floor(ctx / 2))),
            maxConcurrent: 1,
            inputPerMillion: parsedInputRate,
            outputPerMillion: parsedOutputRate,
          });
        })
        .catch((err) => {
          if (!cancelled) setMarketError(err instanceof Error ? err.message : String(err));
        });
      return () => {
        cancelled = true;
      };
    }
    clearInferenceOffer();
  }, [
    status.active,
    status.mode,
    status.ready,
    status.effectivePlan?.effectiveCtxSize,
    profile.ctxSize,
    effectiveMarketModelId,
    defaultMarketModelId,
    effectiveQuant,
    parsedInputRate,
    parsedOutputRate,
  ]);

  function updateProfile(updater: (prev: InferenceProfile) => InferenceProfile) {
    setProfile(prev => {
      const next = updater(prev);
      if (isTauri()) {
        void invoke<InferenceProfile>("local_ai_save_profile", { profile: next })
          .then(saved => setProfile(saved))
          .catch(() => {});
      }
      return next;
    });
  }

  async function probeSsdRead() {
    if (!source || !isTauri() || probingSsd) return;
    setProbingSsd(true);
    setProbeResult(null);
    setError("");
    try {
      const res = await invoke<ReadProbeResult>("local_ai_probe_ssd_read", { source });
      setProbeResult(res);
    } catch (e) {
      setError(String(e));
    } finally {
      setProbingSsd(false);
    }
  }

  async function cancelSsdProbe() {
    if (!isTauri()) return;
    await invoke("local_ai_cancel_ssd_probe").catch(() => {});
  }

  async function purgePromptCache() {
    if (!isTauri()) return;
    try {
      await invoke<number>("local_ai_cache_purge");
      setCacheStatus(await invoke<CacheStatus>("local_ai_cache_status"));
    } catch (e) {
      setError(String(e));
    }
  }

  async function lookUp() {
    if (!validRepo(repoText) || locked || !isTauri()) return;
    setChecking(true);
    setError("");
    setLookup(null);
    setHubPath("");
    try {
      setLookup(await invoke<Lookup>("local_ai_hub_lookup", { repo: normalizedRepo }));
    } catch (e) {
      setError(String(e));
    } finally {
      setChecking(false);
    }
  }

  async function checkFile() {
    if (!pathText.trim() || locked || !isTauri()) return;
    setChecking(true);
    setError("");
    setLocal(null);
    try {
      setLocal(await invoke<LocalFile>("local_ai_inspect", { path: pathText.trim() }));
    } catch (e) {
      setError(String(e));
    } finally {
      setChecking(false);
    }
  }

  async function installRuntime() {
    if (installingRuntime || locked || !isTauri()) return;
    setError("");
    try {
      await invoke("local_ai_install_runtime");
      setStatus(await invoke<Status>("local_ai_status"));
    } catch (e) {
      setError(String(e));
    }
  }

  async function startWithMode(targetMode: Mode) {
    if (!source) return;
    await invoke("local_ai_start", {
      site: targetMode === "volunteer" ? site : null,
      device: device?.id ?? "",
      source,
      mode: targetMode,
      port: targetMode === "inference" ? parsedPort : null,
      profile: targetMode === "inference" || targetMode === "marketplace" ? profile : null,
    });
    onManualChange();
    setStatus(await invoke<Status>("local_ai_status"));
  }

  async function switchMode(nextMode: Mode) {
    if (nextMode === mode && status.active) return;
    setError("");
    if (!status.active) {
      setMode(nextMode);
      return;
    }
    if (!isTauri() || !source || busy || chatBusy) return;
    if (nextMode === "inference" && !validPort) {
      setError("Choose a valid local API port between 1024 and 65535.");
      return;
    }
    setBusy(true);
    setSwitchingMode(nextMode);
    setMode(nextMode);
    try {
      await invoke("local_ai_stop");
      const stopped = await waitUntilStopped(15_000);
      if (!stopped) throw new Error("Timed out waiting for the previous Local AI session to release the GPU.");
      await startWithMode(nextMode);
    } catch (e) {
      setError(String(e));
    } finally {
      setSwitchingMode(null);
      setBusy(false);
    }
  }

  async function act(command: "local_ai_start" | "local_ai_stop" | "local_ai_remove") {
    if (command === "local_ai_start" && !source) return;
    setBusy(true);
    setError("");
    try {
      if (command === "local_ai_start") {
        await startWithMode(mode);
      } else if (command === "local_ai_remove") {
        await invoke(command, { source });
        reload(n => n + 1);
      } else {
        await invoke(command);
        onManualChange();
        setStatus(await invoke<Status>("local_ai_status"));
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function sendChat() {
    const text = promptText.trim();
    if (!text || chatBusy || !status.ready) return;
    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: "user", content: text };
    const assistantId = `a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const nextHistory = [...messages, userMsg];
    setMessages([...nextHistory, { id: assistantId, role: "assistant", content: "", streaming: true }]);
    setPromptText("");
    setChatBusy(true);
    setError("");
    activeRequestIdRef.current = assistantId;
    try {
      const payload = [
        ...(systemPrompt.trim() ? [{ role: "system", content: systemPrompt.trim() }] : []),
        ...nextHistory.map(m => ({ role: m.role, content: m.content })),
      ];
      const res = await invoke<ChatResponse>("local_ai_chat", {
        request: { requestId: assistantId, messages: payload, temperature: 0.7, maxTokens: 2048 },
      });
      setMessages(prev => prev.map(m =>
        m.id === assistantId
          ? { ...m, content: res.content, tokens: res.completionTokens ?? undefined, streaming: false }
          : m
      ));
    } catch (e) {
      setMessages(prev => prev.filter(m => m.id !== assistantId && m.id !== userMsg.id));
      setPromptText(text);
      setError(String(e));
    } finally {
      activeRequestIdRef.current = null;
      setChatBusy(false);
    }
  }

  const otherMode: Mode = mode === "inference" ? "volunteer" : "inference";

  // Triggered when the user presses the global shortcut for starting inference or volunteering.
  useEffect(() => {
    if (!shortcutRequest || shortcutRequest.seq === handledShortcutSeqRef.current) return;
    if (!isTauri() || !inventory || busy || checking || installingRuntime) return;
    handledShortcutSeqRef.current = shortcutRequest.seq;
    const targetMode = shortcutRequest.mode;
    setMode(targetMode);
    if (!source || (targetMode === "volunteer" && !device) || sharing) return;
    if (status.active) {
      if (status.mode !== targetMode) void switchMode(targetMode);
      return;
    }
    setBusy(true);
    setError("");
    void startWithMode(targetMode)
      .catch(e => setError(String(e)))
      .finally(() => setBusy(false));
  }, [shortcutRequest, inventory, busy, checking, installingRuntime, source, device, sharing, status.active, status.mode]);

  return (
    <section className="local-ai">
      <header className="page-header">
        <div>
          <h1>Local AI</h1>
          <p>Run a model on your GPU for private chat and OpenAI-compatible inference, or switch directly to volunteering for the {siteHost} swarm.</p>
        </div>
      </header>

      <div className="local-ai-shell">
        <div className="local-ai-card">
          {!isTauri() && <p role="note" className="local-ai-warning">Open the Volcore Host desktop app to inspect your GPU and run local models.</p>}
          {isTauri() && !inventory && !error && <p className="local-ai-hint">Checking llama.cpp and GPU memory…</p>}

          {isTauri() && runtime && !runtime.installed && (
            <div role="note" className="local-ai-warning">
              <p>
                <strong>llama.cpp runtime not installed.</strong>{" "}
                {runtime.canInstall
                  ? `Install the tested GPU runtime (${runtime.downloadLabel ?? "Vulkan"}, ${gb(runtime.downloadBytes ?? 0)}) inside Volcore Host.`
                  : "Install a GPU build of llama.cpp and add llama-server to PATH."}
              </p>
              <div className="local-ai-actions">
                {runtime.canInstall && (
                  <button type="button" className="primary-button" disabled={locked} onClick={() => void installRuntime()}>
                    {installingRuntime ? "Installing runtime…" : "Install llama.cpp runtime"}
                  </button>
                )}
                <a href={runtimeUrl} target="_blank" rel="noreferrer">Manual download ↗</a>
              </div>
              {runtime.message && <p role="status" className="local-ai-status">{runtime.message}</p>}
              {runtime.error && <p role="alert" className="local-ai-error">{runtime.error}</p>}
            </div>
          )}

          {isTauri() && runtime?.installed && inventory?.error && (mode === "volunteer" || devices.length > 0) && (
            <div role="alert" className="local-ai-warning">
              <p>{inventory.error}</p>
              <div className="local-ai-actions">
                {runtime.canInstall && (
                  <button type="button" className="secondary-button" disabled={locked} onClick={() => void installRuntime()}>
                    {runtime.source === "appManaged" ? "Reinstall runtime" : "Install Vulkan runtime"}
                  </button>
                )}
                <a href={runtimeUrl} target="_blank" rel="noreferrer">Download llama.cpp ↗</a>
              </div>
            </div>
          )}

          <div className="local-ai-top">
            <div className="segmented" role="group" aria-label="Local AI mode">
              {(Object.keys(modes) as Mode[]).map(key => (
                <button
                  key={key}
                  type="button"
                  className={mode === key ? "active" : undefined}
                  aria-pressed={mode === key}
                  disabled={busy || checking || installingRuntime || chatBusy}
                  onClick={() => void switchMode(key)}
                >
                  {switchingMode === key ? "Switching…" : modes[key]}
                </button>
              ))}
            </div>

            <div className="source-tabs" role="group" aria-label="Model source">
              {(Object.keys(tabs) as Tab[]).map(key => (
                <button
                  key={key}
                  type="button"
                  className={tab === key ? "active" : undefined}
                  aria-pressed={tab === key}
                  disabled={locked}
                  onClick={() => { setTab(key); setError(""); }}
                >
                  {tabs[key]}
                </button>
              ))}
            </div>
          </div>

          <div className="local-ai-fields">
            <label>GPU
              <select
                disabled={locked || !devices.length || (usesProfile && profile.placement === "cpuOnly")}
                value={usesProfile ? (profile.deviceId ?? device?.id ?? "") : (device?.id ?? "")}
                onChange={e => {
                  const nextDev = e.target.value;
                  setDevice(nextDev);
                  setModel("");
                  if (usesProfile) {
                    updateProfile(p => ({ ...p, deviceId: nextDev || null }));
                  }
                }}
              >
                {!devices.length && <option value="">No GPU available (CPU-only)</option>}
                {devices.map(d => <option key={d.id} value={d.id}>{d.name} · {gib(d.freeMib)} GiB free</option>)}
              </select>
            </label>
            {tab === "standard" && (
              <>
                <label>Model
                  <select value={model.name} disabled={locked} onChange={e => setModel(e.target.value)}>
                    {catalog.map(m => <option key={m.name}>{m.name}</option>)}
                  </select>
                </label>
                <label>Quantization
                  <select value={variant.quant} disabled={locked} onChange={e => setQuant(e.target.value)}>
                    {model.variants.map(v => <option key={v.quant}>{v.quant}</option>)}
                  </select>
                </label>
              </>
            )}
            {usesProfile && (
              <>
                <label>Placement
                  <select
                    value={profile.placement}
                    disabled={locked}
                    onChange={e => updateProfile(p => ({ ...p, placement: e.target.value as PlacementMode }))}
                  >
                    {(Object.keys(placementLabels) as PlacementMode[]).map(k => (
                      <option key={k} value={k}>{placementLabels[k]}</option>
                    ))}
                  </select>
                </label>
                <label>Context (tokens)
                  <select
                    value={profile.ctxSize}
                    disabled={locked}
                    onChange={e => updateProfile(p => ({ ...p, ctxSize: Number(e.target.value) }))}
                  >
                    {[1024, 2048, 4096, 8192, 16384, 32768].map(n => (
                      <option key={n} value={n}>{n.toLocaleString()}</option>
                    ))}
                  </select>
                </label>
                {mode === "inference" && (
                  <label>Local API port
                    <input type="number" min={1024} max={65535} value={portText} disabled={locked} onChange={e => setPortText(e.target.value)} />
                  </label>
                )}
                {mode === "marketplace" && (
                  <>
                    <label>API model ID
                      <input
                        type="text"
                        value={marketModelIdText}
                        placeholder={defaultMarketModelId}
                        disabled={locked}
                        onChange={e => setMarketModelIdText(e.target.value)}
                      />
                    </label>
                    <label>Input ($ / 1M tok)
                      <input
                        type="number"
                        min={0.01}
                        max={50}
                        step={0.01}
                        value={inputRateText}
                        disabled={locked}
                        onChange={e => setInputRateText(e.target.value)}
                      />
                    </label>
                    <label>Output ($ / 1M tok)
                      <input
                        type="number"
                        min={0.01}
                        max={50}
                        step={0.01}
                        value={outputRateText}
                        disabled={locked}
                        onChange={e => setOutputRateText(e.target.value)}
                      />
                    </label>
                  </>
                )}
              </>
            )}
          </div>

          {tab === "hub" && (
            <>
              <div className="local-ai-row">
                <label>Hugging Face repository
                  <input
                    type="text"
                    value={repoText}
                    placeholder="owner/model-GGUF or huggingface.co URL"
                    spellCheck={false}
                    autoComplete="off"
                    disabled={locked}
                    onChange={e => {
                      const value = e.target.value;
                      setRepoText(value);
                      if (lookup && normalizeRepoInput(value) !== lookup.repo) {
                        setLookup(null);
                        setHubPath("");
                      }
                    }}
                    onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void lookUp(); } }}
                  />
                </label>
                <button className="secondary-button" type="button" disabled={locked || !isTauri() || !validRepo(repoText)} onClick={() => void lookUp()}>
                  {checking ? "Looking up…" : "Look up"}
                </button>
              </div>
              {lookup && (
                <div className="local-ai-fields">
                  <label className="local-ai-wide">GGUF file (commit {lookup.revision.slice(0, 10)})
                    <select value={hubFile?.path ?? ""} disabled={locked} onChange={e => setHubPath(e.target.value)}>
                      {lookup.files.map(f => (
                        <option key={f.path} value={f.path}>
                          {f.path} · {gb(f.bytes)}{mode === "volunteer" && device && !fits(f.bytes, device.freeMib) ? " · too large" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
            </>
          )}

          {tab === "local" && (
            <div className="local-ai-row">
              <label>Path to .gguf file
                <input
                  type="text"
                  value={pathText}
                  placeholder="C:\Models\model.Q4_K_M.gguf"
                  spellCheck={false}
                  autoComplete="off"
                  disabled={locked}
                  onChange={e => {
                    const value = e.target.value;
                    setPathText(value);
                    if (local && value.trim() !== local.path) setLocal(null);
                  }}
                  onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void checkFile(); } }}
                />
              </label>
              <button className="secondary-button" type="button" disabled={locked || !isTauri() || !pathText.trim()} onClick={() => void checkFile()}>
                {checking ? "Checking…" : "Check file"}
              </button>
            </div>
          )}

          {mode === "volunteer" ? (
            <div className="local-ai-summary-strip">
              <span>Size<strong>{source ? gb(bytes) : "—"}</strong></span>
              <span>VRAM needed<strong>{source ? `${gib(requiredMiB(bytes))} GiB` : "—"}</strong></span>
              <span>Free VRAM<strong className={device && source && !fits(bytes, device.freeMib) ? "local-ai-short" : undefined}>{device ? `${gib(device.freeMib)} GiB` : "—"}</strong></span>
              <span>Status<strong>{tab === "local" ? (local ? "Local file" : "Unchecked") : installed ? "Cached" : partial ? "Resumable" : "Downloads on start"}</strong></span>
              {runtime?.installed && runtime.source && <span>Engine<strong>llama.cpp ({runtimeOrigins[runtime.source]})</strong></span>}
              {modelCard && <a href={modelCard} target="_blank" rel="noreferrer">Model card ↗</a>}
            </div>
          ) : (
            <div className="local-ai-summary-strip">
              <span>Size<strong>{source ? gb(bytes) : "—"}</strong></span>
              <span>GPU tier<strong>{plan ? `${formatMib(plan.estimates.gpuTotalMib)} / ${formatMib(plan.estimates.gpuBudgetMib)} (${plan.effectiveGpuLayers}/${plan.totalLayers} layers)` : "—"}</strong></span>
              <span>RAM tier<strong>{plan ? `${formatMib(plan.estimates.ramTotalMib)} / ${formatMib(plan.estimates.ramBudgetMib)}` : "—"}</strong></span>
              <span>Volume<strong>{inventory?.resources ? `${formatBytes(inventory.resources.modelVolume.freeBytesAvailable)} free (${driveHealth?.statusLabel ?? "Drive health unavailable"})` : "—"}</strong></span>
              <span>Status<strong>{tab === "local" ? (local ? "Local file" : "Unchecked") : installed ? "Cached" : partial ? "Resumable" : "Downloads on start"}</strong></span>
              {runtime?.installed && runtime.source && <span>Engine<strong>llama.cpp ({runtimeOrigins[runtime.source]})</strong></span>}
              {modelCard && <a href={modelCard} target="_blank" rel="noreferrer">Model card ↗</a>}
            </div>
          )}

          {usesProfile && plan && plan.warnings.length > 0 && !status.active && (
            <div className="local-ai-info">
              {plan.warnings.map(w => <p key={w.code}>{w.message}</p>)}
            </div>
          )}

          {usesProfile && plan?.acknowledgementPrompt && plan.acknowledgementKey && !status.active && (
            <div className="local-ai-warning">
              <p>{plan.acknowledgementPrompt}</p>
              <label className="local-ai-checkbox">
                <input
                  type="checkbox"
                  checked={profile.ssd.readProbeAcknowledgedKey === plan.acknowledgementKey}
                  disabled={locked}
                  onChange={e => updateProfile(p => ({
                    ...p,
                    ssd: { ...p.ssd, readProbeAcknowledgedKey: e.target.checked ? plan.acknowledgementKey : null },
                  }))}
                />
                I understand weights are read-only and SSD reads may be slow. Continue with SSD weights.
              </label>
            </div>
          )}

          {usesProfile && plan && plan.alternatives.length > 0 && !plan.feasible && !status.active && (
            <p className="local-ai-hint">Suggestions: {plan.alternatives.join(" · ")}</p>
          )}

          {usesProfile && (
            <details className="local-ai-advanced">
              <summary>Advanced placement, KV cache, SSD weights &amp; prompt cache</summary>
              <div className="local-ai-fields">
                <label>GPU layers (blank = Auto)
                  <input
                    type="number"
                    min={0}
                    max={999}
                    placeholder="Auto"
                    disabled={locked || profile.placement === "cpuOnly"}
                    value={profile.gpuLayers ?? ""}
                    onChange={e => updateProfile(p => ({
                      ...p,
                      gpuLayers: e.target.value === "" ? null : Number(e.target.value),
                    }))}
                  />
                </label>
                <label>GPU reserve (MiB, blank = Auto)
                  <input
                    type="number"
                    min={0}
                    max={65536}
                    placeholder="Auto"
                    disabled={locked}
                    value={profile.gpuReserveMib ?? ""}
                    onChange={e => updateProfile(p => ({
                      ...p,
                      gpuReserveMib: e.target.value === "" ? null : Number(e.target.value),
                    }))}
                  />
                </label>
                <label>RAM reserve (MiB, blank = Auto)
                  <input
                    type="number"
                    min={0}
                    max={262144}
                    placeholder="Auto"
                    disabled={locked}
                    value={profile.ramReserveMib ?? ""}
                    onChange={e => updateProfile(p => ({
                      ...p,
                      ramReserveMib: e.target.value === "" ? null : Number(e.target.value),
                    }))}
                  />
                </label>
                <label>KV placement
                  <select
                    value={profile.kvPlacement}
                    disabled={locked || profile.placement === "cpuOnly"}
                    onChange={e => updateProfile(p => ({ ...p, kvPlacement: e.target.value as KvPlacement }))}
                  >
                    <option value="followLayers">Follow layers</option>
                    <option value="ram">System RAM (--no-kv-offload)</option>
                  </select>
                </label>
                <label>KV type (K)
                  <select
                    value={profile.cacheTypeK}
                    disabled={locked}
                    onChange={e => updateProfile(p => ({ ...p, cacheTypeK: e.target.value as KvType }))}
                  >
                    <option value="f16">f16 (default)</option>
                    <option value="q8_0">q8_0 (~50% size)</option>
                    <option value="q4_0">q4_0 (~25% size)</option>
                    <option value="bf16">bf16</option>
                  </select>
                </label>
                <label>KV type (V)
                  <select
                    value={profile.cacheTypeV}
                    disabled={locked}
                    onChange={e => updateProfile(p => ({ ...p, cacheTypeV: e.target.value as KvType }))}
                  >
                    <option value="f16">f16 (default)</option>
                    <option value="q8_0">q8_0 (~50% size)</option>
                    <option value="q4_0">q4_0 (~25% size)</option>
                    <option value="bf16">bf16</option>
                  </select>
                </label>
                <label>Batch / Microbatch
                  <div className="local-ai-actions">
                    <input
                      type="number"
                      min={32}
                      max={8192}
                      disabled={locked}
                      value={profile.batchSize}
                      onChange={e => updateProfile(p => ({ ...p, batchSize: Number(e.target.value) || 1024 }))}
                    />
                    <input
                      type="number"
                      min={16}
                      max={4096}
                      disabled={locked}
                      value={profile.ubatchSize}
                      onChange={e => updateProfile(p => ({ ...p, ubatchSize: Number(e.target.value) || 256 }))}
                    />
                  </div>
                </label>
                <label>Threads (blank = Auto)
                  <input
                    type="number"
                    min={1}
                    max={256}
                    placeholder="Auto"
                    disabled={locked}
                    value={profile.threads ?? ""}
                    onChange={e => updateProfile(p => ({
                      ...p,
                      threads: e.target.value === "" ? null : Number(e.target.value),
                    }))}
                  />
                </label>
                <label>Flash Attention
                  <select
                    value={profile.flashAttn}
                    disabled={locked}
                    onChange={e => updateProfile(p => ({ ...p, flashAttn: e.target.value as FlashAttnMode }))}
                  >
                    <option value="auto">Auto</option>
                    <option value="on">On</option>
                    <option value="off">Off</option>
                  </select>
                </label>
                <label className="local-ai-wide">Model storage directory (blank = default app data)
                  <input
                    type="text"
                    placeholder="Default app data folder"
                    disabled={locked}
                    value={profile.modelDir ?? ""}
                    onChange={e => updateProfile(p => ({ ...p, modelDir: e.target.value || null }))}
                  />
                </label>
              </div>

              {profile.placement === "ssdWeights" && (
                <div className="local-ai-fields">
                  <label>Load mode
                    <select
                      value={profile.ssd.loadMode}
                      disabled={locked}
                      onChange={e => updateProfile(p => ({ ...p, ssd: { ...p.ssd, loadMode: e.target.value as LoadMode } }))}
                    >
                      <option value="auto">Auto</option>
                      <option value="mmap">mmap (read-only)</option>
                      <option value="none">none</option>
                    </select>
                  </label>
                  <label>Lazy tensor mode (PLE)
                    <select
                      value={profile.ssd.lazyMode}
                      disabled={locked}
                      onChange={e => updateProfile(p => ({ ...p, ssd: { ...p.ssd, lazyMode: e.target.value as LazyMode } }))}
                    >
                      <option value="auto">Auto</option>
                      <option value="on">On</option>
                      <option value="off">Off</option>
                    </select>
                  </label>
                  <label className="local-ai-checkbox">
                    <input
                      type="checkbox"
                      checked={profile.ssd.allowOversizeMmap}
                      disabled={locked}
                      onChange={e => updateProfile(p => ({ ...p, ssd: { ...p.ssd, allowOversizeMmap: e.target.checked } }))}
                    />
                    Experimental: allow oversize mmap beyond RAM
                  </label>
                  <label className="local-ai-checkbox">
                    <input
                      type="checkbox"
                      checked={profile.ssd.cpuMoe}
                      disabled={locked}
                      onChange={e => updateProfile(p => ({ ...p, ssd: { ...p.ssd, cpuMoe: e.target.checked } }))}
                    />
                    Keep MoE experts on CPU (--cpu-moe)
                  </label>
                  <div className="local-ai-actions local-ai-wide">
                    <button type="button" className="secondary-button" disabled={locked || probingSsd || !source} onClick={() => void probeSsdRead()}>
                      {probingSsd ? "Probing SSD…" : "Probe SSD read speed"}
                    </button>
                    {probingSsd && (
                      <button type="button" className="outline-button" onClick={() => void cancelSsdProbe()}>
                        Cancel probe
                      </button>
                    )}
                    {probeResult && (
                      <span className="local-ai-hint">
                        Measured by Volcore: {probeResult.readMibPerSec.toFixed(1)} MiB/s ({formatBytes(probeResult.bytesRead)} in {probeResult.elapsedMs} ms){probeResult.cancelled ? " · cancelled" : ""}
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div className="local-ai-fields">
                <label className="local-ai-checkbox local-ai-wide">
                  <input
                    type="checkbox"
                    checked={Boolean(cacheStatus?.available && profile.promptCache.enabled)}
                    disabled={locked || !cacheStatus?.available}
                    onChange={e => updateProfile(p => ({ ...p, promptCache: { ...p.promptCache, enabled: e.target.checked } }))}
                  />
                  Enable bounded SSD prompt prefix cache (unavailable in this build · default inference makes zero KV writes)
                </label>
                {!cacheStatus?.available && (
                  <p className="local-ai-hint local-ai-wide">
                    {cacheStatus?.unavailableReason ?? "SSD prompt persistence is gated until a bounded writer and private loopback snapshot proxy are wired."}
                  </p>
                )}
                {(cacheStatus?.retainedBytes ?? 0) > 0 && (
                  <div className="local-ai-actions local-ai-wide">
                    <button type="button" className="outline-button" disabled={locked} onClick={() => void purgePromptCache()}>
                      Purge prompt cache
                    </button>
                    {cacheStatus && (
                      <span className="local-ai-hint">
                        Retained: {formatBytes(cacheStatus.retainedBytes)} · 24h writes: {formatBytes(cacheStatus.dailyWrittenBytes)} / {formatBytes(cacheStatus.dailyBudgetBytes)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </details>
          )}

          {blocked && !status.active && <p role="note" className="local-ai-warning">{blocked}</p>}
          {error && <p role="alert" className="local-ai-error">{error}</p>}

          <div className="local-ai-status-bar">
            <div className="local-ai-actions">
              {status.active ? (
                <>
                  <button className="secondary-button" disabled={busy} onClick={() => void act("local_ai_stop")}>
                    <Square size={14} /> Stop
                  </button>
                  <button
                    className="primary-button"
                    disabled={busy || chatBusy || !source}
                    onClick={() => void switchMode(otherMode)}
                  >
                    <ArrowLeftRight size={14} />
                    {switchingMode ? "Switching…" : otherMode === "volunteer" ? "Switch to Volunteer swarm" : "Switch to Personal inference"}
                  </button>
                </>
              ) : (
                <button className="primary-button" disabled={!isTauri() || locked || !source || !!blocked} onClick={() => void act("local_ai_start")}>
                  <Play size={14} />
                  {mode === "volunteer"
                    ? (installed || tab === "local" ? "Volunteer for swarm" : "Download & volunteer")
                    : mode === "marketplace"
                      ? (installed || tab === "local" ? "Offer on marketplace" : "Download & offer")
                      : (installed || tab === "local" ? "Start personal inference" : "Download & start")}
                </button>
              )}
              <button className="outline-button" disabled={locked || !isTauri()} onClick={() => reload(n => n + 1)} title="Refresh GPU and cached models">
                <RefreshCw size={14} />
              </button>
              {tab !== "local" && (installed || partial) && (
                <button
                  className="outline-button"
                  disabled={locked}
                  title="Remove cached model"
                  onClick={() => { if (window.confirm("Remove this model from your cache?")) void act("local_ai_remove"); }}
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>

            <span role="status" className="local-ai-status">
              <span className={`local-ai-status-dot ${status.active ? (status.ready ? "ready" : "live") : ""}`} />
              {status.message || (mode === "volunteer"
                ? `Target: ${siteHost}`
                : mode === "marketplace"
                  ? `Marketplace: ${effectiveMarketModelId} ($${parsedInputRate.toFixed(2)} / $${parsedOutputRate.toFixed(2)} per 1M)`
                  : `Endpoint: 127.0.0.1:${validPort ? parsedPort : 11435}/v1`)}
            </span>
          </div>
        </div>

        {status.active && status.mode === "marketplace" && (
          <div className="local-ai-card">
            <div className="local-ai-chat-header">
              <div>
                <h2>Marketplace Model Hosting</h2>
                <div className="local-ai-chat-meta">
                  <span>Model <code>{effectiveMarketModelId}</code></span>
                  <span>·</span>
                  <span><code>{site}/v1</code></span>
                  <span>·</span>
                  <span>${parsedInputRate.toFixed(2)} in / ${parsedOutputRate.toFixed(2)} out per 1M tok</span>
                  <span>·</span>
                  <span>{marketActivity.connected ? "Listed live" : "Connecting…"}</span>
                  <span>·</span>
                  <span>{marketActivity.served} served{marketActivity.active > 0 ? ` (${marketActivity.active} active)` : ""}</span>
                </div>
              </div>
              <div className="local-ai-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    void navigator.clipboard.writeText(`${site}/v1`);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  {copied ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy /v1 URL</>}
                </button>
              </div>
            </div>
            {(marketError || marketActivity.lastError) && (
              <p role="alert" className="local-ai-error">{marketError || marketActivity.lastError}</p>
            )}
            <p className="local-ai-hint">
              Renters can plug <code>{site}/v1</code> and their Volcore API key into Hermes, OpenAI SDK, LiteLLM, or OpenCode to call <code>{effectiveMarketModelId}</code>. Earnings accrue per token into your host payout ledger.
            </p>
          </div>
        )}

        {status.active && status.mode === "inference" && (
          <div className="local-ai-card local-ai-chat">
            <div className="local-ai-chat-header">
              <div>
                <h2>Personal Inference</h2>
                <div className="local-ai-chat-meta">
                  {status.ready && status.endpoint
                    ? <>
                        <code>{status.endpoint}</code>
                        <span>·</span>
                        <span>model <code>volcore</code></span>
                        {status.effectivePlan && (
                          <>
                            <span>·</span>
                            <span>{placementLabels[status.effectivePlan.effectivePlacement]} ({status.measuredAllocation?.offloadedLayers ?? status.effectivePlan.effectiveGpuLayers}/{status.measuredAllocation?.totalLayers ?? status.effectivePlan.totalLayers} GPU layers, ctx {status.effectivePlan.effectiveCtxSize})</span>
                          </>
                        )}
                        {status.measuredAllocation?.childWorkingSetMib != null && (
                          <>
                            <span>·</span>
                            <span>Measured by Volcore: {formatMib(status.measuredAllocation.childWorkingSetMib)} working set</span>
                          </>
                        )}
                      </>
                    : <span>{status.message || "Preparing model…"}</span>}
                </div>
              </div>
              <div className="local-ai-actions">
                <button type="button" className="outline-button" onClick={() => setShowSystemPrompt(v => !v)}>
                  {showSystemPrompt ? "Hide system prompt" : "System prompt"}
                </button>
                {status.endpoint && (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => {
                      void navigator.clipboard.writeText(status.endpoint ?? "");
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                  >
                    {copied ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy URL</>}
                  </button>
                )}
                {messages.length > 0 && (
                  <button type="button" className="outline-button" disabled={chatBusy} onClick={() => setMessages([])}>
                    Clear
                  </button>
                )}
              </div>
            </div>

            {showSystemPrompt && (
              <div className="local-ai-system-bar">
                <input
                  type="text"
                  value={systemPrompt}
                  placeholder="Optional system prompt (e.g. You are a concise assistant.)"
                  disabled={chatBusy}
                  onChange={e => setSystemPrompt(e.target.value)}
                />
              </div>
            )}

            <div className="local-ai-messages" aria-live="polite">
              {messages.length === 0 ? (
                <p className="local-ai-hint">Model is ready. Send a prompt below — tokens stream live as they generate.</p>
              ) : (
                messages.map(m => (
                  <div key={m.id} className={`local-ai-msg local-ai-msg-${m.role}`}>
                    <span className="local-ai-msg-role">
                      {m.role === "user" ? "You" : "Model"}{m.tokens ? ` · ${m.tokens} tokens` : ""}
                    </span>
                    <pre className="local-ai-msg-body">
                      {m.content}
                      {m.streaming && <span className="local-ai-cursor" aria-hidden="true" />}
                    </pre>
                  </div>
                ))
              )}
              <div ref={messagesEndRef} />
            </div>

            <div className="local-ai-composer">
              <textarea
                rows={2}
                value={promptText}
                placeholder={status.ready ? "Ask anything… (Enter to send, Shift+Enter for newline)" : "Model is loading…"}
                disabled={!status.ready || chatBusy}
                onChange={e => setPromptText(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void sendChat();
                  }
                }}
              />
              <button type="button" className="primary-button" disabled={!status.ready || chatBusy || !promptText.trim()} onClick={() => void sendChat()}>
                <Send size={14} /> {chatBusy ? "Streaming…" : "Send"}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
