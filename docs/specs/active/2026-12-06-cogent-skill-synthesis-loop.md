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

## 2. Black-Box Contract

- **Live Capability Refresh (`connector/aide2.mjs`):**
  - Whenever any connected server adds/removes `capabilities.ops` or reconnects with a changed capability set, `connector/aide2.mjs` computes a fresh `registration(connector)` digest and emits a registration refresh event to the connected AIDE 2 relay/client.
  - Unchanged capability sets are deduplicated (no redundant registration churn).
- **Pluggable Ticket Sink (`connector/ticket-sink.mjs`):**
  - Export `createTicketSink(config)` supporting:
    - `kind: "file"` — appends structured JSONL records to a configured path, deduplicating on `dedupe_key` and returning `{ ticket_id, url, status: "created" | "duplicate" }`.
    - `kind: "webhook"` — `POST`s the structured JSON ticket payload to a configured URL (with optional bearer auth header env var) and returns `{ ticket_id, url, status }`.
    - `kind: "github"` — opens a GitHub Issue via REST API (`GITHUB_TOKEN` env var) on `owner/repo` with `labels` and `dedupe_key` marker check so repeated asks do not spam duplicate issues.
  - Strict payload schema: `{ dedupe_key, gap_kind: "missing_capability" | "synthesis_failed", target_repo, player_request, missing_ops, advertised_ops, body_kind, summary, created_at }`.
- **End-to-End Demo (`examples/cogent-e2e/`):**
  - Located in `examples/cogent-e2e/` (`README.md`, `run.mjs`, `demo-scenarios.mjs`).
  - Resolves the sibling Coglet repo via `--coglet-dir` or `COGLET_DIR` (default `../coglet`), failing with a clear actionable message if missing.
  - Exercises all three paths in one command: (1) existing skill recall & execution, (2) missing strategy skill -> synthesis + sim verification + hot-load + execution, and (3) missing body capability -> ticket filing + in-world reply + capability-refresh wakeup.

## 3. Executable Verification

- **Unit tests (`connector/test/`):** `npm --prefix connector test` proves capability refresh emission + dedupe, and all 3 ticket sink modes (`file`, `webhook`, `github`) including duplicate suppression.
- **Offline E2E CI smoke:** `node examples/cogent-e2e/run.mjs --offline --coglet-dir ../coglet` runs with zero external API keys or Paper JVM and proves all 3 paths end-to-end against `coglet/skills/minecraft/`.
- **Live Paper 1.21.8 verification:** `demo/server.sh up` + `node examples/cogent-e2e/run.mjs --coglet-dir ../coglet` proves real Paper execution, hot-loaded skill execution, and ticket filing + capability refresh.

## 4. Subsystem Boundaries

- **`softmax-universe/craftmax` (`connector/`, `examples/cogent-e2e/`):**
  - Owns live AIDE 2 capability refresh, vendor-neutral Factory Ticket Sink (`file`/`webhook`/`github`), and the runnable end-to-end demo referencing `--coglet-dir`.
  - Non-goals: embedding an LLM, hardcoding proprietary issue trackers, or executing unverified JS inside CraftMax.
- **`softmax-universe/coglet` (`skills/minecraft/`):**
  - Owns `gap-classifier.mjs`, sandboxed `synthesizer.mjs`, dynamic `library.mjs` hot-reload, and `factory-ticket.mjs` wired into `policy.mjs`.

## 5. Decomposition & Slice Plan

1. **Slice CM-1 (`connector/`):** Live capability refresh in `connector/aide2.mjs` + `connector/ticket-sink.mjs` (`file`, `webhook`, `github`) + unit tests.
2. **Slice CM-2 (`examples/cogent-e2e/` — depends on CM-1 and Coglet CG-1/CG-2):** End-to-end runner, interactive mode, and Paper 1.21.8 + offline CI smoke tests referencing `--coglet-dir`.
