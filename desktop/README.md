# Volcore Host

Volcore Host runs Local AI for personal inference and swarm volunteering on Windows, Linux, and macOS.

| Platform | Desktop packages | Managed llama.cpp |
| --- | --- | --- |
| Windows x64 / ARM64 | Windows installers | Vulkan |
| Linux x64 / ARM64 | `.deb`, AppImage | Vulkan |
| macOS 13.3+ Apple silicon | `.dmg`, `.app` | Metal |
| macOS 13.3+ Intel | `.dmg`, `.app` | CPU |

## Features

- **Hardware and metrics:** Reports system hardware and usage where supported. Local AI lists the devices reported by the selected inference runtime.
- **Sandboxed marketplace jobs (Windows):** Verifies signed job offers, runs workloads inside an isolated WSL2 + Podman sandbox, and displays earnings and payout onboarding.
- **Local AI (non-paid):** Installs and verifies `llama.cpp` inside app storage for private personal inference (local chat + OpenAI-compatible API) or volunteering GPU capacity for public swarm tasks.
- **Schedules:** Use time windows for swarm volunteering. Idle-triggered schedules are available on Windows and macOS.
- **Windows marketplace controls:** Resource limits, temperature and fullscreen guards, and optional Salad backup.

## Run in development

Install Node.js, Rust, and the [Tauri system prerequisites](https://tauri.app/start/prerequisites/). On Ubuntu 24.04, install the desktop and runtime dependencies with:

```bash
sudo apt-get install build-essential pkg-config libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev libssl-dev libxdo-dev libvulkan1 patchelf
```

```bash
npm ci
npm run tauri dev
```

The swarm defaults to `https://volcore.vercel.app`. Set `VITE_VOLCORE_SITE_URL=http://localhost:3000` for a local website. Windows marketplace coordination defaults to `http://localhost:3001` in development.

## Production build

On Linux or macOS, run `npm ci` followed by `npm run tauri build` from `desktop/` on the target OS and architecture. Packages are written to `src-tauri/target/release/bundle/`. Linux GPU inference and volunteering require a supported Vulkan driver. On Intel Macs, the managed llama.cpp build supports CPU inference. Public macOS distribution requires Developer ID signing and notarization.

The [Linux and macOS workflow](../.github/workflows/linux-macos.yml) builds all four native targets and produces a portable CLI npm archive. It can be run manually from GitHub Actions. Its macOS artifacts use ad-hoc signing for development.

For Windows marketplace releases:

1. Build the WSL2 sandbox image (`powershell -File sandbox\build.ps1` from repo root).
2. Set build-time environment variables:
   - `VOLCORE_JOB_PUBKEY` — Ed25519 public key(s) for verifying signed job offers.
   - `VITE_VOLCORE_SERVER_URL` — `https://` URL of the Volcore coordination server.
   - `VITE_VOLCORE_SITE_URL` — `https://` URL of the Volcore swarm website (defaults to `https://volcore.vercel.app`).
3. Run `npm run tauri build` from `desktop/`.
