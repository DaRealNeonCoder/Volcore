import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import catalog from "./local-ai-models.json";
import { volcoreSiteUrl } from "./services/config";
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
type Inventory = { devices: Device[]; installed: string[]; partial: string[]; error: string | null; runtime?: RuntimeInfo };
type Mode = "volunteer" | "inference";
type Status = { active: boolean; message: string; mode?: Mode | null; ready?: boolean; endpoint?: string | null; runtime?: RuntimeInfo };
type Lookup = { repo: string; revision: string; files: HubFile[] };
type LocalFile = { name: string; path: string; bytes: number };
type Tab = "standard" | "hub" | "local";
type ChatMessage = { role: "user" | "assistant"; content: string; tokens?: number };
type ChatResponse = { content: string; finishReason?: string | null; promptTokens?: number | null; completionTokens?: number | null };

const modes: Record<Mode, string> = { volunteer: "Volunteer for swarm", inference: "Personal inference" };
const tabs: Record<Tab, string> = { standard: "Standard", hub: "Hugging Face", local: "File on this PC" };
const runtimeOrigins: Record<RuntimeOrigin, string> = {
  bundled: "bundled with Volcore Host",
  appManaged: "installed in Volcore Host",
  systemPath: "found on system PATH",
};
const site = volcoreSiteUrl;
const siteHost = site.replace(/^https?:\/\//, "");
const runtimeUrl = "https://github.com/ggml-org/llama.cpp/releases/tag/b12655";
const gib = (mib: number) => (mib / 1024).toFixed(1);
const gb = (bytes: number) => `${(bytes / 1e9).toFixed(2)} GB`;

/** `onManualChange` runs after the owner starts or stops local AI, so a schedule stops managing it. */
export function LocalAI({ sharing, onManualChange }: { sharing: boolean; onManualChange: () => void }) {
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
  const [checking, setChecking] = useState(false);
  const [revision, reload] = useState(0);
  const [systemPrompt, setSystemPrompt] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [promptText, setPromptText] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [copied, setCopied] = useState(false);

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
        if (current.active && current.mode) setMode(current.mode);
        const installing = Boolean(current.runtime?.installing);
        // Refresh the cache and GPU listing when a download, runtime install, or run finishes.
        if ((wasActive && !current.active) || (wasInstalling && !installing)) reload(n => n + 1);
        wasActive = current.active;
        wasInstalling = installing;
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
  const runtime = status.runtime ?? inventory?.runtime;
  const installingRuntime = Boolean(runtime?.installing);
  const locked = busy || checking || status.active || installingRuntime;
  const parsedPort = Number.parseInt(portText.trim(), 10);
  const validPort = Number.isInteger(parsedPort) && parsedPort >= 1024 && parsedPort <= 65535;
  const blocked = !isTauri() ? undefined
    : !inventory ? undefined
    : installingRuntime ? "Installing the llama.cpp runtime…"
    : runtime && !runtime.installed ? "Install the llama.cpp runtime above to enable Local AI."
    : !device ? "No GPU is available. Install or reinstall a GPU build of llama.cpp, then refresh."
    : sharing ? "Pause marketplace sharing first. Local AI and sharing take turns on the GPU."
    : mode === "inference" && !validPort ? "Choose a port between 1024 and 65535."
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

  const normalizedRepo = normalizeRepoInput(repoText);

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

  async function act(command: "local_ai_start" | "local_ai_stop" | "local_ai_remove") {
    if (command === "local_ai_start" && !source) return;
    setBusy(true);
    setError("");
    try {
      if (command === "local_ai_start") {
        await invoke(command, {
          site: mode === "volunteer" ? site : null,
          device: device?.id ?? "",
          source,
          mode,
          port: mode === "inference" ? parsedPort : null,
        });
      } else if (command === "local_ai_remove") await invoke(command, { source });
      else await invoke(command);
      if (command !== "local_ai_remove") onManualChange();
      setStatus(await invoke<Status>("local_ai_status"));
      if (command === "local_ai_remove") reload(n => n + 1);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function sendChat() {
    const text = promptText.trim();
    if (!text || chatBusy || !status.ready) return;
    const nextHistory: ChatMessage[] = [...messages, { role: "user", content: text }];
    setMessages(nextHistory);
    setPromptText("");
    setChatBusy(true);
    setError("");
    try {
      const payload = [
        ...(systemPrompt.trim() ? [{ role: "system", content: systemPrompt.trim() }] : []),
        ...nextHistory.map(m => ({ role: m.role, content: m.content })),
      ];
      const res = await invoke<ChatResponse>("local_ai_chat", {
        request: { messages: payload, temperature: 0.7, maxTokens: 2048 },
      });
      setMessages([...nextHistory, {
        role: "assistant",
        content: res.content,
        tokens: res.completionTokens ?? undefined,
      }]);
    } catch (e) {
      setMessages(messages);
      setPromptText(text);
      setError(String(e));
    } finally {
      setChatBusy(false);
    }
  }

  return <section className="local-ai">
    <header className="page-header">
      <div>
        <h1>Local AI</h1>
        <p>Run a local model on your GPU for private personal inference and OpenAI-compatible API access, or volunteer it for the current swarm task. Local AI is non-paid.</p>
      </div>
    </header>

    <div className="panel">
      {!isTauri() && <p role="note" className="local-ai-warning">Open the Volcore Host desktop app to inspect your GPU and run local models.</p>}
      {isTauri() && !inventory && !error && <p>Checking llama.cpp and GPU memory…</p>}
      {isTauri() && runtime && !runtime.installed && <div role="note" className="local-ai-warning">
        <p>
          <strong>llama.cpp runtime not installed.</strong>{" "}
          {runtime.canInstall
            ? `Install the tested GPU runtime (${runtime.downloadLabel ?? "Vulkan"}, ${gb(runtime.downloadBytes ?? 0)}) inside Volcore Host—no manual extraction or PATH setup needed.`
            : "Install a GPU build of llama.cpp and add the folder containing llama-server to PATH."}
        </p>
        <div className="local-ai-actions">
          {runtime.canInstall && <button type="button" className="primary-button" disabled={locked} onClick={() => void installRuntime()}>
            {installingRuntime ? "Installing runtime…" : "Install llama.cpp runtime"}
          </button>}
          <a href={runtimeUrl} target="_blank" rel="noreferrer">Manual download ↗</a>
        </div>
        {runtime.message && <p role="status" className="local-ai-status">{runtime.message}</p>}
        {runtime.error && <p role="alert" className="local-ai-error">{runtime.error}</p>}
      </div>}
      {isTauri() && runtime?.installed && inventory?.error && <div role="alert" className="local-ai-warning">
        <p>{inventory.error}</p>
        <div className="local-ai-actions">
          {runtime.canInstall && <button type="button" className="secondary-button" disabled={locked} onClick={() => void installRuntime()}>
            {runtime.source === "appManaged" ? "Reinstall llama.cpp runtime" : "Install tested Vulkan runtime"}
          </button>}
          <a href={runtimeUrl} target="_blank" rel="noreferrer">Download llama.cpp ↗</a>
        </div>
        {runtime.installing && runtime.message && <p role="status" className="local-ai-status">{runtime.message}</p>}
        {runtime.error && <p role="alert" className="local-ai-error">{runtime.error}</p>}
      </div>}

      <div className="filter-pills" role="group" aria-label="Local AI mode">
        {(Object.keys(modes) as Mode[]).map(key => <button key={key} type="button"
          className={mode === key ? "active" : undefined} aria-pressed={mode === key} disabled={locked}
          onClick={() => { setMode(key); setError(""); }}>{modes[key]}</button>)}
      </div>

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
        {mode === "inference" && <label>Local API port
          <input type="number" min={1024} max={65535} value={portText} disabled={locked}
            onChange={e => setPortText(e.target.value)} />
        </label>}
      </div>

      {tab === "hub" && <>
        <div className="local-ai-row">
          <label>Hugging Face repository
            <input type="text" value={repoText} placeholder="owner/model-GGUF or huggingface.co URL" spellCheck={false} autoComplete="off"
              disabled={locked}
              onChange={e => {
                const value = e.target.value;
                setRepoText(value);
                if (lookup && normalizeRepoInput(value) !== lookup.repo) {
                  setLookup(null);
                  setHubPath("");
                }
              }}
              onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void lookUp(); } }} />
          </label>
          <button className="secondary-button" type="button" disabled={locked || !isTauri() || !validRepo(repoText)}
            onClick={() => void lookUp()}>{checking ? "Looking up…" : "Look up files"}</button>
        </div>
        {repoText.trim() && !validRepo(repoText) && <p className="local-ai-hint">Enter a public repository as <code>owner/model-GGUF</code> or paste its Hugging Face URL.</p>}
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
              disabled={locked}
              onChange={e => {
                const value = e.target.value;
                setPathText(value);
                if (local && value.trim() !== local.path) setLocal(null);
              }}
              onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void checkFile(); } }} />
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
        {mode === "volunteer"
          ? `While it runs, the model reads public assignment text and accepted findings from ${siteHost}. It stops when you stop it or the task ends.`
          : `When started, runs a private OpenAI-compatible server on http://127.0.0.1:${validPort ? parsedPort : 11435}/v1 (model "volcore") and opens the local chat panel below. Nothing is sent to ${siteHost}.`}
      </p>

      {tab === "hub" && source && <p role="note" className="local-ai-warning">
        Hugging Face model. Volcore does not review it.{mode === "volunteer" ? " Check its license and model card before you volunteer it." : " Check its license and model card before running it."}
      </p>}
      {tab === "local" && source && <p role="note" className="local-ai-warning">
        File on this PC. Volcore does not review it.{mode === "volunteer" ? " Its evidence records the SHA-256, not the file name or folder." : ""}
      </p>}
      {blocked && !status.active && <p role="note" className="local-ai-warning">{blocked}</p>}
      {!source && !status.active && tab === "hub" && <p className="local-ai-hint">Look up a repository, then choose a file.</p>}
      {!source && !status.active && tab === "local" && <p className="local-ai-hint">Check a model file first.</p>}

      <div className="local-ai-actions">
        {status.active
          ? <button className="primary-button" disabled={busy} onClick={() => void act("local_ai_stop")}>Stop local AI</button>
          : <button className="primary-button" disabled={!isTauri() || locked || !source || !!blocked} onClick={() => void act("local_ai_start")}>
              {mode === "volunteer"
                ? (installed || tab === "local" ? "Volunteer for this task" : "Download and volunteer")
                : (installed || tab === "local" ? "Start local inference" : "Download and start inference")}
            </button>}
        <button className="secondary-button" disabled={locked || !isTauri()} onClick={() => reload(n => n + 1)}>Refresh hardware</button>
        {tab !== "local" && (installed || partial) && <button className="secondary-button" disabled={locked}
          onClick={() => { if (window.confirm("Remove this model from your cache?")) void act("local_ai_remove"); }}>Remove download</button>}
      </div>
      {status.message && <p role="status" className="local-ai-status">{status.message}</p>}
      {runtime?.installed && runtime.source && !inventory?.error && <p className="local-ai-hint">Inference engine: llama.cpp ({runtimeOrigins[runtime.source]}).</p>}
      {error && <p role="alert" className="local-ai-error">{error}</p>}
    </div>

    {status.active && status.mode === "inference" && (
      <div className="panel local-ai-chat">
        <div className="local-ai-chat-header">
          <div>
            <h2>Personal Inference Chat</h2>
            <p className="local-ai-hint">
              {status.ready && status.endpoint
                ? <>OpenAI-compatible endpoint: <code>{status.endpoint}</code> · model <code>volcore</code></>
                : "Waiting for the model to finish loading onto the GPU…"}
            </p>
          </div>
          <div className="local-ai-actions">
            {status.endpoint && <button type="button" className="secondary-button" onClick={() => {
              void navigator.clipboard.writeText(status.endpoint ?? "");
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}>{copied ? "Copied" : "Copy URL"}</button>}
            {messages.length > 0 && <button type="button" className="secondary-button" disabled={chatBusy}
              onClick={() => setMessages([])}>Clear chat</button>}
          </div>
        </div>

        <label>System prompt (optional)
          <input type="text" value={systemPrompt} placeholder="You are a helpful assistant."
            disabled={chatBusy} onChange={e => setSystemPrompt(e.target.value)} />
        </label>

        <div className="local-ai-messages" aria-live="polite">
          {messages.length === 0
            ? <p className="local-ai-hint">Send a message below to test the model locally.</p>
            : messages.map((m, i) => (
              <div key={i} className={`local-ai-msg local-ai-msg-${m.role}`}>
                <span className="local-ai-msg-role">
                  {m.role === "user" ? "You" : "Model"}{m.tokens ? ` · ${m.tokens} tokens` : ""}
                </span>
                <pre className="local-ai-msg-body">{m.content}</pre>
              </div>
            ))}
          {chatBusy && <p className="local-ai-hint">Generating…</p>}
        </div>

        <div className="local-ai-row">
          <label className="local-ai-wide">Prompt
            <textarea rows={3} value={promptText} placeholder={status.ready ? "Ask anything… (Enter to send, Shift+Enter for newline)" : "Model is loading…"}
              disabled={!status.ready || chatBusy}
              onChange={e => setPromptText(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendChat();
                }
              }} />
          </label>
          <button type="button" className="primary-button" disabled={!status.ready || chatBusy || !promptText.trim()}
            onClick={() => void sendChat()}>{chatBusy ? "Sending…" : "Send"}</button>
        </div>
      </div>
    )}
  </section>;
}
