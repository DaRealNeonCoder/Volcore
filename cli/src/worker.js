import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import {
  BACKENDS,
  installRuntime,
  normalizeBackendId,
  resolveRuntime,
} from "./runtime.js";

const IDLE_MS = 15_000;
const HEARTBEAT_MS = 30_000;
const MAX_FAILURES = 3;
const CTX_SIZE = 4096;
const MAX_OUTPUT = 768;

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("Aborted"));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new Error("Aborted"));
      },
      { once: true }
    );
  });
}

export async function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function waitForServerReady({ child, baseUrl, apiKey, backendLabel, stderrChunks }) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      const tail = stderrChunks.join("").trim().split(/\r?\n/).slice(-5).join("\n");
      throw new Error(
        `${backendLabel} exited early with code ${child.exitCode}.${tail ? `\n${tail}` : ""}`
      );
    }
    for (const healthPath of ["/health", "/v1/models"]) {
      try {
        const headers = {};
        if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
        const res = await fetch(`${baseUrl}${healthPath}`, {
          headers,
          signal: AbortSignal.timeout(2_000),
        });
        if (res.ok) {
          return {
            endpoint: baseUrl,
            apiKey,
            stop: () => {
              if (child.exitCode === null) child.kill("SIGTERM");
            },
          };
        }
      } catch {
        // still starting
      }
    }
    await sleep(500);
  }
  child.kill("SIGTERM");
  throw new Error(`Timed out waiting for ${backendLabel} to become ready.`);
}

async function startRuntimeServer({ backend, program, modelPath, device, log }) {
  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const env = { ...process.env };
  const stderrChunks = [];

  let apiKey = null;
  let spawnProgram = program;
  let args;

  if (backend === "llama-cpp") {
    apiKey = crypto.randomBytes(16).toString("hex");
    args = [
      "-m",
      modelPath,
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--api-key",
      apiKey,
      "--ctx-size",
      String(CTX_SIZE),
      "--parallel",
      "1",
      "--n-gpu-layers",
      "999",
    ];
    if (device) {
      args.push("--device", device, "--split-mode", "none");
    }
    for (const key of Object.keys(env)) {
      if (key.toUpperCase().startsWith("LLAMA_")) {
        delete env[key];
      }
    }
    if (process.platform === "win32") {
      env.VK_LOADER_LAYERS_DISABLE = "~implicit~";
    }
  } else if (backend === "strata") {
    args = ["serve", "--profile", modelPath, "--host", "127.0.0.1", "--port", String(port)];
    if (process.platform === "win32" && program.toLowerCase().endsWith(".cmd")) {
      spawnProgram = "cmd.exe";
      args = ["/C", program, ...args];
    }
  } else if (backend === "basalt") {
    args = ["serve", modelPath, "--host", "127.0.0.1", "--port", String(port)];
  } else {
    throw new Error(`Unsupported backend: ${backend}`);
  }

  const label = BACKENDS[backend]?.label || backend;
  log(`Starting ${label} (${program}) on 127.0.0.1:${port}...`);
  const cwd = path.dirname(program);
  const child = spawn(spawnProgram, args, {
    cwd: fs.existsSync(cwd) ? cwd : undefined,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  child.stderr?.on("data", (chunk) => {
    stderrChunks.push(chunk.toString("utf8"));
    if (stderrChunks.length > 32) stderrChunks.shift();
  });

  return waitForServerReady({ child, baseUrl, apiKey, backendLabel: label, stderrChunks });
}

async function generateFinding({ endpoint, apiKey, modelName, assignment, prior }) {
  const systemPrompt = [
    "You are a Volcore local inference worker.",
    "Answer the assignment concisely and accurately based on the provided task brief and prior accepted findings.",
    'Return valid JSON with keys: "outcome" ("completed" or "negative"), "report" (concise summary), and "evidence" (supporting reasoning/details).',
  ].join(" ");

  const userPayload = {
    brief: assignment.brief,
    stage: assignment.stage,
    priorAcceptedFindings: prior,
  };

  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetch(`${endpoint.replace(/\/$/, "")}/v1/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: modelName || "local",
      max_tokens: MAX_OUTPUT,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: JSON.stringify(userPayload) },
      ],
    }),
    signal: AbortSignal.timeout(180_000),
  });

  if (!res.ok) {
    throw new Error(`Local inference server returned HTTP ${res.status}.`);
  }
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error("Local inference server returned an empty completion.");
  }

  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    parsed = { outcome: "completed", report: content.slice(0, 500), evidence: content };
  }

  return {
    outcome: parsed.outcome === "negative" ? "negative" : "completed",
    report: String(parsed.report || "").trim() || content.slice(0, 500),
    evidence: String(parsed.evidence || "").trim() || content,
  };
}

export async function runWorker({
  swarm,
  modelPath,
  endpoint,
  modelName,
  device,
  backend = "llama-cpp",
  llamaServerBin,
  autoInstall = false,
  homeDir,
  once = false,
  dryRun = false,
  log = console.log,
}) {
  const status = await swarm.status();
  const task = status?.task;
  if (!task || task.state !== "active") {
    log("No active Volcore task right now.");
    return { completed: 0, state: "idle" };
  }

  log(`Active task: ${task.id} (${task.title || task.goal || "untitled"})`);

  let modelDigest = null;
  if (modelPath) {
    if (!fs.existsSync(modelPath)) {
      throw new Error(`Model file not found: ${modelPath}`);
    }
    log(`Hashing local GGUF model (SHA-256)...`);
    modelDigest = await sha256File(modelPath);
    log(`SHA-256: ${modelDigest}`);
  }

  if (dryRun) {
    log("Dry run complete — site reachable and configuration valid.");
    return { completed: 0, state: "dry-run" };
  }

  let runtime = null;
  if (endpoint) {
    runtime = { endpoint, apiKey: process.env.VOLCORE_ENDPOINT_API_KEY || null, stop: () => {} };
    log(`Using external OpenAI-compatible endpoint: ${endpoint}`);
  } else if (modelPath) {
    const backendId = normalizeBackendId(backend);
    let resolved = resolveRuntime(backendId, {
      explicitBin: llamaServerBin,
      homeDir,
    });
    if (!resolved) {
      if (autoInstall) {
        log(`${BACKENDS[backendId].label} not found locally — installing...`);
        const installed = await installRuntime(backendId, { homeDir, log });
        resolved = { backend: backendId, program: installed.program, origin: "managed" };
      } else {
        throw new Error(
          `${BACKENDS[backendId].label} is not installed. Run \`volcore install ${BACKENDS[backendId].label.toLowerCase()}\` or pass --install.`
        );
      }
    }
    runtime = await startRuntimeServer({
      backend: backendId,
      program: resolved.program,
      modelPath,
      device,
      log,
    });
  } else {
    throw new Error("Provide either --model <path.gguf> or --endpoint <http://127.0.0.1:8080>.");
  }

  const controller = new AbortController();
  let activeToken = null;
  const shutdown = async () => {
    log("\nShutting down worker...");
    controller.abort();
    if (activeToken) {
      await swarm.release(activeToken);
      activeToken = null;
    }
    runtime.stop();
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  let completed = 0;
  let failures = 0;

  try {
    log("Connected · waiting for eligible text assignments...");
    while (!controller.signal.aborted) {
      const current = await swarm.status();
      if (!current?.task || current.task.id !== task.id || current.task.state !== "active") {
        log(`Task ended. ${completed} submission(s) sent for review.`);
        break;
      }

      const token = crypto.randomBytes(32).toString("hex");
      activeToken = token;
      let claim;
      try {
        claim = await swarm.claim(task.id, token, "volcore-cli");
      } catch (err) {
        activeToken = null;
        log(`Claim error: ${err.message} Retrying in ${IDLE_MS / 1000}s...`);
        await sleep(IDLE_MS, controller.signal);
        continue;
      }

      if (!claim?.assignment) {
        activeToken = null;
        if (once) {
          log("No eligible assignments available right now (--once).");
          break;
        }
        await sleep(IDLE_MS, controller.signal);
        continue;
      }

      const assignment = claim.assignment;
      log(`Claimed assignment: ${assignment.brief || assignment.id}`);

      const hb = setInterval(() => {
        swarm.heartbeat(token).catch(() => {});
      }, HEARTBEAT_MS);

      try {
        const prior = [];
        const priorEntries = Array.isArray(assignment.prior) ? assignment.prior : [];
        const budget = Math.floor(4500 / Math.max(priorEntries.length, 1));
        for (const entry of priorEntries) {
          const row = await swarm.context(entry.id, token);
          prior.push({
            id: entry.id,
            report: String(row.report || "").slice(0, Math.floor(budget / 2)),
            evidenceExcerpt: String(row.evidence || "").slice(0, Math.floor(budget / 2)),
          });
        }

        const result = await generateFinding({
          endpoint: runtime.endpoint,
          apiKey: runtime.apiKey,
          modelName,
          assignment,
          prior,
        });

        const provenance = modelDigest
          ? `Local inference (volcore-cli) · GGUF SHA-256 ${modelDigest}`
          : `Local inference (volcore-cli) · ${modelName || "custom-endpoint"}`;
        result.evidence = `${result.evidence}\n\n${provenance}`;

        const receipt = await swarm.submit(token, result);
        if (!receipt?.receipt) {
          throw new Error("Coordinator did not confirm receipt.");
        }
        activeToken = null;
        failures = 0;
        completed += 1;
        log(`Submitted for review (receipt: ${receipt.receipt}) · ${completed} this session.`);
        if (once) break;
        await sleep(2_000, controller.signal);
      } catch (err) {
        await swarm.release(token);
        activeToken = null;
        failures += 1;
        log(`Assignment failed (${failures}/${MAX_FAILURES}): ${err.message}`);
        if (failures >= MAX_FAILURES || once) {
          throw err;
        }
        await sleep(IDLE_MS, controller.signal);
      } finally {
        clearInterval(hb);
      }
    }
  } finally {
    runtime.stop();
    process.off("SIGINT", shutdown);
    process.off("SIGTERM", shutdown);
  }

  return { completed, state: "done" };
}
