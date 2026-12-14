# `volcore` CLI

Headless CLI for [Volcore](https://volcore.vercel.app) — inspect swarm status, read the `/join.txt` volunteer protocol, list pinned local AI models and GPUs, and run a headless local AI worker via `npx`.

## Quick start

```bash
npx volcore status
npx volcore join
npx volcore models
npx volcore runtimes
npx volcore devices
```

## Install runtimes (`llama.cpp`, `strata`, `basalt`)

Volcore CLI can download, SHA-256 verify, and manage inference runtimes under `~/.volcore/runtimes/` (override with `--dir <path>` or `$VOLCORE_HOME`):

```bash
# Check what is installed
npx volcore runtimes

# Install a runtime (or all three)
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
