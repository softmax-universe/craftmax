# Low-Latency Fast-Loop AIDE 2 Execution & Keepalive

- **Status:** active
- **Created:** 2026-12-06
- **Idea doc:** [docs/ideas/low-latency-fast-loop-aide.md](../../ideas/low-latency-fast-loop-aide.md)
- **Subsystems:** `connector`, `examples`
- **Generic harness dependency:** `softmax-universe/aide-harness-v4`; Minecraft skills and policies are owned here (`skills/cogent/`, `examples/aide-fast-loop/`) under the [consolidation spec](2026-12-09-minecraft-consolidation.md).

## 1. Problem

Live dogfooding of AIDE 2 connected to a local CraftMax Paper 1.21.8 server surfaced four concrete latency and reliability bottlenecks that turn simple commands (*"have Pip follow me"*) into 15–40s waits:

1. Routine actuator commands took a multi-hop coding path because nested arguments were hard to use.
2. Interactive model/thinking configuration added latency even to simple lookups and dispatches.
3. Pull-only consumers lacked live body discovery and cached state access.
4. Idle adapter disconnects repeatedly withdrew and re-registered capabilities.

The current v4 boundary is app-agnostic: `aide-harness-v4` PR #15 (`2e6b007c`) makes the Speaker the sole owner of `hello` registrations and removes `coworld.new` / `registration.changed` events. PR #16 (`4fee46d7`) replaces the fixed `missing_skill` enum with a free-text `task_create` `reason`. Minecraft operational instructions must therefore come from CraftMax's `hello` `guide`, sensor/actuator descriptions and JSON schemas, not a baked-in harness standing prompt or tool description.

## 2. Black-Box Contract

Required invariants:

- **CraftMax AIDE 2 bridge (`connector/aide2.mjs`):**
  - `hello` is a deterministic, self-contained, MIT-clean app catalog. Capability refresh sends replacement `hello` catalogs, not harness-specific registration events.
  - Never guess body/player IDs. Discover live bodies through `mc_state` / `body_appeared`, or `mc_bodies` if advertised; obtain `owner.player` from body metadata and ask when selection is ambiguous. Owner presence/position never identifies the player. The newer optional `mc_state.data.owner.player` extension (PR #163) may also explicitly supply the ID; legacy state can omit it, so never infer it.
  - Subscribe to `mc_state` for live state. Treat it as subscribe-only unless the current registration explicitly advertises pull. This bridge retains its advertised optional `{body}` cached-state pull and `mc_bodies` discovery pull; neither invents fresh world state. Use the `mc_query` pull sensor with `{body, deadline_s, args: {what: "inventory"}}` for inventory queries.
  - Accept canonical `{body, deadline_s, args}` and unambiguous flat action arguments; act deadlines default to 30 seconds. Strict `spec/v0.1` validation and live per-body capability/limit admission remain authoritative.
  - `mc_follow` uses `{player, dist, seconds}`, never `duration_s`; set `deadline_s >= seconds`, maximum 60. `wait_for: "started"` yields a matching task observation, not completion; default `completed` waits for a terminal outcome. `mc_stop` stops the body.
  - `mc_reply` uses `{text}` for owner-only Minecraft chat, distinct from AIDE conversation `send_message`. Host-pinned chat may also render conversation messages: do not send duplicate deliveries. Owner-text/moderation gates remain mandatory. Report actual shown/rewritten text from adapter receipts; local dispositions and uncertain actions never justify success claims or replay.
  - Idle Paper connections produce zero spurious disconnects and zero redundant `hello` capability refreshes over 5+ minutes.
- **Fast-loop / slow-factory split:**
  - The generic Speaker owns registrations and can use advertised sensors/actuators directly without Minecraft-specific harness instructions.
  - Minecraft-specific daemon policies and skills consume the app-owned catalog. Known supported commands should not require a Builder wake; missing implementation work can use `task_create` with a descriptive free-text `reason`, not a fixed `missing_skill`/`missing_capability` reason enum.
- **Demo and latency benchmark (`examples/aide-fast-loop/`):** retain the separately pinned historical policy demo; do not relabel its results as current-v4 Speaker/model proof.

Suggested mechanisms: WebSocket ping/pong keepalive, canonical digest suppression of unchanged catalogs, and a subscribed Minecraft-specific fast-loop policy. These mechanisms do not add application semantics to the generic harness.

## 3. Executable Verification

- `npm --prefix connector test`: registration grounding/description/schema completeness and determinism, cached discovery, ergonomic acts, strict wire validation, follow observations and no replay, plus idle keepalive.
- `npm --prefix driver test`: unchanged strict wire/driver compatibility.
- `AIDE2_HARNESS=../aide-harness node --test connector/test/aide2-upstream.test.mjs`: optional actual legacy relay/parser/compiler compatibility at the documented pin; skipped without the authorized checkout.
- `AIDE2_HARNESS_V4=../aide-harness-v4 node --test connector/test/aide2-v4.test.mjs`: optional actual backend compatibility at the separately documented pin. Neither test is live inference or Paper evidence.
- `CRAFTMAX_AIDE_IDLE_MS=310000 node --test --test-name-pattern="idle ping/pong" connector/test/aide2.test.mjs`: zero redundant hello/disconnects over five minutes, with missing-pong negative control.
- Historical `examples/aide-fast-loop/` benchmark: known-command per-op p95 < 1.0s, zero Builder wakes, zero redundant registration refreshes over 300s. Current generic Speaker latency/model behavior requires its own harness verification, not a simulated claim here.

## 4. Subsystem Boundaries

- **`softmax-universe/craftmax`:** owns Minecraft instructions in `hello` guide/descriptions/schemas, live-body discovery, act normalization, Connector safety/receipt semantics, keepalive and demo/benchmarks. No internal runtime names in the generated app registration.
- **`softmax-universe/aide-harness-v4`:** owns generic Speaker registration custody, tool routing, per-agent model/thinking configuration and free-text `task_create` reason. No Minecraft standing prompt and no `coworld.new` / `registration.changed` wake contract.
- **Minecraft-specific skills/policies:** own application workflows using the advertised registration; generic harness code must not embed these workflows.

## 5. Decomposition & Slice Plan

1. **FL-1 (`craftmax`, `connector/`):** live discovery/cached pulls, ergonomic acts and keepalive. Preserve the advertised pull compatibility while documenting subscription-first consumption.
2. **FL-2 (harness and Minecraft-specific policy):** generic direct Speaker tools/configuration; app-owned Minecraft instructions and policy routing. PRs #15/#16 supersede the old registration-event and reason-enum assumptions.
3. **FL-3 (`craftmax`, `examples/aide-fast-loop/`):** separately pinned turnkey launcher and latency/idle benchmark; do not silently upgrade or overclaim its evidence.
4. **Self-describing hello (`craftmax`, one PR):** guide, schema/operation descriptions, deterministic registration regressions, compatibility checks and boundary documentation. No cross-repo harness edits required.
