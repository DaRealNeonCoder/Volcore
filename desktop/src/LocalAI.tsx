import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import catalog from "./local-ai-models.json";
import {
  fits,
  hubCacheName,
  recommendFile,
  requiredMiB,
  validRepo,
  type HubFile,
  type Source,
} from "./services/localAiSource";

type Device = { id: string; name: string; freeMib: number; totalMib: number };
type Inventory = { devices: Device[]; installed: string[]; partial: string[]; error: string | null };
type Status = { active: boolean; message: string };
type Lookup = { repo: string; revision: string; files: HubFile[] };
type LocalFile = { name: string; path: string; bytes: number };
type Tab = "standard" | "hub" | "local";

const tabs: Record<Tab, string> = { standard: "Standard", hub: "Hugging Face", local: "File on this PC" };
const site = import.meta.env.VITE_VOLCORE_SITE_URL ||
  (import.meta.env.DEV ? "http://localhost:3000" : "https://volcore.vercel.app");
const runtimeUrl = "https://github.com/ggml-org/llama.cpp/releases/tag/b12655";
const gib = (mib: number) => (mib / 1024).toFixed(1);
const gb = (bytes: number) => `${(bytes / 1e9).toFixed(2)} GB`;

export function LocalAI({ sharing }: { sharing: boolean }) {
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
  const [checking, setChecking] = useState(false);
  const [revision, reload] = useState(0);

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
    async function poll() {
      try {
        const current = await invoke<Status>("local_ai_status");
        if (!mounted) return;
        setStatus(current);
        // Refresh the cache listing when a download or run finishes.
        if (wasActive && !current.active) reload(n => n + 1);
        wasActive = current.active;
      } catch (e) { if (mounted) setError(String(e)); }
      if (mounted) timer = setTimeout(poll, 1000);
    }
    void poll();
    return () => { mounted = false; clearTimeout(timer); };
  }, []);

  const devices = inventory?.devices ?? [];
  const device = devices.find(d => d.id === deviceId) ?? [...devices].sort((a, b) => b.freeMib - a.freeMib)[0];
  const freeMib = device?.freeMib ?? 0;
  const recommended = catalog.filter(m => fits(m.variants[0].bytes, freeMib)).at(-1);
  const model = catalog.find(m => m.name === modelId) ?? recommended ?? catalog[0];
  const variant = model.variants.find(v => v.quant === quant) ?? model.variants[0];
  const hubFile = lookup ? (lookup.files.find(f => f.path === hubPath) ?? recommendFile(lookup.files, freeMib)) : undefined;

  // The chosen model, in the shape the desktop host expects. Null until the volunteer has picked one.
  const source: Source | null = tab === "standard" ? { kind: "standard", model: model.name, quant: variant.quant }
    : tab === "hub" && lookup && hubFile ? { kind: "hub", repo: lookup.repo, revision: lookup.revision, file: hubFile.path, sha256: hubFile.sha256 }
    : tab === "local" && local ? { kind: "local", path: local.path }
    : null;
  const bytes = tab === "standard" ? variant.bytes
    : tab === "hub" ? (hubFile?.bytes ?? 0)
    : (local?.bytes ?? 0);
  // Only downloads occupy the cache, so only they can be cached or removed.
  const cacheFile = tab === "standard" ? variant.file
    : tab === "hub" && hubFile ? hubCacheName(hubFile.sha256)
    : null;
  const installed = cacheFile !== null && !!inventory?.installed.includes(cacheFile);
  const partial = cacheFile !== null && !!inventory?.partial.includes(cacheFile);
  const locked = busy || checking || status.active;
  const blocked = !isTauri() ? "Open Volcore Host to use this GPU."
    : !inventory ? undefined
    : !device ? "No GPU is available. Install a GPU build of llama.cpp, then refresh."
    : sharing ? "Pause marketplace sharing first. Local AI and sharing take turns on the GPU."
    : !source ? undefined
    : !fits(bytes, device.freeMib) ? "This model needs more free GPU memory than this device has. Choose a smaller model or quantization."
    : undefined;
  const cacheNote = tab === "local" ? "Runs from where it is. Volcore hashes it when you start and never copies it."
    : installed ? "Cached on this PC."
    : partial ? "Partly downloaded. Volcore resumes it when you start."
    : tab === "hub" ? "Downloads on first use and is checked against the SHA-256 Hugging Face publishes for this file."
    : "Downloads on first use and is checked against a pinned SHA-256.";
  const modelCard = tab === "standard" ? `https://huggingface.co/${model.repo}/tree/${model.revision}`
    : tab === "hub" && lookup ? `https://huggingface.co/${lookup.repo}/tree/${lookup.revision}`
    : null;

  async function lookUp() {
    setChecking(true);
    setError("");
    setLookup(null);
    setHubPath("");
    try {
      setLookup(await invoke<Lookup>("local_ai_hub_lookup", { repo: repoText.trim() }));
    } catch (e) {
      setError(String(e));
    } finally {
      setChecking(false);
    }
  }

  async function checkFile() {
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

  async function act(command: "local_ai_start" | "local_ai_stop" | "local_ai_remove") {
    if (command === "local_ai_start" && !source) return;
    setBusy(true);
    setError("");
    try {
      if (command === "local_ai_start") await invoke(command, { site, device: device?.id ?? "", source });
      else if (command === "local_ai_remove") await invoke(command, { source });
      else await invoke(command);
      setStatus(await invoke<Status>("local_ai_status"));
      if (command === "local_ai_remove") reload(n => n + 1);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  return <section className="local-ai">
    <header className="page-header">
      <div>
        <h1>Local AI</h1>
        <p>Use your GPU to write text assignments for the current swarm task. The task owner reviews every result before it counts.</p>
      </div>
    </header>

    <div className="panel">
      {!isTauri() && <p>Open Volcore Host on your computer to use its GPU.</p>}
      {isTauri() && !inventory && !error && <p>Checking llama.cpp and GPU memory…</p>}
      {inventory?.error && <p role="alert" className="local-ai-warning">
        {inventory.error} Install the Windows x64 Vulkan build of llama.cpp, extract it, and add the folder containing llama-server.exe to PATH.{" "}
        <a href={runtimeUrl} target="_blank" rel="noreferrer">Download llama.cpp ↗</a>
      </p>}

      <div className="filter-pills" role="group" aria-label="Where the model comes from">
        {(Object.keys(tabs) as Tab[]).map(key => <button key={key} type="button"
          className={tab === key ? "active" : undefined} aria-pressed={tab === key} disabled={locked}
          onClick={() => { setTab(key); setError(""); }}>{tabs[key]}</button>)}
      </div>

      <div className="local-ai-fields">
        <label>GPU
          <select disabled={locked || !devices.length} value={device?.id ?? ""} onChange={e => { setDevice(e.target.value); setModel(""); }}>
            {!devices.length && <option value="">No GPU available</option>}
            {devices.map(d => <option key={d.id} value={d.id}>{d.name} · {gib(d.freeMib)} GiB free</option>)}
          </select>
        </label>
        {tab === "standard" && <>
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
        </>}
      </div>

      {tab === "hub" && <>
        <div className="local-ai-row">
          <label>Hugging Face repository
            <input type="text" value={repoText} placeholder="owner/model-GGUF" spellCheck={false} autoComplete="off"
              disabled={locked} onChange={e => setRepoText(e.target.value)} />
          </label>
          <button className="secondary-button" type="button" disabled={locked || !isTauri() || !validRepo(repoText.trim())}
            onClick={() => void lookUp()}>{checking ? "Looking up…" : "Look up files"}</button>
        </div>
        {lookup && <>
          <div className="local-ai-fields">
            <label className="local-ai-wide">GGUF file
              <select value={hubFile?.path ?? ""} disabled={locked} onChange={e => setHubPath(e.target.value)}>
                {lookup.files.map(f => <option key={f.path} value={f.path}>
                  {f.path} · {gb(f.bytes)}{device && !fits(f.bytes, device.freeMib) ? " · too large for this GPU" : ""}
                </option>)}
              </select>
            </label>
          </div>
          <p className="local-ai-hint">Pinned to commit {lookup.revision.slice(0, 12)} on Hugging Face. Each file is checked against the SHA-256 Hugging Face publishes for it.</p>
        </>}
      </>}

      {tab === "local" && <>
        <div className="local-ai-row">
          <label>Full path to a .gguf file
            <input type="text" value={pathText} placeholder="C:\Models\model.Q4_K_M.gguf" spellCheck={false} autoComplete="off"
              disabled={locked} onChange={e => setPathText(e.target.value)} />
          </label>
          <button className="secondary-button" type="button" disabled={locked || !isTauri() || !pathText.trim()}
            onClick={() => void checkFile()}>{checking ? "Checking…" : "Check file"}</button>
        </div>
        {local && <p className="local-ai-hint">Found {local.name} · {gb(local.bytes)}. It runs from where it is and is not copied.</p>}
      </>}

      <dl className="local-ai-specs">
        <div><dt>Model size</dt><dd>{source ? gb(bytes) : "—"}</dd></div>
        <div><dt>GPU memory needed</dt><dd>{source ? `${gib(requiredMiB(bytes))} GiB` : "—"}</dd></div>
        <div><dt>Free on this GPU</dt><dd className={device && source && !fits(bytes, device.freeMib) ? "local-ai-short" : undefined}>{device ? `${gib(device.freeMib)} GiB` : "—"}</dd></div>
        <div><dt>Context</dt><dd>4,096 tokens</dd></div>
      </dl>
      <p className="local-ai-hint">
        {cacheNote}{modelCard && <> <a href={modelCard} target="_blank" rel="noreferrer">Model card and license ↗</a></>}
      </p>
      <p className="local-ai-hint">
        While it runs, the model reads public assignment text and accepted findings from {site}. It stops when you stop it or the task ends.
      </p>

      {tab === "hub" && source && <p role="note" className="local-ai-warning">
        Hugging Face model. Volcore does not review it. Check its license and model card before you volunteer it.
      </p>}
      {tab === "local" && source && <p role="note" className="local-ai-warning">
        File on this PC. Volcore does not review it. Its evidence records the SHA-256, not the file name or folder.
      </p>}
      {blocked && !status.active && <p role="note" className="local-ai-warning">{blocked}</p>}
      {!source && !status.active && tab === "hub" && <p className="local-ai-hint">Look up a repository, then choose a file.</p>}
      {!source && !status.active && tab === "local" && <p className="local-ai-hint">Check a model file first.</p>}

      <div className="local-ai-actions">
        {status.active
          ? <button className="primary-button" disabled={busy} onClick={() => void act("local_ai_stop")}>Stop local AI</button>
          : <button className="primary-button" disabled={locked || !source || !!blocked} onClick={() => void act("local_ai_start")}>
              {installed || tab === "local" ? "Volunteer for this task" : "Download and volunteer"}
            </button>}
        <button className="secondary-button" disabled={locked || !isTauri()} onClick={() => reload(n => n + 1)}>Refresh hardware</button>
        {tab !== "local" && (installed || partial) && <button className="secondary-button" disabled={locked}
          onClick={() => { if (window.confirm("Remove this model from your cache?")) void act("local_ai_remove"); }}>Remove download</button>}
      </div>
      {status.message && <p role="status" className="local-ai-status">{status.message}</p>}
      {error && <p role="alert" className="local-ai-error">{error}</p>}
    </div>
  </section>;
}
