import { ApiKeyPanel } from "@/components/api-key-panel";
import { CodeBlock } from "@/components/code-block";
import { PageFooter, PageIntro } from "@/components/page-intro";

const OPENAI_QUICKSTART_CODE = `# Works with Hermes, OpenAI SDK, LiteLLM, OpenCode, Cline, or curl
export OPENAI_BASE_URL="https://volcore.vercel.app/v1"
export OPENAI_API_KEY="vc_..."

# 1. List live marketplace models
curl "$OPENAI_BASE_URL/models"

# 2. Stream a chat completion (billed per 1M tokens from your credits)
curl "$OPENAI_BASE_URL/chat/completions" \\
  -H "Authorization: Bearer $OPENAI_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "Qwen3-14B",
    "stream": true,
    "messages": [{"role": "user", "content": "Hello from Hermes!"}]
  }'`;

const QUICKSTART_CODE = `const BASE = "https://volcore.vercel.app";
const headers = {
  "Content-Type": "application/json",
  Authorization: \`Bearer \${process.env.VOLCORE_API_KEY}\`,
};

// 1. Find an online GPU host
const hosts = await fetch(\`\${BASE}/api/providers\`).then((r) => r.json());
const host = hosts.find((h) => h.status === "online" && h.gpuAvailable);

// 2. Submit a job
const job = await fetch(\`\${BASE}/api/renter/jobs\`, {
  method: "POST",
  headers,
  body: JSON.stringify({
    providerId: host.id,
    runtime: "pytorch-2.9-cuda12.8",
    script: "import torch; print(torch.cuda.is_available())",
    limits: { cpusMilli: 2000, memoryMb: 4096, timeoutSecs: 300, gpu: true },
    network: "none",
  }),
}).then((r) => r.json());

// 3. Poll job status & outputs
const status = await fetch(\`\${BASE}/api/renter/jobs/\${job.id}\`, {
  headers,
}).then((r) => r.json());
console.log(status);`;

type EndpointDoc = {
  method: "GET" | "POST";
  path: string;
  auth: "Public" | "Bearer token";
  summary: string;
  details: string;
};

const ENDPOINTS: EndpointDoc[] = [
  {
    method: "GET",
    path: "/v1/models",
    auth: "Public",
    summary: "List live hosted models (OpenAI-compatible)",
    details: "Returns an OpenAI model list of all locally hosted GGUF models currently online, with context length, quantization, and per-1M-token pricing.",
  },
  {
    method: "POST",
    path: "/v1/chat/completions",
    auth: "Bearer token",
    summary: "Run chat completions on hosted models (OpenAI-compatible)",
    details: "Standard OpenAI Chat Completions endpoint supporting streaming (SSE), tools, and response_format. Plug directly into Hermes, OpenAI SDK, LiteLLM, or OpenCode. Target a specific host with model@providerId or X-Volcore-Provider.",
  },
  {
    method: "GET",
    path: "/api/providers",
    auth: "Public",
    summary: "List live compute hosts",
    details: "Returns all registered hosts with their online status, GPU availability, hardware specs, supported runtimes, and hourly rate.",
  },
  {
    method: "POST",
    path: "/api/renter/jobs",
    auth: "Bearer token",
    summary: "Submit a new job",
    details: "Accepts { providerId, runtime, script, limits?, network? }. Reserves credits for the timeout window and dispatches the job to the host.",
  },
  {
    method: "GET",
    path: "/api/renter/jobs",
    auth: "Bearer token",
    summary: "List your jobs",
    details: "Returns all jobs submitted by your account along with their current state, timestamps, and billed amount.",
  },
  {
    method: "GET",
    path: "/api/renter/jobs/:id",
    auth: "Bearer token",
    summary: "Get job status and logs",
    details: "Returns execution state, exit code, stdout/stderr, billedAmount, and a list of files written to /out.",
  },
  {
    method: "POST",
    path: "/api/renter/jobs/:id/cancel",
    auth: "Bearer token",
    summary: "Cancel a job",
    details: "Stops an offered or running job, settles billing for the elapsed runtime, and releases any remaining credit hold.",
  },
  {
    method: "GET",
    path: "/api/renter/jobs/:id/outputs/:name",
    auth: "Bearer token",
    summary: "Download an output file",
    details: "Streams a single artifact file written by your script to /out inside the sandbox.",
  },
  {
    method: "GET",
    path: "/api/renter/billing",
    auth: "Bearer token",
    summary: "Check balance and ledger",
    details: "Returns your available credit balance, active reserved holds, and recent ledger transactions.",
  },
];

export default function DevelopersPage() {
  return (
    <>
      <PageIntro
        eyebrow="API Reference"
        title="Run jobs from your own scripts."
        description="Call the Volcore HTTP API from Node.js, Python, or curl using a personal Bearer API key—no browser session required."
      />
      <main className="bg-[#0c0d12] px-6 py-14 sm:px-10 lg:px-12 lg:py-20">
        <div className="mx-auto grid max-w-[1240px] gap-6 lg:grid-cols-2 lg:items-start">
          <div className="space-y-4 rounded-3xl border border-white/10 bg-[#15161d] p-7">
            <p className="text-xs uppercase tracking-[0.18em] text-[var(--volcano-bright)]">Quickstart</p>
            <ApiKeyPanel />
            <CodeBlock code={OPENAI_QUICKSTART_CODE} label="OpenAI-compatible / Hermes (curl)" />
            <CodeBlock code={QUICKSTART_CODE} label="Compute jobs · quickstart.mjs (Node 18+)" />
            <p className="text-xs leading-5 text-[#858691]">
              Supported compute runtimes: <code className="text-white">python-3.12</code>, <code className="text-white">node-22</code>, and <code className="text-white">pytorch-2.9-cuda12.8</code>.
            </p>
          </div>

          <div className="rounded-3xl border border-white/10 bg-[#15161d] p-7">
            <p className="text-xs uppercase tracking-[0.18em] text-[var(--volcano-bright)]">Endpoints</p>
            <p className="mt-2 text-xs leading-5 text-[#858691]">
              All endpoints return JSON (except file downloads) and use standard HTTP status codes.
            </p>
            <ol className="mt-5 space-y-3">
              {ENDPOINTS.map((ep) => (
                <li key={`${ep.method} ${ep.path}`} className="rounded-2xl border border-white/10 bg-[#101117] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ${
                          ep.method === "POST"
                            ? "bg-amber-500/15 text-amber-300"
                            : "bg-sky-500/15 text-sky-300"
                        }`}
                      >
                        {ep.method}
                      </span>
                      <code className="font-mono text-xs font-semibold text-white">{ep.path}</code>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                        ep.auth === "Public"
                          ? "bg-emerald-500/10 text-emerald-300"
                          : "bg-white/5 text-[#92939f]"
                      }`}
                    >
                      {ep.auth}
                    </span>
                  </div>
                  <p className="mt-2 text-xs font-medium text-[#d6d9f0]">{ep.summary}</p>
                  <p className="mt-1 text-xs leading-5 text-[#858691]">{ep.details}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </main>
      <PageFooter />
    </>
  );
}
