# Showcase: the journey of one Volcore job

Mission slug: `job-journey`. Page: `index.html`. Images: `images/en/`.

Angle: follow a single rented job from the moment it reaches a sleeping home GPU, through the
five checks, into the sandbox, past the Salad handoff, to the bill. Every number on the page
comes from the repo (see References). Claims that are not live yet are labelled.

## Section outline

| ID | Purpose | Interaction |
|---|---|---|
| `#hero` | Hook: "Your GPU sleeps when you do." | GPU card cycles idle, signed offer, running, wiped |
| `#gates` | The five checks a job passes before launch | Pick a job (honest, forged, unpinned, too big, replayed, tampered VM) and watch where it stops |
| `#cage` | Nested isolation: Windows, WSL2 VM, podman, RAM scratch | Hover a layer for what it removes; live egress probe log |
| `#handoff` | Optional Salad backup and the clean cut-in | Animated GPU memory timeline with the 1 GiB line |
| `#ledger` | Hold, metered charge, release | Hardware toggle and two sliders compute the bill |
| `#honest` | Known limits and alpha status | Static |

## English copy

**Hero.** Volcore · open compute marketplace. Your GPU *sleeps* when you do. Volcore rents it
out while you're not using it. Each job is signed, checked at five gates, and run in a sealed
box that forgets everything when it ends. Stats: $0.50 GPU rate per hour · 5 checks before
launch · 0 Windows drives a job can see.

**Gates.** Five gates before anything runs. A job reaches the sandbox only after it passes every
check, in order. 1 Signature: Ed25519, checked against keys built into the app. 2 Manifest:
strict allow-lists, digest-pinned image, offer under 10 minutes old. 3 Host limits: your CPU,
RAM, GPU and network caps; too big means declined, never squeezed. 4 Replay: each job id runs
once. 5 VM integrity: the SHA-256 of every security file must match the app build.

**Cage.** A box, inside a box, inside your PC. Windows PC: your files, programs and LAN stay out
of reach. Volcore WSL2 VM: no Windows drives mounted, interop off so no .exe launches, hashes
checked before every job, a shell opened inside it stops jobs and reports tampering. Podman
container: all capabilities dropped, read-only root, container root is an unprivileged user,
memory, CPU, PID and time limits. RAM scratch: renter files never touch your disk, wiped when
the job ends, output capped at 50 files and 2 MiB. Network is off by default. Jobs granted
egress get the public internet and nothing near you.

**Handoff.** Already on Salad? Volcore cuts in cleanly. While no Volcore job is running, your own
Salad app keeps the GPU earning. When a job arrives, Volcore closes Salad, waits for the GPU to
clear, runs the job, then starts Salad again. 90 s to clear the GPU or the job is declined.
13.7 s to stop Salad and 0.4 s to restart it in a live test on the dev PC. No admin prompts.

**Ledger.** Pay for minutes used. The hold comes back. When a host accepts, the job's maximum
cost is held from your credits. When it ends you pay the metered time, never more than the
hold. $0 when the host declines or lets the offer expire, never reports a result, gets
quarantined, or when you cancel before it starts.

**Honest.** What we won't pretend. Community hosts can see a running job. Payouts are built, not
yet live. Credits come from an operator. Volcore is in alpha on Windows. Compute for the work
ahead.

## References (internal, as of 2026-11-19)

- `SECURITY.md`: job path, five checks, VM and container hardening, egress policy, output limits,
  Salad backup timings (13.7 s stop, 0.4 s restart, 90 s limit, 1 GiB), billing rules, known limits.
- `server/app.js` line 41: `RATE = { cpuPerHour: 0.10, gpuPerHour: 0.50 }`.
- `sandbox/tests/e2e.py` lines 185-188: egress destinations probed (1.1.1.1:443 allowed;
  host :445/:80, 169.254.169.254, 10.255.255.254, 10.213.0.1, 192.168.0.1, SMTP 25/587 blocked).
- `IMPLEMENTATION_PLAN.md`: payouts tested with a fake Stripe only; card top-ups not built.
- `marketing/brands/volcore/brand.json`: colors, fonts, tagline.

No external facts are used, so the page cites the security model and test suite in its footer.
