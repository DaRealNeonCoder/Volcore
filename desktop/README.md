# Volcore Host

Volcore Host is the Windows desktop application for contributing spare hardware to the Volcore marketplace and running Local AI (for swarm volunteering and personal inference).

## Features

- **Overview, Resources, Jobs, Earnings, Activity, Settings, and Local AI.**
- **Hardware verification & live metrics:** Reads real CPU, RAM, disk, network, and NVIDIA GPU metrics and enforces CPU/GPU temperature limits and fullscreen-app pausing.
- **Sandboxed marketplace jobs:** Verifies Ed25519-signed job offers, runs workloads inside an isolated WSL2 + Podman sandbox, reports completions, and displays live earnings and Stripe payout onboarding from the coordination server.
- **Local AI (non-paid):** Installs and verifies `llama.cpp` inside app storage for private personal inference (local chat + OpenAI-compatible API) or volunteering GPU capacity for public swarm tasks.
- **Schedules & Salad backup:** Time-window + idle automation rules and optional Salad backup management.

## Run in development

```bash
npm install
npm run tauri dev
```

In development, the host connects to `http://localhost:3001` for marketplace coordination (`VITE_VOLCORE_SERVER_URL`) and `http://localhost:3000` for swarm volunteering (`VITE_VOLCORE_SITE_URL`).

## Production build

1. Build the WSL2 sandbox image (`powershell -File sandbox\build.ps1` from repo root).
2. Set build-time environment variables:
   - `VOLCORE_JOB_PUBKEY` — Ed25519 public key(s) for verifying signed job offers.
   - `VITE_VOLCORE_SERVER_URL` — `https://` URL of the Volcore coordination server.
   - `VITE_VOLCORE_SITE_URL` — `https://` URL of the Volcore swarm website (defaults to `https://volcore.vercel.app`).
3. Run `npm run tauri build` from `desktop/`.
