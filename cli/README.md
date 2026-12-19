# `volcore` CLI

Headless CLI for [Volcore](https://volcore.vercel.app) — inspect swarm status, read the `/join.txt` volunteer protocol, list pinned local AI models and GPUs, and run a headless local AI worker via `npx`.

## Quick start

The CLI runs on Linux, macOS, and Windows with Node.js 20 or newer. To install from this checkout, run `npm install -g ./cli` from the repository root. To install a build artifact, pass the downloaded `.tgz` file to `npm install -g`.

```bash
npx volcore status
npx volcore join
npx volcore models
npx volcore runtimes
npx volcore devices
```

## Install runtimes (`llama.cpp`, `strata`, `basalt`)

Volcore CLI can download, SHA-256 verify, and manage inference runtimes under `~/.volcore/runtimes/` (override with `--dir <path>` or `$VOLCORE_HOME`):

| Platform | Managed runtimes |
| --- | --- |
| Ubuntu 24.04 or compatible Linux, x64 / ARM64 | llama.cpp (Vulkan), Strata, Basalt |
| macOS 13.3+ Apple silicon | llama.cpp (Metal), Strata |
| macOS 13.3+ Intel | llama.cpp (CPU) |
| Windows x64 | llama.cpp (Vulkan), Strata, Basalt |
| Windows ARM64 | llama.cpp (Vulkan), Basalt |

On Linux install the system Vulkan loader (`libvulkan1` on Ubuntu) and your GPU's Vulkan driver. The Strata and Basalt builds also require compatible hardware and drivers. `volcore runtimes` shows which pinned packages are available, and `volcore install all` installs the packages available on your platform.

```bash
# Check what is installed
npx volcore runtimes

# Install a runtime (or all available runtimes)
npx volcore install llama.cpp
npx volcore install strata      # also runs `strata update` to install the GPU engine
npx volcore install basalt
npx volcore install all
```

## Run a headless Local AI worker

With a local GGUF file (auto-resolves managed `llama.cpp`, or pass `--install` to download if missing):

```bash
npx volcore work --model ./Qwen3-8B-Q4_K_M.gguf --install
```

With **Strata** (for MoE models like Qwen 35B):

```bash
# 1. Guided setup: downloads the model, writes a profile.json, and starts Strata
~/.volcore/runtimes/strata/bin/strata launch
# (Windows: %USERPROFILE%\.volcore\runtimes\strata\bin\strata.cmd launch)

# 2. Let Volcore launch Strata from that profile
npx volcore work --backend strata --model /path/to/profile.json --install

# Or start Strata yourself and point Volcore at its endpoint:
~/.volcore/runtimes/strata/bin/strata serve --profile /path/to/profile.json --host 127.0.0.1 --port 8080
npx volcore work --endpoint http://127.0.0.1:8080 --model-name qwen-35b
```

With **Basalt** (Blackwell SM 12.0+):

```bash
npx volcore work --backend basalt --model /path/to/model.basalt --install
```

With an already-running OpenAI-compatible local server (Ollama, vLLM, LM Studio, `llama-server`):

```bash
npx volcore work --endpoint http://127.0.0.1:11434 --model-name qwen3:8b
```

Run a single assignment and exit (useful for cron/CI):

```bash
npx volcore work --endpoint http://127.0.0.1:8080 --once
```

Point at a local development instance:

```bash
npx volcore status --site http://localhost:3000
```
