# Cogent Skill Synthesis, Capability-Gap Ticketing & End-to-End Demo

- **Status:** active
- **Created:** 2026-12-06
- **Idea doc:** [docs/ideas/cogent-skill-synthesis-loop.md](../../ideas/cogent-skill-synthesis-loop.md)
- **Subsystems:** `connector`, `examples`
- **Sibling repo:** [`softmax-universe/coglet`](https://github.com/softmax-universe/coglet) (`skills/minecraft/`)

## 1. Problem

With AIDE 2 (`connector/aide2.mjs`), Wave 2 optional survival/farming ops, and the 20-skill Minecraft skill pack in `coglet/skills/minecraft/`, a Cogent can already connect to CraftMax, discover advertised `mc.*` body acts, recall an existing skill, and run it in Minecraft.

What is still missing is the **closed adaptive loop** when a player asks their Cogent to do something it does not already know how to do:

1. **No live skill synthesis:** If the request is achievable by composing existing `mc.*` ops (for example, *"build a 3x3 stone platform and put torches on the corners"*), the Cogent should synthesize a new pure-JS `(obs, mem) => act` skill, validate it in a sandboxed simulator, hot-load it into its skill library, and run it immediately.
2. **No capability-gap ticketing:** If the request requires a body act or sensor that CraftMax does not currently advertise in `capabilities.ops` (for example, *"trade emeralds with the nearest villager"* or *"ride that horse"*), the Cogent should file a structured ticket with a pluggable Factory Ticket Sink (GitHub Issue, webhook, or local JSONL) and tell the player the ticket ID/URL in-world.
3. **No live capability refresh or end-to-end showcase:** When a new `mc.*` op lands and the Paper server reconnects or updates `capabilities.ops`, `connector/aide2.mjs` should push a refreshed AIDE 2 registration so the Cogent discovers the new capability without restarting. And there is no single runnable demo in `craftmax` that exercises all three paths end-to-end against a real Paper 1.21.8 server using the sibling `coglet` skill pack.

## 2. Repo Boundary & Architecture

```mermaid
flowchart LR
  Player["Player (Chat / Voice)"] --> Policy["Cogent Policy (coglet/skills/minecraft)"]
  Policy --> Classify{"Gap Classifier"}
  Classify -->|"matched"| Run["Execute Skill via AIDE 2"]
  Classify -->|"missing_skill"| Synth["Synthesize + Sim-Verify + Hot-Load"]
  Synth -->|"pass"| Run
  Synth -->|"fail after retries"| Ticket["Factory Ticket Filer"]
  Classify -->|"missing_capability"| Ticket
  Ticket --> Sink["CraftMax Ticket Sink (github / webhook / file)"]
  Run <--> Bridge["CraftMax AIDE 2 Connector (live capability refresh)"]
  Bridge <--> Paper["Paper 1.21.8 + craftmax-adapter.jar"]
```

- **`softmax-universe/craftmax` (this repo):**
  - Live `capabilities.ops` refresh on `connector/aide2.mjs` when Paper reconnects or updates advertised ops.
  - Pluggable, vendor-neutral **Ticket Sink** (`connector/ticket-sink.mjs`) supporting `github`, `webhook`, and `file` sinks with deterministic deduplication keys.
  - **End-to-end demo (`examples/cogent-e2e/`)** referencing a sibling `coglet` checkout (`--coglet-dir ../coglet` or `COGLET_DIR`) and driving a real Paper 1.21.8 server (plus an offline deterministic mode for CI).
- **`softmax-universe/coglet` (`skills/minecraft/`):**
  - `gap-classifier.mjs`, sandboxed `synthesizer.mjs`, dynamic hot-reload in `library.mjs`, and `factory-ticket.mjs` wired into `policy.mjs`.

## 3. Black-Box Contract

### 3.1 Live Capability Refresh (`connector/aide2.mjs`)
- Whenever any connected server adds/removes `capabilities.ops` or reconnects with a changed capability set, `connector/aide2.mjs` computes a fresh `registration(connector)` digest and emits a registration refresh event to the connected AIDE 2 relay/client.
- Unchanged capability sets are deduplicated (no redundant registration churn).

### 3.2 Pluggable Ticket Sink (`connector/ticket-sink.mjs`)
- Export `createTicketSink(config)` supporting:
  - `kind: "file"` — appends structured JSONL records to a configured path, deduplicating on `dedupe_key` and returning `{ ticket_id, url, status: "created" | "duplicate" }`.
  - `kind: "webhook"` — `POST`s the structured JSON ticket payload to a configured URL (with optional bearer auth header env var) and returns `{ ticket_id, url, status }`.
  - `kind: "github"` — opens a GitHub Issue via REST API (`GITHUB_TOKEN` env var) on `owner/repo` with `labels` and `dedupe_key` marker check so repeated asks do not spam duplicate issues.
- Strict payload schema: `{ dedupe_key, gap_kind: "missing_capability" | "synthesis_failed", target_repo, player_request, missing_ops, advertised_ops, body_kind, summary, created_at }`.

### 3.3 End-to-End Demo (`examples/cogent-e2e/`)
- Located in `examples/cogent-e2e/` (`README.md`, `run.mjs`, `demo-scenarios.mjs`).
- Resolves the sibling Coglet repo via `--coglet-dir` or `COGLET_DIR` (default `../coglet`), failing with a clear actionable message if missing.
- Exercises all three paths in one command (both `--offline` deterministic simulator mode for CI and live Paper 1.21.8 mode via `demo/server.sh up`):
  1. **Recall & Execute:** Existing skill (`gather-wood` or `go-to`) runs end-to-end through `coglet/skills/minecraft/` → `connector/aide2.mjs` → Paper.
  2. **Synthesize & Hot-Load:** Novel composable request triggers `missing_skill` → synthesizer produces a pure-JS `(obs, mem) => act` skill → offline simulator validates it → `library.mjs` hot-loads it → executes live.
  3. **Missing Capability → Ticket → Refresh:** Unsupported request (e.g. *"trade emeralds with the nearest villager"*) triggers `missing_capability` → ticket filed through `connector/ticket-sink.mjs` → helper replies with ticket ID/URL → capability refresh notifies the policy when the new op becomes available.

## 4. Implementation Slices

1. **Slice CM-1 (`connector/`):** Live capability refresh in `connector/aide2.mjs` + `connector/ticket-sink.mjs` (`file`, `webhook`, `github`) + unit tests.
2. **Slice CM-2 (`examples/cogent-e2e/` — depends on CM-1 and Coglet CG-1/CG-2):** End-to-end runner, interactive mode, and Paper 1.21.8 + offline CI smoke tests referencing `--coglet-dir`.

## 5. Non-Goals

- Embedding an LLM or hardcoding any proprietary issue tracker inside `craftmax`.
- Executing arbitrary unverified JS or granting synthesized skills access to `fs`, `net`, or `child_process`.
