# Volcore Implementation Plan

## Phase 1: Hardware Re-verification Feature

### 1.1 Backend (Tauri/Rust)
- [ ] Add `reverify_hardware` command (same as `detect_hardware` but can be called anytime)
- [ ] Add `get_hardware_fingerprint` command to create a unique hardware identifier
- [ ] Store last known hardware fingerprint for comparison

### 1.2 Frontend (React/TypeScript)
- [ ] Add `reverifyHardware()` function in `hardware.ts` service
- [ ] Add "Re-verify Hardware" button in Settings page
- [ ] Add hardware check before starting sharing (in `setSharingState`)
- [ ] Show warning if hardware changed since last verification
- [ ] Store hardware fingerprint in preferences

## Phase 2: Replace Demo Stubs with Real Implementation

### 2.1 Backend - Job Execution Engine
- [ ] Add Tauri commands for:
  - `start_job` - Execute a Python script with resource limits
  - `stop_job` - Terminate a running job
  - `get_job_status` - Get job progress/logs
  - `list_jobs` - List running/queued jobs
- [ ] Implement job sandboxing (resource limits, temp monitoring)
- [ ] Add Python execution with GPU support (CUDA detection)
- [ ] Implement job lifecycle management

### 2.2 Frontend - Real Provider Implementation
- [ ] Create `RealProvider` class implementing `SimulatedProvider` interface
- [ ] Replace `simulatedProvider` with real implementation when not in demo mode
- [ ] Add job submission UI for renters (marketplace)
- [ ] Add job monitoring for providers
- [ ] Implement billing/payout tracking

### 2.3 Marketplace Integration
- [ ] Connect website marketplace to desktop provider
- [ ] Implement job matching (renter finds provider)
- [ ] Add WebRTC or similar for job communication
- [ ] Implement escrow/billing system

## Phase 3: Security & Polish
- [x] Job sandboxing: dedicated WSL2 VM + hardened podman containers (see SECURITY.md)
- [x] Ed25519-signed job manifests, digest-pinned images, replay protection
- [x] Provider authentication (per-machine secret in Windows Credential Manager)
- [x] Renter endpoints scoped per renter (website backend only)
- [x] Egress firewall (no host/LAN/metadata/SMTP), resource limits, RAM-only scratch
- [x] Tamper detection, quarantine and payout hold; trust score and tiers
- [ ] Website backend: call /api/renter/* with VOLCORE_INTERNAL_API_KEY for signed-in users
- [ ] Move server state to a database before scaling past one instance
- [ ] Verified tier onboarding (vetted datacenter partners)
- [ ] Payment processing for payouts
- [ ] Job output files (beyond stdout/stderr)

---

## Current Architecture

### Desktop App (Tauri + React)
- `main.rs` - Tauri backend with `detect_hardware` command
- `App.tsx` - Main React app with demo provider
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
- `desktop/src-tauri/src/job_manager.rs` - Job execution engine
- `desktop/src/services/realProvider.ts` - Real provider implementation
- `desktop/src/services/billing.ts` - Billing/payout tracking

### Modified Files
- `desktop/src-tauri/src/main.rs` - Add new Tauri commands
- `desktop/src/services/hardware.ts` - Add re-verification
- `desktop/src/App.tsx` - Add hardware check before sharing, integrate real provider
- `desktop/src/types.ts` - Add new types for jobs, billing
- `website/app/marketplace/*` - Connect to real provider
- `website/app/provider/*` - Real provider dashboard