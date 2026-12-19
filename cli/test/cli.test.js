import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import { parseSiteOrigin, SwarmClient } from "../src/swarm.js";
import { parseDevicesOutput } from "../src/devices.js";
import { runWorker } from "../src/worker.js";
import {
  getManagedDir,
  getRuntimeSpec,
  normalizeBackendId,
  resolveRuntime,
  safeArchiveEntry,
  validateTarListing,
} from "../src/runtime.js";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.join(__dirname, "../bin/volcore.js");

test("parseSiteOrigin accepts HTTPS and loopback HTTP, rejects insecure remote HTTP", () => {
  assert.equal(parseSiteOrigin("https://volcore.vercel.app"), "https://volcore.vercel.app");
  assert.equal(parseSiteOrigin("http://localhost:3000"), "http://localhost:3000");
  assert.equal(parseSiteOrigin("http://127.0.0.1:3000"), "http://127.0.0.1:3000");
  assert.throws(() => parseSiteOrigin("http://example.com"));
  assert.throws(() => parseSiteOrigin("https://volcore.vercel.app/extra"));
  assert.throws(() => parseSiteOrigin("not-a-url"));
});

test("parseDevicesOutput parses llama-server --list-devices output", () => {
  const sample = [
    "Available devices:",
    "  Vulkan0: NVIDIA GeForce RTX 4080 (16376 MiB, 14820 MiB free)",
    "  CUDA0: NVIDIA GeForce RTX 3090 (24576 MiB, 22100 MiB free)",
  ].join("\n");
  const devices = parseDevicesOutput(sample);
  assert.equal(devices.length, 2);
  assert.deepEqual(devices[0], {
    id: "Vulkan0",
    name: "NVIDIA GeForce RTX 4080",
    totalMib: 16376,
    freeMib: 14820,
  });
  assert.equal(devices[1].id, "CUDA0");
  assert.equal(devices[1].freeMib, 22100);
});

test("CLI --version, --help, and models --json work", async () => {
  const { stdout: ver } = await execFileAsync(process.execPath, [BIN, "--version"]);
  assert.match(ver.trim(), /^\d+\.\d+\.\d+$/);

  const { stdout: help } = await execFileAsync(process.execPath, [BIN, "--help"]);
  assert.match(help, /npx volcore <command>/);

  const { stdout: modelsRaw } = await execFileAsync(process.execPath, [BIN, "models", "--json"]);
  const models = JSON.parse(modelsRaw);
  assert.ok(Array.isArray(models) && models.length >= 4);
  assert.equal(models[0].name, "Qwen2.5-1.5B-Instruct");
});

test("runWorker completes one assignment end-to-end against mock coordinator + inference server", async () => {
  let submittedBody = null;
  let claimedAuth = null;

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const bodyText = Buffer.concat(chunks).toString("utf8");
    const body = bodyText ? JSON.parse(bodyText) : null;

    res.setHeader("Content-Type", "application/json");
    if (req.url === "/api/swarm/status") {
      res.end(JSON.stringify({ task: { id: "task-1", title: "Test Task", state: "active" } }));
      return;
    }
    if (req.url === "/api/swarm/work/claim") {
      claimedAuth = req.headers.authorization;
      res.end(
        JSON.stringify({
          assignment: {
            id: "asgn-1",
            taskId: "task-1",
            brief: "Verify 2+2=4",
            stage: 1,
            prior: [],
          },
        })
      );
      return;
    }
    if (req.url === "/api/swarm/work/submit") {
      submittedBody = body;
      res.end(JSON.stringify({ receipt: "rcpt-123" }));
      return;
    }
    if (req.url === "/v1/chat/completions") {
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  outcome: "completed",
                  report: "2+2 equals 4.",
                  evidence: "Verified arithmetic.",
                }),
              },
            },
          ],
        })
      );
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: "not found" }));
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const swarm = new SwarmClient(baseUrl);
    const logs = [];
    const result = await runWorker({
      swarm,
      endpoint: baseUrl,
      modelName: "mock-model",
      once: true,
      log: (m) => logs.push(m),
    });

    assert.equal(result.completed, 1);
    assert.ok(claimedAuth && claimedAuth.startsWith("Bearer "));
    assert.equal(submittedBody.outcome, "completed");
    assert.equal(submittedBody.report, "2+2 equals 4.");
    assert.match(submittedBody.evidence, /Verified arithmetic\./);
    assert.match(submittedBody.evidence, /volcore-cli/);
  } finally {
    server.close();
  }
});

test("runtime specs, aliases, and archive safety validation work", () => {
  assert.equal(normalizeBackendId("llama.cpp"), "llama-cpp");
  assert.equal(normalizeBackendId("llama"), "llama-cpp");
  assert.equal(normalizeBackendId("Strata"), "strata");
  assert.equal(normalizeBackendId("BASALT"), "basalt");
  assert.throws(() => normalizeBackendId("unknown-rt"));

  for (const id of ["llama-cpp", "strata", "basalt"]) {
    for (const [platform, arch] of [
      ["win32", "x64"],
      ["linux", "x64"],
      ["linux", "arm64"],
      ...(id !== "basalt" ? [["darwin", "arm64"]] : []),
      ...(id === "llama-cpp" ? [["darwin", "x64"]] : []),
    ]) {
      const spec = getRuntimeSpec(id, platform, arch);
      assert.ok(spec, `missing spec for ${id} ${platform}/${arch}`);
      assert.match(spec.url, /^https:\/\//);
      assert.match(spec.sha256, /^[a-f0-9]{64}$/);
      assert.ok(spec.bytes > 1_000_000);
    }
  }

  assert.equal(safeArchiveEntry("bin/strata"), true);
  assert.equal(safeArchiveEntry("../evil"), false);
  assert.equal(safeArchiveEntry("/etc/passwd"), false);
  assert.equal(safeArchiveEntry("C:\\Windows\\evil.dll"), false);

  assert.doesNotThrow(() =>
    validateTarListing(
      "bin/strata\nlib/libfoo.so\nshare/terminfo/1/1178\n",
      "-rwxr-xr-x 0 0 0 100 Jan 01 00:00 bin/strata\nlrwxrwxrwx 0 0 0 0 Jan 01 00:00 lib/libfoo.so -> libfoo.so.1\nlrwxrwxrwx 0 0 0 0 Jan 01 00:00 share/terminfo/1/1178 -> ../a/adm1178\n"
    )
  );
  assert.throws(() =>
    validateTarListing(
      "lib/evil.so\n",
      "lrwxrwxrwx 0 0 0 0 Jan 01 00:00 lib/evil.so -> ../../etc/passwd\n"
    )
  );
});

test("resolveRuntime prefers explicit, then managed, then PATH; CLI runtimes --json works", async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "volcore-cli-rt-"));
  try {
    const pathDir = path.join(tmpRoot, "path-bin");
    fs.mkdirSync(pathDir, { recursive: true });
    const binName = process.platform === "win32" ? "llama-server.exe" : "llama-server";
    const pathBin = path.join(pathDir, binName);
    fs.writeFileSync(pathBin, "stub");

    const fromPath = resolveRuntime("llama.cpp", { homeDir: tmpRoot, pathEnv: pathDir });
    assert.equal(fromPath?.origin, "path");
    assert.equal(fromPath?.program, pathBin);

    const managedDir = getManagedDir("llama.cpp", tmpRoot);
    fs.mkdirSync(managedDir, { recursive: true });
    const managedBin = path.join(managedDir, binName);
    fs.writeFileSync(managedBin, "stub");

    const fromManaged = resolveRuntime("llama.cpp", { homeDir: tmpRoot, pathEnv: pathDir });
    assert.equal(fromManaged?.origin, "managed");
    assert.equal(fromManaged?.program, managedBin);

    const fromExplicit = resolveRuntime("llama.cpp", {
      explicitBin: "/custom/llama-server",
      homeDir: tmpRoot,
      pathEnv: pathDir,
    });
    assert.equal(fromExplicit?.origin, "explicit");
    assert.equal(fromExplicit?.program, "/custom/llama-server");

    const { stdout } = await execFileAsync(process.execPath, [
      BIN,
      "runtimes",
      "--dir",
      tmpRoot,
      "--json",
    ]);
    const parsed = JSON.parse(stdout);
    assert.equal(parsed.runtimes.length, 3);
    assert.equal(parsed.runtimes[0].id, "llama-cpp");
    assert.equal(parsed.runtimes[0].installed, true);
    assert.equal(parsed.runtimes[0].origin, "managed");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
