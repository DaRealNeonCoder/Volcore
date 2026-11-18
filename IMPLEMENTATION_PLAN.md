# Volcore Implementation Plan

## Phase 1: Hardware Re-verification Feature

### 1.1 Backend (Tauri/Rust)
- [x] Add `reverify_hardware` command (fresh read; returns the fingerprint)
- [x] Add `get_hardware_fingerprint` command to create a unique hardware identifier (OS version and removable drives excluded)
- [x] Store last known hardware fingerprint for comparison (kept in the desktop preferences file, not the backend)

### 1.2 Frontend (React/TypeScript)
- [x] Add `reverifyHardware()` function in `hardware.ts` service
- [x] Add "Re-verify Hardware" button in Settings page (accepting a change saves the new fingerprint)
- [x] Add hardware check before starting sharing (in `setSharingState`; fails closed, also applies to Settings saves)
- [x] Show warning if hardware changed since last verification
- [x] Store hardware fingerprint in preferences

## Phase 2: Replace Demo Stubs with Real Implementation

### 2.1 Backend - Job Execution Engine
- [x] Tauri commands for signed offers: `submit_job_offer`, `cancel_job`, `get_job_status`, `list_jobs` (`desktop/src-tauri/src/lib.rs`). `start_job` and `stop_job` are not added on purpose: a host runs only offers the server has signed (SECURITY.md), so a command that runs an arbitrary script would skip that gate.
- [x] Implement job sandboxing (resource limits, temp monitoring): WSL2 VM + podman, RAM-only scratch (SECURITY.md). Covered by `sandbox/tests/e2e.py`, which needs a real WSL VM and was not re-run here.
- [x] Add Python execution with GPU support (CUDA detection): GPU jobs get `/dev/dxg` through CDI. Covered by the same e2e test.
- [x] Implement job lifecycle management: offered, running, then completed, failed, cancelled, declined or expired (`server/app.js`, `lib.rs`)

### 2.2 Frontend - Real Provider Implementation
- [x] Create `RealProvider` implementing `SimulatedProvider` (an object, not a class). Account, earnings, jobs and host metrics are real. Metrics are measured by `host_metrics` (`desktop/src-tauri/src/metrics.rs`): CPU, RAM, disk, network and GPU. Volcore's own share is the running job's allocation, because WSL2 shares one VM between all distros.
- [x] Replace `simulatedProvider` with real implementation when not in demo mode. In real mode `App.tsx` reads metrics, jobs, earnings and payout status from the real provider. Demo data is used only in demo mode.
- [x] Add job submission UI for renters (marketplace): `/dashboard/compute`, opened from a marketplace card with that host preselected.
- [x] Add job monitoring for providers. Real mode lists this machine's jobs from `list_jobs`, refreshed every 3 seconds.
- [x] Implement billing/payout tracking. Server ledger, per-job earnings, and payout accounts: a host starts Stripe Connect onboarding from Earnings (`payout_account_request`). Transfers are batched and tested with a fake Stripe. Not run against a real Stripe account yet.

### 2.3 Marketplace Integration
- [x] Connect website marketplace to desktop provider: the marketplace lists live hosts from the server, priced at the server's per-hour rates. Busy hosts show as limited.
- [x] Implement job matching (renter finds provider): the server picks an eligible host, verified tier first, then trust, with tests.
- [ ] Add WebRTC or similar for job communication. Decided for now: jobs use the existing WebSocket relay, so this stays open.
- [x] Implement escrow/billing system: renter credits are held when a host accepts a job and settled when it ends, with tests. Operators grant credits; card top-ups are not built.

## Phase 3: Security & Polish
- [x] Job sandboxing: dedicated WSL2 VM + hardened podman containers (see SECURITY.md)
- [x] Ed25519-signed job manifests, digest-pinned images, replay protection
- [x] Provider authentication (per-machine secret in Windows Credential Manager)
- [x] Renter endpoints scoped per renter (website backend only)
- [x] Egress firewall (no host/LAN/metadata/SMTP), resource limits, RAM-only scratch
- [x] Tamper detection, quarantine and payout hold; trust score and tiers
- [x] Website backend: call /api/renter/* with VOLCORE_INTERNAL_API_KEY for signed-in users (`website/lib/volcore-server.ts`, routes in `website/app/api/renter/`; website type-checks and server tests cover `/api/renter`)
- [x] Move server state to a database: SQLite via `node:sqlite` (`server/lib/db.js`, `server/lib/store.js`). Still one server process: live connections are in memory, so a shared store is needed before running two instances.
- [x] Verified tier onboarding (vetted datacenter partners): an admin creates an invite code (`POST /api/admin/invites`) and the partner redeems it in Settings. Choosing partners is a business decision, not code.
- [ ] Payment processing for payouts: transfers and onboarding are built and tested with a fake Stripe. Not run against Stripe. Needs your Stripe keys and a test host.
- [x] Job output files (beyond stdout/stderr): a job writes to `/out`, the VM packs it (max 50 files, 2 MiB, plain files only), the host app sends it, the server stores it, and the renter downloads it from the compute page. Tested in WSL (`sandbox/tests/e2e.py`, all checks pass) and in server tests (`server/test/outputs.test.js`).

## Salad backup (desktop, optional)
- [x] Stop Salad before a job and restart it after. A job waits until the GPU is idle (`desktop/src-tauri/src/salad.rs`, unit tests pass).
- [x] Watchdog: restarts Salad if it closes on its own, closes it if it returns during a job, and gives up after repeated closures.
- [x] Live test on this PC: stopping Salad took 13.7 s, restarting took 0.4 s, and Salad did not return during a 20 s job (SECURITY.md §4).
- [ ] `SaladBowl` is a LocalSystem service. Volcore does not stop it: that needs admin rights, and the app does not ask for them. Open: whether it keeps containers running while the Salad app is closed. If it does, a Volcore job is declined after 90 seconds, which is safe but earns less.
- [ ] Stopping Salad while one of its containers is running is untested. That needs a Salad job on this PC, and Volcore does not force one. Accepted as an open gap for now.

---

## Current Architecture

### Desktop App (Tauri + React)
- `main.rs` - Tauri backend with `detect_hardware` command
- `App.tsx` - Main React app. Demo data is used only in demo mode.
- `services/simulated.ts` - Demo provider implementation
- `services/contracts.ts` - Service interfaces
- `services/hardware.ts` - Hardware detection service

### Website (Next.js)
- Marketplace pages for GPU/CPU
- Provider dashboard (Devices, Earnings, Settings)
- Dashboard for renters (Compute, Favorites, Billing, Usage)

---

## Key Files to Modify

### New Files
- `desktop/src-tauri/src/lib.rs` - Job commands and `JobManager` (job_manager.rs was not created)
- `desktop/src/services/realProvider.ts` - Real provider implementation
- `desktop/src/services/earnings.ts` - Earnings view (billing.ts was not created)

### Modified Files
- `desktop/src-tauri/src/main.rs` - Add new Tauri commands
- `desktop/src/services/hardware.ts` - Add re-verification
- `desktop/src/App.tsx` - Add hardware check before sharing, integrate real provider
- `desktop/src/types.ts` - Add new types for jobs, billing
- `website/app/marketplace/*` - Connect to real provider
- `website/app/provider/*` - Real provider dashboard