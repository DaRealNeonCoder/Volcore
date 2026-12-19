import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const BACKENDS = {
  "llama-cpp": {
    id: "llama-cpp",
    label: "llama.cpp",
    description: "Universal GGUF runtime (default, broad GPU/CPU support)",
    repoUrl: "https://github.com/ggml-org/llama.cpp/releases/tag/b12655",
    aliases: ["llama", "llama.cpp", "llama-cpp", "llamacpp", "llama-server"],
    binaryName: (platform = process.platform) =>
      platform === "win32" ? "llama-server.exe" : "llama-server",
    pathBinaryName: (platform = process.platform) =>
      platform === "win32" ? "llama-server.exe" : "llama-server",
  },
  strata: {
    id: "strata",
    label: "Strata",
    description: "MoE-optimized engine for large models on consumer hardware",
    repoUrl: "https://github.com/Niko1221/Strata",
    aliases: ["strata"],
    binaryName: (platform = process.platform) =>
      platform === "win32" ? "bin/strata.cmd" : "bin/strata",
    pathBinaryName: (platform = process.platform) =>
      platform === "win32" ? "strata.cmd" : "strata",
  },
  basalt: {
    id: "basalt",
    label: "Basalt",
    description: "Blackwell-optimized (SM 12.0+) MoE inference engine",
    repoUrl: "https://github.com/jesdga95/basalt",
    aliases: ["basalt"],
    binaryName: (platform = process.platform) =>
      platform === "win32" ? "bin/basalt.exe" : "bin/basalt",
    pathBinaryName: (platform = process.platform) =>
      platform === "win32" ? "basalt.exe" : "basalt",
  },
};

export const BACKEND_IDS = Object.keys(BACKENDS);

/**
 * Pinned runtime builds matching desktop/src-tauri/src/local_ai/runtime.rs.
 */
const SPECS = {
  "llama-cpp": {
    "win32:x64": {
      label: "Windows x64 Vulkan · b12655",
      url: "https://github.com/ggml-org/llama.cpp/releases/download/b12655/llama-b12655-bin-win-vulkan-x64.zip",
      file: "llama-b12655-bin-win-vulkan-x64.zip",
      bytes: 38_940_888,
      sha256: "099382dff04050afd8f86e01f40c2c7f914117ba0bc21a78dea92a7f3cfca4c5",
      binary: "llama-server.exe",
    },
    "win32:arm64": {
      label: "Windows ARM64 Vulkan · b12655",
      url: "https://github.com/ggml-org/llama.cpp/releases/download/b12655/llama-b12655-bin-win-vulkan-arm64.zip",
      file: "llama-b12655-bin-win-vulkan-arm64.zip",
      bytes: 26_602_783,
      sha256: "0fb4b6640a4761eae9c63f65b22523a3b0b8469230d6fa5c2399d4892db4f326",
      binary: "llama-server.exe",
    },
    "linux:x64": {
      label: "Linux x64 Vulkan · b12655",
      url: "https://github.com/ggml-org/llama.cpp/releases/download/b12655/llama-b12655-bin-ubuntu-vulkan-x64.tar.gz",
      file: "llama-b12655-bin-ubuntu-vulkan-x64.tar.gz",
      bytes: 36_974_258,
      sha256: "5b495fb0ec0ba5c7cf9e342fb2222b0ccea8a6d3a591c7a7331d4dd53c251c39",
      binary: "llama-server",
    },
    "linux:arm64": {
      label: "Linux ARM64 Vulkan · b12655",
      url: "https://github.com/ggml-org/llama.cpp/releases/download/b12655/llama-b12655-bin-ubuntu-vulkan-arm64.tar.gz",
      file: "llama-b12655-bin-ubuntu-vulkan-arm64.tar.gz",
      bytes: 29_932_564,
      sha256: "a77db63e16354500e7d9aadb52f0a15d8dac715e5bb4a23d08da3796f5831edd",
      binary: "llama-server",
    },
    "darwin:arm64": {
      label: "macOS Apple silicon Metal · b12655",
      url: "https://github.com/ggml-org/llama.cpp/releases/download/b12655/llama-b12655-bin-macos-arm64.tar.gz",
      file: "llama-b12655-bin-macos-arm64.tar.gz",
      bytes: 16_646_909,
      sha256: "03278e8ea62d83d89c9be49f7058d4dbc8a73948a94b77ef6f489e246cba2ae0",
      binary: "llama-server",
    },
    "darwin:x64": {
      label: "macOS Intel · b12655",
      url: "https://github.com/ggml-org/llama.cpp/releases/download/b12655/llama-b12655-bin-macos-x64.tar.gz",
      file: "llama-b12655-bin-macos-x64.tar.gz",
      bytes: 12_435_866,
      sha256: "3f89f56ffdddbf7caffdaed62afe64c169304f6398e3b81c61d56c0dc242897d",
      binary: "llama-server",
    },
  },
  strata: {
    "win32:x64": {
      label: "Windows x64 · v0.2.29",
      url: "https://github.com/Niko1221/Strata/releases/download/v0.2.29/strata-control-0.1.78-windows-x86_64.zip",
      file: "strata-control-0.1.78-windows-x86_64.zip",
      bytes: 63_667_055,
      sha256: "012ab7bbba0b38a5f1fec7d7a5bf902e6d3828bca35d6c20148a8f5cfc59ec0d",
      binary: "bin/strata.cmd",
    },
    "linux:x64": {
      label: "Linux x64 · v0.2.29",
      url: "https://github.com/Niko1221/Strata/releases/download/v0.2.29/strata-control-0.1.78-linux-x86_64.tar.gz",
      file: "strata-control-0.1.78-linux-x86_64.tar.gz",
      bytes: 96_682_154,
      sha256: "5b240a63b304ef15f5d02eb7997ff4a3a58aaa01675b412de74243d9f169eaa8",
      binary: "bin/strata",
    },
    "linux:arm64": {
      label: "Linux ARM64 · v0.2.29",
      url: "https://github.com/Niko1221/Strata/releases/download/v0.2.29/strata-control-0.1.77-linux-aarch64.tar.gz",
      file: "strata-control-0.1.77-linux-aarch64.tar.gz",
      bytes: 80_234_932,
      sha256: "fb5e57d9274defe7e565dd8b5f84c2614844e1bee30a9429e7761795526859bb",
      binary: "bin/strata",
    },
    "darwin:arm64": {
      label: "macOS Apple silicon · v0.2.29",
      url: "https://github.com/Niko1221/Strata/releases/download/v0.2.29/strata-control-0.1.77-macos-arm64.tar.gz",
      file: "strata-control-0.1.77-macos-arm64.tar.gz",
      bytes: 43_839_840,
      sha256: "0bc5d71cad5a5a1ec324878bb16538413d9d5725e549c46a070baafdb90f7566",
      binary: "bin/strata",
    },
  },
  basalt: {
    "win32:x64": {
      label: "Windows x64 · v0.7.3",
      url: "https://github.com/jesdga95/basalt/releases/download/v0.7.3/basalt-v0.7.3-windows-x64.zip",
      file: "basalt-v0.7.3-windows-x64.zip",
      bytes: 81_687_865,
      sha256: "7da2e73c36262bec8d7d320eea5ac13eb8257989ff031332bd4975535ab11fbb",
      binary: "bin/basalt.exe",
    },
    "win32:arm64": {
      label: "Windows ARM64 · v0.7.3",
      url: "https://github.com/jesdga95/basalt/releases/download/v0.7.3/basalt-v0.7.3-windows-arm64.zip",
      file: "basalt-v0.7.3-windows-arm64.zip",
      bytes: 79_877_272,
      sha256: "41f47ed9a24d52bc97226d28ab87836b063488d0d574c680ef182e3ee421e87b",
      binary: "bin/basalt.exe",
    },
    "linux:x64": {
      label: "Linux x64 · v0.7.3",
      url: "https://github.com/jesdga95/basalt/releases/download/v0.7.3/basalt-v0.7.3-linux-x64.tar.gz",
      file: "basalt-v0.7.3-linux-x64.tar.gz",
      bytes: 84_640_150,
      sha256: "800395a6520157e02096d9397548e8da0f492077e13b4c8fbc409659132852a3",
      binary: "bin/basalt",
    },
    "linux:arm64": {
      label: "Linux ARM64 · v0.7.3",
      url: "https://github.com/jesdga95/basalt/releases/download/v0.7.3/basalt-v0.7.3-linux-arm64.tar.gz",
      file: "basalt-v0.7.3-linux-arm64.tar.gz",
      bytes: 82_764_290,
      sha256: "1a325d51989301e7b1d88ceb0cd96084d939b0511259c461e49722657210b20a",
      binary: "bin/basalt",
    },
  },
};

export function normalizeBackendId(input) {
  const key = String(input || "").trim().toLowerCase();
  for (const backend of Object.values(BACKENDS)) {
    if (backend.id === key || backend.aliases.includes(key)) {
      return backend.id;
    }
  }
  throw new Error(
    `Unknown runtime "${input}". Supported runtimes: llama.cpp, strata, basalt.`
  );
}

export function getRuntimeSpec(
  backendInput,
  platform = process.platform,
  arch = process.arch
) {
  const id = normalizeBackendId(backendInput);
  return SPECS[id]?.[`${platform}:${arch}`] || null;
}

export function getVolcoreHome(overrideDir) {
  if (overrideDir) return path.resolve(overrideDir);
  if (process.env.VOLCORE_HOME) return path.resolve(process.env.VOLCORE_HOME);
  return path.join(os.homedir(), ".volcore");
}

export function getManagedDir(backendInput, homeDir) {
  const id = normalizeBackendId(backendInput);
  return path.join(getVolcoreHome(homeDir), "runtimes", id);
}

function isFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

export function resolveRuntime(
  backendInput,
  { explicitBin, homeDir, pathEnv = process.env.PATH, platform = process.platform } = {}
) {
  const id = normalizeBackendId(backendInput);
  const backend = BACKENDS[id];

  if (explicitBin) {
    return {
      backend: id,
      program: explicitBin,
      origin: "explicit",
    };
  }

  const managedDir = getManagedDir(id, homeDir);
  const managedCandidate = path.join(managedDir, backend.binaryName(platform));
  if (isFile(managedCandidate)) {
    return {
      backend: id,
      program: managedCandidate,
      origin: "managed",
    };
  }

  const pathBin = backend.pathBinaryName(platform);
  const sep = platform === "win32" ? ";" : ":";
  for (const dir of String(pathEnv || "").split(sep)) {
    if (!dir) continue;
    const candidate = path.join(dir, pathBin);
    if (isFile(candidate)) {
      return {
        backend: id,
        program: candidate,
        origin: "path",
      };
    }
  }

  return null;
}

export function listRuntimes({ homeDir, platform = process.platform, arch = process.arch } = {}) {
  return BACKEND_IDS.map((id) => {
    const backend = BACKENDS[id];
    const resolved = resolveRuntime(id, { homeDir, platform });
    const spec = getRuntimeSpec(id, platform, arch);
    return {
      id,
      label: backend.label,
      description: backend.description,
      repoUrl: backend.repoUrl,
      installed: Boolean(resolved),
      origin: resolved?.origin || null,
      program: resolved?.program || null,
      canInstall: Boolean(spec),
      downloadLabel: spec?.label || null,
      downloadBytes: spec?.bytes || null,
    };
  });
}

export function safeArchiveEntry(raw) {
  const trimmed = String(raw || "").replace(/\r$/, "");
  const stripped = trimmed.replace(/[\\/]+$/, "");
  if (
    !stripped ||
    stripped.startsWith("/") ||
    stripped.startsWith("\\") ||
    stripped.includes("\0") ||
    stripped.includes(":")
  ) {
    return false;
  }
  return stripped
    .split(/[\\/]/)
    .every((seg) => seg.length > 0 && seg !== "." && seg !== "..");
}

export function validateTarListing(tfStdout, tvfStdout) {
  let count = 0;
  for (const rawLine of String(tfStdout || "").split(/\r?\n/)) {
    const entry = rawLine.trim();
    if (!entry) continue;
    if (!safeArchiveEntry(entry)) {
      throw new Error(`Runtime archive contains an unsafe file path: ${entry}`);
    }
    count += 1;
  }
  if (count === 0) {
    throw new Error("Runtime archive is empty.");
  }
  for (const rawLine of String(tvfStdout || "").split(/\r?\n/)) {
    const entry = rawLine.trim();
    if (!entry) continue;
    const kind = entry[0];
    if (kind !== "-" && kind !== "d" && kind !== "l") {
      throw new Error(`Runtime archive contains unsupported entry type: ${entry}`);
    }
    if (kind === "l") {
      const arrowIdx = entry.lastIndexOf(" -> ");
      if (arrowIdx === -1) {
        throw new Error(`Runtime archive contains malformed symlink: ${entry}`);
      }
      const target = entry.slice(arrowIdx + 4).trim();
      if (
        !target ||
        target.startsWith("/") ||
        target.startsWith("\\") ||
        target.includes("\0") ||
        target.includes(":")
      ) {
        throw new Error(`Runtime archive contains unsafe symlink target: ${target}`);
      }
      const beforeArrow = entry.slice(0, arrowIdx).trimEnd();
      const linkPath = beforeArrow.split(/\s+/).pop() || "";
      const resolved = path.posix.normalize(
        path.posix.join(path.posix.dirname(linkPath), target.replace(/\\/g, "/"))
      );
      if (resolved === ".." || resolved.startsWith("../") || path.posix.isAbsolute(resolved)) {
        throw new Error(`Runtime archive contains escaping symlink target: ${linkPath} -> ${target}`);
      }
    }
  }
}

function tarBinary(platform = process.platform) {
  if (platform === "win32") {
    const root = process.env.SystemRoot || "C:\\Windows";
    return path.join(root, "System32", "tar.exe");
  }
  return "tar";
}

function locateBinaryDir(stagingDir, binaryRelPath) {
  if (isFile(path.join(stagingDir, binaryRelPath))) {
    return stagingDir;
  }
  for (const entry of fs.readdirSync(stagingDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(stagingDir, entry.name);
    if (isFile(path.join(candidate, binaryRelPath))) {
      return candidate;
    }
  }
  throw new Error(`Runtime archive did not contain ${binaryRelPath}.`);
}

async function downloadVerified(url, destPath, expectedSha256, label, log) {
  if (!url.startsWith("https://")) {
    throw new Error(`Refusing non-HTTPS download URL: ${url}`);
  }
  if (!/^[a-f0-9]{64}$/i.test(expectedSha256)) {
    throw new Error("Invalid SHA-256 specification.");
  }

  const partPath = `${destPath}.part`;
  fs.mkdirSync(path.dirname(destPath), { recursive: true });

  const maxAttempts = 3;
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (attempt === 1) {
      log(`Downloading ${label} from ${url}...`);
    } else {
      log(`Retrying download (${attempt}/${maxAttempts}) for ${label}...`);
    }
    try {
      const res = await fetch(url, { redirect: "follow" });
      if (!res.ok || !res.body) {
        throw new Error(`Download failed with HTTP ${res.status} for ${url}`);
      }

      const total = Number(res.headers.get("content-length") || 0);
      const hash = crypto.createHash("sha256");
      const out = fs.createWriteStream(partPath);
      let downloaded = 0;
      let lastLoggedPct = -10;

      try {
        for await (const chunk of res.body) {
          hash.update(chunk);
          downloaded += chunk.length;
          if (!out.write(chunk)) {
            await new Promise((resolve) => out.once("drain", resolve));
          }
          if (total > 0) {
            const pct = Math.floor((downloaded / total) * 100);
            if (pct >= lastLoggedPct + 20) {
              lastLoggedPct = pct;
              log(
                `  ${pct}% (${(downloaded / 1e6).toFixed(1)} / ${(total / 1e6).toFixed(1)} MB)`
              );
            }
          }
        }
        await new Promise((resolve, reject) => {
          out.end((err) => (err ? reject(err) : resolve()));
        });
      } catch (err) {
        out.destroy();
        fs.rmSync(partPath, { force: true });
        throw err;
      }

      const actualSha = hash.digest("hex");
      if (actualSha.toLowerCase() !== expectedSha256.toLowerCase()) {
        fs.rmSync(partPath, { force: true });
        throw new Error(
          `SHA-256 mismatch for ${label}: expected ${expectedSha256}, got ${actualSha}.`
        );
      }

      fs.renameSync(partPath, destPath);
      log(`Verified SHA-256 (${actualSha.slice(0, 12)}...).`);
      return;
    } catch (err) {
      lastErr = err;
      const cause = err?.cause?.message || err?.cause?.code || "";
      if (attempt < maxAttempts && !String(err?.message || "").includes("SHA-256 mismatch")) {
        log(`  Download attempt ${attempt} failed: ${err.message}${cause ? ` (${cause})` : ""}`);
        await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
        continue;
      }
      throw new Error(
        `${err.message || err}${cause ? ` (${cause})` : ""}`
      );
    }
  }
  throw lastErr;
}

async function extractVerifiedArchive(archivePath, runtimesRoot, installDir, binaryRelPath, id) {
  const tar = tarBinary();
  const { stdout: tfOut } = await execFileAsync(tar, ["-tf", archivePath], {
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
  const { stdout: tvfOut } = await execFileAsync(tar, ["-tvf", archivePath], {
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
  validateTarListing(tfOut, tvfOut);

  const stagingDir = path.join(runtimesRoot, `${id}.staging`);
  const backupDir = path.join(runtimesRoot, `${id}.backup`);
  fs.rmSync(stagingDir, { recursive: true, force: true });
  fs.mkdirSync(stagingDir, { recursive: true });

  try {
    await execFileAsync(tar, ["-xf", archivePath, "-C", stagingDir], {
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
    });
    const sourceDir = locateBinaryDir(stagingDir, binaryRelPath);

    fs.rmSync(backupDir, { recursive: true, force: true });
    let movedOld = false;
    if (fs.existsSync(installDir)) {
      fs.renameSync(installDir, backupDir);
      movedOld = true;
    }

    try {
      fs.renameSync(sourceDir, installDir);
    } catch (err) {
      if (movedOld) {
        fs.renameSync(backupDir, installDir);
      }
      throw err;
    }

    if (movedOld) {
      fs.rmSync(backupDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}

export async function installRuntime(
  backendInput,
  {
    homeDir,
    force = false,
    skipEngineUpdate = false,
    log = console.log,
    platform = process.platform,
    arch = process.arch,
  } = {}
) {
  const id = normalizeBackendId(backendInput);
  const backend = BACKENDS[id];
  const spec = getRuntimeSpec(id, platform, arch);
  if (!spec) {
    throw new Error(
      `No pinned ${backend.label} build is available for ${platform}/${arch}. See ${backend.repoUrl}`
    );
  }

  const installDir = getManagedDir(id, homeDir);
  const binaryPath = path.join(installDir, spec.binary);

  if (!force && isFile(binaryPath)) {
    log(`${backend.label} is already installed at ${binaryPath} (use --force to reinstall).`);
    return { backend: id, program: binaryPath, installDir, alreadyInstalled: true };
  }

  const runtimesRoot = path.dirname(installDir);
  fs.mkdirSync(runtimesRoot, { recursive: true });
  const archivePath = path.join(runtimesRoot, spec.file);

  try {
    await downloadVerified(spec.url, archivePath, spec.sha256, `${backend.label} (${spec.label})`, log);
    log(`Extracting ${backend.label} to ${installDir}...`);
    await extractVerifiedArchive(archivePath, runtimesRoot, installDir, spec.binary, id);
  } finally {
    fs.rmSync(archivePath, { force: true });
  }

  if (platform !== "win32" && isFile(binaryPath)) {
    try {
      fs.chmodSync(binaryPath, 0o755);
    } catch {
      // ignore chmod errors
    }
  }

  if (id === "strata" && !skipEngineUpdate) {
    log("Running `strata update` to install Strata GPU inference engine...");
    try {
      if (platform === "win32") {
        await execFileAsync("cmd.exe", ["/C", binaryPath, "update"], {
          cwd: installDir,
          timeout: 300_000,
          maxBuffer: 16 * 1024 * 1024,
          windowsHide: true,
        });
      } else {
        await execFileAsync(binaryPath, ["update"], {
          cwd: installDir,
          timeout: 300_000,
          maxBuffer: 16 * 1024 * 1024,
        });
      }
      log("Strata inference engine installed.");
    } catch (err) {
      const detail = err?.stderr?.trim() || err?.stdout?.trim() || err?.message || String(err);
      throw new Error(`Strata engine install failed: ${detail}`);
    }
  }

  log(`Installed ${backend.label} at ${binaryPath}`);
  return { backend: id, program: binaryPath, installDir, alreadyInstalled: false };
}
