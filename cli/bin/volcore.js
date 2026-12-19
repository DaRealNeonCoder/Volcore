#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_SITE_URL, SwarmClient } from "../src/swarm.js";
import { listDevices } from "../src/devices.js";
import { runWorker } from "../src/worker.js";
import { installRuntime, listRuntimes } from "../src/runtime.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "../package.json"), "utf8"));
const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, "../src/catalog.json"), "utf8"));

const HELP = `volcore v${pkg.version} — Headless CLI for Volcore

Usage:
  npx volcore <command> [options]

Commands:
  status                 Show active Volcore swarm task and external fleet status
  join                   Print the /join.txt volunteer protocol for agents
  models                 List the pinned standard GGUF model catalog
  runtimes               List supported inference runtimes (llama.cpp, strata, basalt) and install status
  install <runtime>      Download & verify a runtime, or install all available for this platform
  devices                List GPUs detected by llama-server --list-devices
  work                   Run a headless Local AI worker for the active swarm task

Global options:
  --site <url>           Volcore instance URL (default: $VOLCORE_SITE_URL or ${DEFAULT_SITE_URL})
  --dir <path>           Volcore home directory for managed runtimes (default: $VOLCORE_HOME or ~/.volcore)
  --json                 Output machine-readable JSON (status, models, runtimes, devices)
  -h, --help             Show this help message
  -v, --version          Show CLI version

Install options (for \`volcore install <runtime>\`):
  --force                Re-download and overwrite an existing managed install
  --skip-engine-update   Skip running \`strata update\` after extracting Strata

Worker options (for \`volcore work\`):
  --model <path.gguf>    Path to a local GGUF model file (runs local inference server)
  --backend <name>       Runtime backend: llama.cpp (default), strata, or basalt
  --install              Automatically install the selected backend if not found
  --endpoint <url>       Use an existing OpenAI-compatible local server (e.g. http://127.0.0.1:8080)
  --model-name <name>    Model name sent to --endpoint (default: local)
  --device <id>          GPU device ID for llama-server (from \`volcore devices\`)
  --llama-server <path>  Explicit path to runtime binary (overrides managed/PATH lookup)
  --once                 Complete at most one assignment, then exit
  --dry-run              Verify site & model/endpoint configuration without claiming work

Examples:
  npx volcore status
  npx volcore runtimes
  npx volcore install llama.cpp
  npx volcore install strata
  npx volcore install basalt
  npx volcore work --model ./Qwen3-8B-Q4_K_M.gguf --backend strata --install --once
  npx volcore work --endpoint http://127.0.0.1:11434 --model-name qwen3:8b
`;

function formatBytes(bytes) {
  const gb = bytes / 1e9;
  return `${gb.toFixed(2)} GB`;
}

async function cmdStatus(swarm, asJson) {
  const status = await swarm.status();
  let external = null;
  try {
    external = await swarm.external();
  } catch {
    // optional endpoint
  }

  if (asJson) {
    console.log(JSON.stringify({ site: swarm.origin, status, external }, null, 2));
    return;
  }

  console.log(`Volcore site: ${swarm.origin}`);
  const task = status?.task;
  if (!task) {
    console.log("Active task:  none");
  } else {
    console.log(`Active task:  ${task.title || task.goal || task.id}`);
    console.log(`State:        ${task.state || "unknown"}`);
    if (task.stage !== undefined) console.log(`Stage:        ${task.stage}`);
    if (task.progress !== undefined) console.log(`Progress:     ${task.progress}%`);
  }
  if (external && typeof external === "object") {
    const summary =
      external.fleet || external.cause || external.status || (external.ok ? "online" : null);
    if (summary) {
      console.log(`External:     ${typeof summary === "string" ? summary : JSON.stringify(summary)}`);
    }
  }
}

async function cmdJoin(swarm) {
  const text = await swarm.joinText();
  process.stdout.write(text.endsWith("\n") ? text : `${text}\n`);
}

function cmdModels(asJson) {
  if (asJson) {
    console.log(JSON.stringify(catalog, null, 2));
    return;
  }
  console.log("Pinned Volcore Local AI Model Catalog:\n");
  for (const model of catalog) {
    console.log(`${model.name} (${model.repo})`);
    for (const v of model.variants) {
      console.log(`  - ${v.quant.padEnd(8)} ${formatBytes(v.bytes).padStart(9)}  ${v.file}`);
    }
  }
}

function cmdRuntimes(homeDir, asJson) {
  const runtimes = listRuntimes({ homeDir });
  if (asJson) {
    console.log(JSON.stringify({ runtimes }, null, 2));
    return;
  }
  console.log("Volcore Local AI Runtimes:\n");
  for (const rt of runtimes) {
    const status = rt.installed
      ? `installed (${rt.origin}: ${rt.program})`
      : rt.canInstall
        ? `not installed (available: ${rt.downloadLabel}, ${(rt.downloadBytes / 1e6).toFixed(1)} MB)`
        : "not installed (no pinned build for this platform)";
    console.log(`${rt.label.padEnd(10)} ${status}`);
    console.log(`           ${rt.description}`);
  }
}

async function cmdInstall(targets, { homeDir, force, skipEngineUpdate }) {
  if (!targets.length) {
    throw new Error(
      "Specify a runtime to install: `volcore install llama.cpp`, `volcore install strata`, `volcore install basalt`, or `volcore install all`."
    );
  }
  const expanded = [];
  for (const t of targets) {
    if (t.toLowerCase() === "all") {
      const available = listRuntimes({ homeDir }).filter((runtime) => runtime.canInstall);
      if (!available.length) {
        throw new Error(`No pinned runtimes are available for ${process.platform}/${process.arch}.`);
      }
      expanded.push(...available.map((runtime) => runtime.id));
    } else {
      expanded.push(t);
    }
  }
  for (const target of expanded) {
    await installRuntime(target, { homeDir, force, skipEngineUpdate });
  }
}

async function cmdDevices(llamaServerBin, homeDir, asJson) {
  const devices = await listDevices(llamaServerBin, { homeDir });
  if (asJson) {
    console.log(JSON.stringify({ devices }, null, 2));
    return;
  }
  if (devices.length === 0) {
    console.log("No GPU devices reported by llama-server.");
    return;
  }
  for (const d of devices) {
    console.log(`${d.id}: ${d.name} (${d.freeMib} MiB free / ${d.totalMib} MiB total)`);
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      site: { type: "string" },
      dir: { type: "string" },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
      version: { type: "boolean", short: "v", default: false },
      model: { type: "string" },
      backend: { type: "string", default: "llama-cpp" },
      install: { type: "boolean", default: false },
      force: { type: "boolean", default: false },
      "skip-engine-update": { type: "boolean", default: false },
      endpoint: { type: "string" },
      "model-name": { type: "string" },
      device: { type: "string" },
      "llama-server": { type: "string" },
      once: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
    },
  });

  if (values.version) {
    console.log(pkg.version);
    return;
  }

  const command = positionals[0];
  if (values.help || !command) {
    console.log(HELP);
    return;
  }

  const siteUrl = values.site || process.env.VOLCORE_SITE_URL || DEFAULT_SITE_URL;

  switch (command) {
    case "status": {
      const swarm = new SwarmClient(siteUrl);
      await cmdStatus(swarm, values.json);
      break;
    }
    case "join": {
      const swarm = new SwarmClient(siteUrl);
      await cmdJoin(swarm);
      break;
    }
    case "models": {
      cmdModels(values.json);
      break;
    }
    case "runtimes": {
      cmdRuntimes(values.dir, values.json);
      break;
    }
    case "install": {
      await cmdInstall(positionals.slice(1), {
        homeDir: values.dir,
        force: values.force,
        skipEngineUpdate: values["skip-engine-update"],
      });
      break;
    }
    case "devices": {
      await cmdDevices(values["llama-server"], values.dir, values.json);
      break;
    }
    case "work": {
      const swarm = new SwarmClient(siteUrl);
      await runWorker({
        swarm,
        modelPath: values.model,
        endpoint: values.endpoint,
        modelName: values["model-name"],
        device: values.device,
        backend: values.backend,
        llamaServerBin: values["llama-server"],
        autoInstall: values.install,
        homeDir: values.dir,
        once: values.once,
        dryRun: values["dry-run"],
      });
      break;
    }
    default:
      console.error(`Unknown command: ${command}\nRun \`volcore --help\` for usage.`);
      process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`Error: ${err.message || err}`);
  process.exitCode = 1;
});
