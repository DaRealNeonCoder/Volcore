# Volcore Agent Swarms: Product and Implementation Plan

**Status:** The repository includes the volunteer-agent protocol and single-GPU llama.cpp inference for public text assignments. See the [current setup and volunteer protocol](../README.md). This roadmap describes the broader design.
**Prepared:** 2026-11-23  
**Scope:** Product design and implementation roadmap.

## Recommendation

This is a sensible direction for Volcore if “swarm” means a bounded, observable workflow that splits a task into smaller pieces, runs different workers in parallel where useful, checks their outputs, and presents the results for a person to accept.

It is not sensible to promise that a large pile of agents or GPUs can solve any arbitrary hard problem. Extra workers help when there are independent subtasks, candidate searches, repeated evaluations, or diverse reviews. They can add cost and conflicting answers when the work is not decomposable. P=NP is a useful demo of the boundary: Volcore could coordinate a literature survey, proof attempts, formal checking, and independent review; it cannot promise a proof or make an unsolved problem tractable by adding GPUs.

Build a task orchestrator on top of Volcore’s existing signed, sandboxed jobs. Treat coding-agent execution and donated GPU inference as two kinds of worker that can participate in one task graph. Do not start with distributed model training or splitting one model across home GPUs.

## Fit with the current app

Volcore already has useful building blocks:

- The desktop host is Tauri, React, and Rust. It enrolls a provider and can run signed offers in a WSL2/Podman sandbox with CUDA access.
- The server assigns individual jobs over authenticated WebSockets. It signs job manifests, matches providers, tracks lifecycle and escrow, and stores small outputs.
- The website has renter-scoped API routes and compute/billing pages. Those routes should remain the boundary between user accounts and the coordination server.
- The server persists to SQLite, but its live WebSocket connections are in process memory and only one server process is supported. The current host scheduler also treats a provider as busy while it runs a job.
- Card checkout is disabled and Stripe payout transfers have not been exercised against a live account.

Keep the existing host security model and job path as the base. The swarm layer should create child work items that use the same signed offer, provider authentication, isolation, output validation, trust, cancellation, and escrow principles. The detailed current state is in [IMPLEMENTATION_PLAN.md](../IMPLEMENTATION_PLAN.md) and [SECURITY.md](../SECURITY.md).

## Product behavior

### Create a task

The user enters:

- A goal and expected deliverable.
- A work type: research, code change, evaluation/search, or model-assisted analysis.
- Context: public Git repository pinned to a commit, uploaded files, or a written brief.
- Privacy classification: public/community-safe or private/self-hosted only.
- Required capabilities, such as a coding agent, local model, CUDA, or proof checker.
- Maximum spend, maximum parallel workers, maximum run time, retry count, and stop condition.
- Network and tool permissions.

Before any worker starts, Volcore generates a proposed work plan. The user can edit or approve it. A plan is a small DAG of typed work items, not an unrestricted prompt that lets one agent create unlimited agents. Set conservative defaults, such as three parallel workers and a hard cap on work items and iterations.

### Run the task

A coordinator dispatches eligible items to workers and unlocks dependent items when prerequisites complete. It streams coarse progress and worker state. Each agent receives only the task brief, its assigned context, and the minimum artifacts it needs. Agents do not share one mutable folder.

For coding tasks, each worker gets a separate immutable repository snapshot and returns a patch or branch artifact. A verifier runs the specified checks in a clean sandbox. The integrator proposes a combined result. Volcore never pushes or merges into the user’s repository automatically.

For research tasks, each worker returns claims with source URLs, quoted evidence kept within source limits, and a short reasoning summary. The verifier checks that links resolve and that the cited passages support the claims. The final synthesis keeps disagreements visible.

For formal math or science work, a worker can return a proof script or executable artifact for a named checker. The checker result is evidence about that formalized claim only; natural-language reasoning is not itself a proof.

### Review and finish

The task page shows the plan, running and completed work items, retries, budget use, worker type/model, and artifacts. The user can stop the task, re-run a failed item within the cap, accept/reject work, download patches, and view provenance. The final answer separates verified results from agent hypotheses and unresolved disagreements.

## Worker types and provider integrations

Use one platform contract for task assignment and event reporting, with specific adapters behind it. “Any AI” means any supported local runtime or adapter, not every proprietary chat website.

### Coding-agent workers

Define an internal Agent Runtime interface for capability discovery, bounded task start, progress events, cancellation, usage reporting, and result artifacts. Keep provider-specific sessions and authentication behind adapters.

- **Codex:** Prefer the official Codex SDK for bounded programmatic tasks, or app-server when Volcore needs persistent sessions, streamed events, interrupts, and approval handling. If using ChatGPT-plan authentication, use the documented Sign in with ChatGPT flow only if Volcore’s distribution and hosting model qualifies. OpenAI documents a path for eligible open-source/local apps and asks remotely hosted or paid apps to follow a separate access process.
- **Claude:** Use the official Claude Agent SDK with Claude Console API authentication, or a supported CLI subprocess where appropriate. Do not offer Claude.ai login, subscription rate limits, or shared login credentials through Volcore without Anthropic approval; current SDK documentation directs third-party developers to API-key authentication unless approved.
- **Other runtimes:** Prefer a version-pinned ACP adapter when an agent implements the protocol, or a small explicit adapter for a supported SDK/CLI. ACP standardizes editor/client-to-agent sessions, events, permissions, and cancellation; it does not provide task decomposition, marketplace scheduling, or a universal model API.
- **Local models:** Support an OpenAI-compatible local inference endpoint as a model adapter. This supports multiple model runtimes without coupling the task graph to one model vendor.

Credentials belong to the volunteer’s own worker, stored using Windows Credential Manager or the relevant OS secret store. Never put API keys or OAuth refresh tokens in task manifests, SQLite task records, logs, artifacts, or other volunteers’ machines. The worker should enforce a per-task token/cost cap and display that API usage is billed to the account that supplied the credentials.

Before accepting a coding-agent adapter, do a security spike to prove that the agent’s shell/file tools operate only inside Volcore’s sandbox and cannot read the host’s credential store or task worker secrets. If an adapter cannot maintain that boundary, do not run it on a volunteer host. The agent harness and untrusted task shell must not share provider secrets.

### Donated GPU workers

Add a separate opt-in capability for local model inference. A volunteer selects an approved model, downloads it to a Volcore-managed cache, sees its license, disk use, VRAM use, expected availability, and privacy disclosure, and can pause sharing at any time.

Use model metadata that pins the model revision, file hashes, quantization, runtime image digest, context length, and license. A long-lived local inference process should keep weights resident; the coordinator sends bounded signed inference requests over the existing outbound worker connection. Do not expose a volunteer’s model server on a public inbound port.

For the first GPU-backed inference worker, evaluate a CUDA-enabled llama.cpp server inside the existing WSL sandbox. It offers GPU inference and OpenAI-compatible routes and is a plausible fit for Volcore’s current Windows/NVIDIA path. Ollama can be an optional bring-your-own local endpoint where the user explicitly accepts its isolation and model configuration.

Start with independent requests spread across machines: generate candidate approaches, summarize separate documents, run evaluations, or review independent patches. Do not split one request’s model layers across volunteer machines in v1. Internet-distributed inference systems such as Petals show that this can be engineered, but require fault-tolerant partitioning and load balancing and carry additional latency and privacy concerns. Distributed training is further out of scope.

## Architecture

### Data model

Add versioned SQLite migrations and repository methods for:

- **SwarmTask:** renter ID, title, goal, task type, privacy class, status, user-approved plan, limits, budget, timestamps, final artifact references.
- **SwarmWorkItem:** parent task, dependencies, typed role, required capabilities, immutable input digest, assigned provider, lease, status, attempt count, deadline, output digest, and bounded failure details.
- **SwarmEvent:** append-only task/item event sequence for status, progress, approval, cancellation, retry, usage, and artifact events.
- **SwarmArtifact:** owner, task/item IDs, name, media type, size, SHA-256, storage reference, retention and visibility.
- **SwarmUsage:** item, provider, resource type, measured quantity, unit rate, and amount. Record agent API usage separately from CPU/GPU usage.

The task and work-item states should be explicit and terminal states immutable. Work-item assignment uses an expiring lease and heartbeat. A late result from an expired or superseded lease is rejected. Result submission is idempotent by work-item ID, lease ID, and digest. Retry rules are task-type-specific; payment and artifact writes must be idempotent.

Keep the first closed alpha on the existing single Node server and SQLite store, with low concurrency and durable leases/events. Before running multiple coordination-server processes or public high-volume swarms, move live coordination to a shared database and queue. Evaluate Postgres plus a durable workflow/queue engine such as Temporal only when operational load justifies the added service. Temporal’s event-history and retry model is a useful reference for the recovery requirements, even if Volcore first implements a smaller state machine in its existing server.

Large repository snapshots and model weights do not belong in SQLite. Start with pinned public Git commits fetched by the worker and small bounded patch outputs. Introduce object storage for large task inputs/artifacts before public use, with signed upload/download URLs, retention controls, and content hashes.

### Coordination protocol

Extend the provider WebSocket protocol with signed, versioned work-item messages:

- Offer: task ID, work-item ID, lease ID/deadline, role, required runtime, bounded inputs by digest, tool/network policy, and resource/budget limits.
- Accept, decline, start, heartbeat, progress, usage, artifact metadata, result, failure, and cancel.
- Read-only task events to the renter UI, scoped by renter ownership.

Keep raw prompts, full tool transcripts, provider credentials, and private inputs out of public provider listings. Store only what is required for progress, audit, billing, and user-selected retention. Reuse the existing renter-scoped website backend routes; never expose the server’s internal renter key to the browser.

A candidate task API surface is:

- POST /api/renter/swarms — validate and create a task.
- GET /api/renter/swarms and GET /api/renter/swarms/:id — list/read only the renter’s tasks.
- POST /api/renter/swarms/:id/approve — approve the generated plan and budget.
- POST /api/renter/swarms/:id/cancel — stop new dispatch and cancel active leases.
- POST /api/renter/swarms/:id/work-items/:itemId/retry — retry an eligible failed item within the saved cap.
- GET /api/renter/swarms/:id/events — read task events; use the existing authenticated WebSocket path for live updates if appropriate.
- GET /api/renter/swarms/:id/artifacts/:artifactId — renter-authorized artifact retrieval.

Validate every route against the renter identity, allowed task type, task limits, and artifact ownership. Worker messages are authorized against the provider, task, item, active lease, and signed manifest.

### Scheduler and workflow rules

1. Save the user-approved plan and budget before dispatch.
2. Resolve only currently eligible DAG items and never exceed task or worker concurrency caps.
3. Allocate per-item budgets from the parent reservation before sending an offer.
4. Expire leases after missed heartbeats; retry only within the task’s attempt cap.
5. Propagate parent cancellation to queued and running items and settle only actual allowed usage.
6. Stop dispatch when the budget, time, retry, or iteration limit is reached.
7. Run verifiers on outputs that can be checked deterministically; never let the same agent both claim and certify a result.
8. Synthesize only after required items finish or are explicitly marked unresolved.

The DAG and event log are Volcore-owned. Agent frameworks may run an individual work item, but should not be the only place where Volcore’s task state, budget, or recovery history exists.

## Security, privacy, and abuse controls

Volcore already warns that a community host owner can inspect a running job’s VM memory and files. Swarm jobs need the same disclosure, expanded to cover prompts, source material, code, model inputs, and outputs. Do not send credentials, proprietary repositories, personal data, or confidential research to community volunteers. Offer private/self-hosted execution for sensitive tasks; “verified” hosts are a trust tier, not a promise of cryptographic confidentiality.

- Keep every task inside the existing signed-manifest and WSL/container boundaries. No arbitrary command endpoint, host shell, Windows drive mount, or shared writable checkout.
- Treat uploaded files, repository contents, web pages, agent messages, and model outputs as untrusted input. Defend against prompt injection by keeping tools narrow and permissions explicit.
- Use network-off by default. Where a task needs research or package downloads, allow controlled public egress through the existing firewall policy; never grant the agent direct access to the host, LAN, cloud metadata, or arbitrary credentials.
- Require human approval before publishing, pushing code, opening external PRs, sending messages, changing account settings, or taking irreversible actions.
- Validate patches, filenames, archive contents, MIME types, sizes, and hashes. Keep artifact access renter-scoped and expire it according to user-visible retention.
- Add task abuse reporting, account/provider rate limits, maximum task sizes, and an acceptable-use policy before open registration.
- Do not claim GPU execution is confidential. The host can observe its own runtime and GPU usage; local model prompts are visible to the volunteer running the model.

## Billing and contribution model

Do not quietly map an agent run to the current GPU hourly price. Agent API charges and donated GPU work are different resources.

For an invite-only prototype, use operator-granted credits or free explicitly labeled contributions. Before charging broadly, implement a parent-task escrow with per-item caps and visible estimates. Meter local GPU time, generated tokens where the model reports them, and provider-reported API tokens separately. The user must see which party pays each API bill. Never promise volunteer rewards until the existing Stripe transfer path is verified end to end.

A worker’s per-task limits should include max duration, parallel work items, retries, generated tokens or API spend, and GPU seconds. Reserve a task maximum before dispatch; release unused reservation on completion or cancellation; do not exceed it on retries. Keep contribution mode explicit: paid compute, free volunteer contribution, or worker-owned provider API usage.

## Implementation phases

Rough sequence for one engineer; dates depend on adapter security work, platform terms, and whether live payments are required.

### Phase 0 — Workload and integration spike

- Pick one bounded open-source coding task and one public research task.
- Build a small benchmark set with known outcomes, deterministic checks where possible, and human scoring for research quality.
- Compare one agent against a three-worker plan with a separate reviewer. Record quality, wall time, API cost, GPU time, retries, and disagreement.
- Prototype Codex and Claude Agent SDK sessions locally; validate cancellation, streaming, usage, and secret isolation from sandboxed tool calls.
- Confirm OpenAI and Anthropic auth paths and branding/terms for the actual Volcore distribution.
- Decide whether the initial release is free/volunteer or paid, and state which party pays provider API usage.

**Exit:** a repeatable workload shows better quality, speed, or coverage at an acceptable added cost; both supported adapters can be stopped and cannot access host secrets.

### Phase 1 — Durable task graph and renter UI

- Add task, work-item, event, artifact, and usage migrations/repositories.
- Implement a bounded coordinator that creates a plan, waits for user approval, resolves DAG dependencies, assigns leases, tracks heartbeats, retries safely, and cancels children.
- Add renter-scoped website routes and a Swarms dashboard with plan preview, live status, budget, event timeline, artifact review, and cancel/retry.
- Keep provider matching to existing verified/community trust rules and one work item per provider during this phase.
- Reuse signed job offers and the sandbox; add a versioned swarm workload discriminator instead of arbitrary command execution.

**Exit:** a task with a few deterministic child jobs survives a server restart, does not double-charge or accept duplicate results, respects the cap, and exposes no other renter’s data.

### Phase 2 — Agent worker and two integrations

- Add an opt-in Agent Worker mode in the desktop app, independent from ordinary CPU/GPU sharing.
- Add provider capability reporting, session start/resume, progress, cancellation, structured artifact output, and usage accounting.
- Implement Codex first through an official programmatic interface; implement Claude using the Agent SDK and API authentication after the sandbox/credential spike.
- Run code tools only against isolated task snapshots, return patches, and require user review before application.
- Add an explicit generic adapter contract and ACP support only for compatible agents.

**Exit:** a user can run bounded parallel coding/research tasks on opted-in workers, view provenance, stop them, and review results without credentials leaving the worker.

### Phase 3 — Local GPU model worker

- Add model inventory/download with pinned revisions, checksums, license text, disk/VRAM requirements, and an uninstall action.
- Build a managed persistent CUDA inference worker in the WSL sandbox using a pinned llama.cpp runtime, initially supporting a small curated set of GGUF models.
- Add capability matching, queue limits, per-request timeouts, token/context limits, no public listening port, and opt-in idleness controls.
- Route independent inference/evaluation items to GPU workers. Keep a local OpenAI-compatible endpoint adapter for users who manage their own runtime.

**Exit:** inference requests complete on a Windows/NVIDIA contributor host; model/input hashes and resource limits are recorded; no inbound network port is opened; pause/disconnect and host cleanup work.

### Phase 4 — Closed alpha and safeguards

- Invite a small group of users and GPU/agent contributors; only accept public/community-safe task data.
- Run adversarial checks for prompt injection, malicious repository contents, path traversal, large outputs, worker disconnects, late results, cancellation, budget exhaustion, and server restart.
- Add moderation/reporting, task retention controls, worker consent screens, and admin tools for stuck or abusive tasks.
- Verify payout processing end to end before any paid worker listing or reward claim.

**Exit:** accepted task completion rate, cost, failure/retry rate, volunteer opt-out, security incidents, and support burden meet thresholds set from the benchmark. Every task can be explained from its event record.

### Phase 5 — Public beta and scale

- Move coordination to shared durable infrastructure before multiple server instances.
- Add object storage for larger inputs and artifacts, quotas, retention/deletion jobs, and download authorization.
- Add richer model registration, optional local model serving for more hardware types, and task templates.
- Only after demand is proven, evaluate distributed model-parallel inference/training; measure network latency, churn, privacy, and fault tolerance first.

## Launch acceptance checklist

- A task decomposes to a bounded DAG and requires user approval before paid/volunteer execution.
- At least two worker types can produce artifacts into one parent task.
- No worker receives another worker’s mutable filesystem or the task owner’s API credentials.
- Provider disconnects expire leases, cancel/retry within limits, and do not accept late or duplicate results.
- Cancellation stops future dispatch; current usage is settled once; total spend never crosses the reserved cap.
- Every output is attributable to an agent/runtime version, model revision, provider, input digest, and verifier result.
- Code output is a patch in an isolated workspace; no automatic push, merge, or release.
- GPU sharing is opt-in, pauses immediately, documents model license and data visibility, and opens no public inbound port.
- Private tasks cannot be scheduled to community hosts.
- User-facing copy describes uncertain answers and unsolved research honestly.

## Main risks and unresolved decisions

1. **Task decomposition quality:** for vague goals, extra agents can multiply weak assumptions. The plan-preview and result verifier are product requirements, not polish.
2. **Credentials in agent tooling:** this is the largest technical blocker for running Claude/Codex on volunteer machines. Prove tool/shell isolation before allowing remote tasks.
3. **Provider authentication and terms:** OpenAI’s official route differs for open-source/local apps and paid/remote-hosted products; Anthropic’s Agent SDK currently directs third parties to API auth unless approved. Recheck before release.
4. **Privacy expectations:** a community worker can inspect job data. Swarms may transmit more context than ordinary CPU jobs, so public-only data is the right initial boundary.
5. **Economics:** external agent API bills, local GPU power, and Volcore’s existing host settlement are not interchangeable. The current production payout path is not live-verified.
6. **Scale:** SQLite and in-memory sockets are acceptable for a single-server alpha, not a multi-region coordinator or public high-volume queue.
7. **Verification:** a model’s confidence or agreement with another model is not proof. Use tests, cited evidence, formal proof checkers, or human review appropriate to the task.

## Research references

- [Codex as a platform: official SDK, app-server, and bounded integration choices](https://developers.openai.com/blog/codex-as-a-platform)
- [Codex SDK documentation](https://learn.chatgpt.com/docs/codex-sdk)
- [Sign in with ChatGPT for open-source/local apps](https://developers.openai.com/siwc/token-sharing-open-source)
- [Claude Agent SDK overview and third-party authentication guidance](https://code.claude.com/docs/en/agent-sdk/overview)
- [Agent Client Protocol v1 overview](https://agentclientprotocol.com/protocol/v1/overview)
- [llama.cpp server: local GPU inference and compatible APIs](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)
- [Ollama OpenAI-compatible local API](https://ollama.com/blog/openai-compatibility)
- [Petals paper: distributed inference, failure handling, and load balancing](https://arxiv.org/abs/2312.08361)
- [Temporal durable execution and event history](https://docs.temporal.io/durable-execution)
- [LangGraph graph and checkpointing concepts](https://langchain-ai.github.io/langgraph/how-tos/multi-agent-network/)
