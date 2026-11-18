# Volcore security model

Volcore runs renters' code on other people's PCs. Two things must hold:

1. **The host is protected from the job.** A job can't touch the host's files,
   programs, LAN or Windows, and can't use more than it was given.
2. **The job is protected from the host, as far as hardware allows.** On a home
   PC the owner has admin rights and can always read a VM's memory and disk.
   Nobody can fully stop that on consumer hardware (Salad and Vast.ai can't
   either). So we make it hard, detect it, and tell renters plainly.

Everything here uses mainstream, widely deployed parts: WSL2 (Hyper-V),
Debian stable, podman + crun, the kernel's seccomp/namespaces/cgroups,
nftables, Ed25519 and SHA-256. Nothing is custom crypto or a niche runtime.

## How a job runs

```
renter -> website backend --(internal key)--> server --(signed offer, WSS)--> desktop app
                                                                                 |
             verify signature, manifest, provider limits, replay, VM integrity <-+
                                                                                 |
             wsl.exe --exec volcore-run (no shell)  ->  "Volcore" WSL2 VM  ->  podman container
```

### 1. Server (`server/`)
- **Providers authenticate.** Each machine enrolls once and gets a random
  256-bit secret (stored in Windows Credential Manager on the host, SHA-256
  hashed on the server, compared in constant time). It's sent in the first
  WebSocket message, never in a URL. Unauthenticated sockets are closed.
- **Every job offer is signed** with Ed25519 over `"volcore-job-v1\n" || manifest`.
- **Renter endpoints are only callable by the website backend** (shared key) and
  are scoped to the renter it names: no one can list another renter's jobs,
  scripts or output. Inputs and env vars aren't kept after the offer is sent.
- A provider can only report results for jobs assigned to it.
- Rate limits on enrollment and renter calls; body and message size caps;
  restrictive CORS; no stack traces in responses.
- **Trust and quarantine.** New hosts start as `community` with trust 50.
  Completed jobs add trust, provider faults remove it. A tamper or integrity
  report quarantines the host, cancels its jobs and holds its payouts until an
  admin reviews (`/api/admin/...`). Hosts can be revoked.

### 2. Desktop app (`desktop/src-tauri/sandbox-core`)
A job reaches the VM only after passing, in order:
1. Ed25519 signature check against the public key(s) built into the app
   (`VOLCORE_JOB_PUBKEY`, comma-separated for key rotation).
2. Manifest validation: strict allow-lists, unknown fields rejected, image must
   be `docker.io|ghcr.io|nvcr.io/...@sha256:<digest>`, bounded command/env/inputs,
   resource ranges, offer freshness (max 10 min), addressed to this machine.
3. The host's own sharing limits (CPU, RAM, GPU, network). Oversized jobs are
   declined, never silently squeezed.
4. Replay protection: each job id runs once.
5. A health and integrity check of the VM right before launch: the SHA-256 of
   every security-relevant file in the VM must match what this app build
   shipped with, and no tamper event may be recorded.

Job arguments are passed as validated tokens; the command and env travel in a
tar stream on stdin, so nothing is ever parsed by a shell. Release builds refuse
to compile without a signing key and a sandbox image. The webview has a strict
CSP.

### 3. The VM (`sandbox/`)
A dedicated WSL2 distro built from Debian stable, imported from a tarball whose
SHA-256 is checked first.
- `wsl.conf`: no Windows drives mounted, Windows interop off (jobs can't launch
  `.exe`s), Windows PATH not appended, no systemd (light).
- Each job runs in podman with: `--userns=auto` (container root is an
  unprivileged UID on the VM), `--cap-drop=all`, `no-new-privileges`, the
  default seccomp profile, read-only root filesystem, `--init`, memory (no swap),
  CPU, PID, file-descriptor and wall-clock limits, OOM-kill priority, and a
  RAM-backed `/work` that is wiped when the job ends (renter files never touch
  the host's disk).
- Network: `none` by default (loopback only). Jobs granted `egress` get public
  internet through an nftables policy that blocks the host PC, the LAN and
  router, private/link-local/CGNAT ranges, cloud metadata, other jobs, every
  address local to the VM, SMTP ports, and caps new connections per second.
  DNS only goes through podman's resolver.
- GPU jobs get `/dev/dxg` plus WSL's GPU user-space libraries (read-only) via
  CDI. Non-GPU jobs see none of it.
- Only fully qualified, digest-pinned images; registry allow-list in
  `policy.json`; short-name aliases removed.
- Kernel log is unreadable from jobs (`dmesg_restrict`).
- **Output files.** A job returns what it writes to `/out`, a RAM-backed folder
  like `/work`. When the job ends, the sandbox packs `/out` for the host app.
  Only plain files with flat names come back, at most 50 files and 2 MiB in
  total. Links and subfolders are left out, and a set that breaks a limit is
  refused whole. A job whose sandbox was tampered with returns nothing. The
  server checks names and sizes and computes each hash itself. Only the renter
  who ran the job can download the files.
- **Tamper guard:** an interactive shell in the VM (`wsl -d Volcore`) stops
  running jobs, records a tamper event, and the app reports it so the server
  quarantines the host.

### 4. Salad backup (desktop, optional)
While Volcore is connected and no Volcore job is running, the desktop app can
run the owner's own Salad app so the GPU keeps earning. Salad is not part of
the sandbox: it is separate software the owner installed and signed in to.
- A Volcore job starts only after Salad is closed (its app and its WSL2
  distro; the Volcore distro is excluded by name) and every GPU uses at most
  1 GiB of memory. If that isn't reached within 90 seconds, the job is declined.
- Salad is started again when the job ends, and closed again if it comes back
  during a job. Salad that closes three times within ten minutes is left off.
- Nothing needs administrator rights, and no Windows service is stopped.
  Salad 1.9.29 installs a LocalSystem service, `SaladBowl`, which Volcore cannot
  stop without admin rights. In a live test it did not relaunch the Salad app
  during a job. The install and process paths were checked against that install.
  Salad's container distro was not running during the test, so stopping a busy
  distro is still unverified (`sandbox\spikes\salad-control.ps1 status` shows the state).

### 5. Billing and payouts (server)
Renters pay with prepaid credits. Operators add credits until card top-ups exist.
- When a host accepts a job, the job's maximum cost (time limit × hourly rate)
  is held from the renter's available credits. A job the renter cannot cover is
  refused before anything is sent to a host.
- When the job ends, the renter is charged the metered runtime at the hourly
  rate, never more than the hold, and the rest is released. CPU is $0.10 per
  hour and GPU $0.50 per hour (`server/app.js`).
- Nothing is charged for a job that never started or that failed because of the
  host: declined, expired, no result reported, or the host quarantined. Cancelling
  a job that is still waiting is free. Cancelling a running job charges the time it used.
- Host earnings are recorded per job. A quarantined host's earnings stay held
  until an operator clears the quarantine. Payouts are batched once at least $1
  is owed. Each batch uses its batch id as the payment idempotency key, so a
  retry cannot pay twice. In `dry_run` mode (the default) batches are recorded
  and no money moves.
- Stripe payouts need a connected account for each host. A host starts
  onboarding from the Earnings page, which gives a Stripe-hosted form. Until
  Stripe enables payouts on that account, its earnings stay pending. Live
  transfers have not been run against a real Stripe account.
- Each batch rounds down to whole cents, so up to $0.01 per batch is never paid.
- Card checkout for the demonstration listings is off. `/api/checkout` returns
  410, and the listing pages say they cannot be rented.

## What is tested

| Suite | Command | Covers |
|---|---|---|
| Sandbox end-to-end (real WSL VM, real jobs) | `python -I sandbox/tests/e2e.py` | VM config + file hashes, no drives, interop off, container privileges, read-only root, mount/userns/raw sockets denied, egress allow + 14 blocked destinations, memory/time/PID limits, image and id validation, GPU + CUDA, tamper guard, job output files (links refused, limits, tamper refusal) |
| Host security core (Rust) | `cargo test -p volcore-sandbox` (in `desktop/src-tauri`) | signature checks incl. tampering, wrong key, rotation, missing context; manifest rules; policy; replay; bundle layout; integrity parsing; a Node-signed job verifying in Rust |
| Server | `npm test` (in `server`) | provider auth, per-renter scoping, signed offers, forged results, policy refusal, quarantine + payout hold, admin key separation, rate limits, invite codes, payout onboarding (Stripe faked), job output files (hashes, name rules, renter-only download) |
| Desktop UI logic | `npm test` (in `desktop`) | sharing-limit math, sandbox status handling |

## Known limits (be honest with renters)

- **Community hosts can see running jobs.** The PC's owner controls the
  hypervisor. They can't do it silently through Volcore, and casual attempts are
  caught, but a determined admin can read VM memory or `\\wsl$`. Don't send
  credentials or private data to community hosts. Verified (vetted partner)
  hosts are the answer for sensitive work; confidential-computing hardware
  (e.g. H100 CC + SEV-SNP/TDX) is the only full fix and is out of scope.
- **Shared WSL kernel.** All WSL2 distros on a PC share one Linux kernel. A job
  would need a container escape and a kernel exploit to reach the host's other
  WSL distros (and through them, Windows files if those distros mount drives).
  Seccomp, no capabilities and user namespaces shrink that attack surface, and
  the app requires WSL 2.1.5+. Keep WSL updated (`wsl --update`).
- **GPU jobs share the physical GPU** with the host (no memory isolation
  guarantees beyond the driver's).
- **Outputs pass through the host.** The host app holds a job's output files
  until it has sent them to the server, and the server keeps them until the job
  is purged. Treat outputs like inputs: the host can read them.
- The tamper guard catches shells opened in the VM and changes to tracked
  files. It can't detect a host reading the VM's disk or memory from Windows.
- Server state is one SQLite file in `VOLCORE_DATA_DIR`. Live WebSocket
  connections are held in memory, so run one server process.

## Operating it

1. `cd server && npm run keygen` once per environment. Server secrets go in
   the secret store; `VOLCORE_JOB_PUBKEY` goes to the desktop build.
2. Serve the server behind TLS (`wss://`), set `VOLCORE_TRUST_PROXY`, and set
   `VITE_VOLCORE_SERVER_URL=https://...` for the desktop build.
3. `powershell -File sandbox\build.ps1` to build the VM image (Docker needed).
   It stages the tarball and its hash for the desktop build.
4. `python -I sandbox/tests/e2e.py` on a Windows machine with WSL before
   shipping a new image.
5. Bump pinned digests (Debian base, runtime images, NVIDIA toolkit version)
   regularly and re-run the tests.
6. Review quarantined hosts with `GET /api/admin/providers`, then
   `POST /api/admin/providers/:id/clear-quarantine` or `/revoke`.
7. Onboard a vetted partner with `POST /api/admin/invites` (`{"label": "...", "expiresInDays": 14}`).
   The code is shown once. The partner redeems it in Settings, Partner invite.
