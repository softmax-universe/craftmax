# Low-Latency Fast-Loop AIDE 2 Execution & Keepalive

- **Status:** active
- **Created:** 2026-12-06
- **Idea doc:** [docs/ideas/low-latency-fast-loop-aide.md](../../ideas/low-latency-fast-loop-aide.md)
- **Subsystems:** `connector`, `examples`
- **Sibling repos:** `softmax-universe/aide-harness`, `softmax-universe/coglet` (`skills/minecraft/`)

## 1. Problem

Live dogfooding of AIDE 2 connected to a local CraftMax Paper 1.21.8 server surfaced four concrete latency and reliability bottlenecks that turn simple commands (*"have Pip follow me"*) into 15–40s waits:

1. **Multi-hop serial coding loop on routine commands:** `speaker` bounced direct `mc_follow` calls to `builder` due to MCP argument-nesting friction (`args: { body, deadline_s, args: { ... } }`), causing `builder` to spend 10+ serial tool turns (~25–40s) writing/running scripts for commands that already exist in `skills/minecraft/`.
2. **Slow reasoning model on interactive turns:** `speaker` ran `moonshotai/kimi-k2.7-code` with `thinkingLevel: medium` (7.4s average, up to 16.7s per call) even for trivial state lookups or single-act dispatches.
3. **Missing `pull` discovery on `mc_bodies` / `mc_state`:** Interactive agents with `pull`-only access had no way to discover live helper body IDs (`h_...`) or current positions without subscribing via a background policy.
4. **Idle disconnect flapping:** `Connector` dropped idle Paper connections every ~100s (`backoff`), causing `Aide2Bridge` to withdraw and re-register all actuators repeatedly and flood the harness with alternating `registration.changed` wakes.

## 2. Black-Box Contract

- **CraftMax AIDE 2 Bridge (`connector/aide2.mjs`):**
  - Expose `pull` on `mc_bodies` (live helper IDs `h_...`, display names, kinds, owners, capabilities) and `mc_state` (optional `{ body }` filter) alongside `subscribe` on `mc_state`.
  - Accept both canonical nested args (`{ body, deadline_s, args: { ... } }`) and ergonomic flat/defaulted `deadline_s` (default `30`s) on AIDE 2 `act` calls while preserving strict `spec/v0.1` validation before wire dispatch to Paper.
  - Keep idle Paper connections alive via WebSocket ping/heartbeat so an idle server produces **0** spurious disconnects and **0** `registration.changed` flaps over 5+ minutes.
- **Fast-Loop / Slow-Factory Split (Harness + Policy):**
  - Always-on daemon policy (`coglet/skills/minecraft/policy.mjs`) subscribes to `mc_state` (keeping helper IDs and player coordinates warm in memory) and routes known commands directly to `mc_*` actuators with **0 `builder` wakes**.
  - Interactive `speaker` supports independent fast-model & low/off thinking configuration (`AIDE_SPEAKER_MODEL`, `AIDE_THINKING_LEVEL`) and direct `act` dispatch without bouncing to `builder`.
  - `builder` / Factory only wakes asynchronously on `missing_skill` or `missing_capability`.
- **Turnkey Fast-Loop Demo & Latency Benchmark (`examples/aide-fast-loop/`):**
  - Single-command launcher attaching Paper 1.21.8 + `connector/aide2.mjs` + subscribed fast-loop policy + latency harness.

## 3. Executable Verification

- **Connector unit tests:** `npm --prefix connector test` verifies `pull mc_bodies`, `pull mc_state`, ergonomic `act` arg handling, strict wire validation, and idle ping/keepalive stability (0 flaps).
- **Harness unit tests:** `aide-harness` tests verify `AIDE_SPEAKER_MODEL` / `AIDE_THINKING_LEVEL` config, direct `speaker` `act` dispatch for `mc_follow`, and fast-loop policy routing without waking `builder`.
- **Latency & stability benchmark (`examples/aide-fast-loop/`):**
  - Known command (`follow` / `stop` / `dig` via subscribed fast-loop policy): **p95 < 1.0s** end-to-end, **0 `builder` wakes**.
  - Idle stability: **0 `registration.changed` flaps** over 5 minutes idle.

## 4. Subsystem Boundaries

- **`softmax-universe/craftmax` (`connector/aide2.mjs`, `connector/index.mjs`, `examples/aide-fast-loop/`):** Owns `mc_bodies`/`mc_state` pull, ergonomic AIDE 2 `act` arg normalization, idle Paper keepalive, and the runnable fast-loop demo + latency benchmark.
- **`softmax-universe/aide-harness` (`agents.json`, `server.js`, `agent.js`):** Owns per-agent model/thinking configuration (`AIDE_SPEAKER_MODEL`, `AIDE_THINKING_LEVEL`), direct `speaker` `act` dispatch fix, and fast-loop policy routing.

## 5. Decomposition & Slice Plan

1. **Slice FL-1 (`softmax-universe/craftmax`, `connector/`):** `pull` on `mc_bodies` & `mc_state`, ergonomic `act` args + default `deadline_s`, and idle WebSocket keepalive + unit tests.
2. **Slice FL-2 (`softmax-universe/aide-harness`):** Fast `speaker` model/thinking config (`AIDE_SPEAKER_MODEL`, `AIDE_THINKING_LEVEL`), direct `speaker` `act` fix, and fast-loop daemon routing + tests.
3. **Slice FL-3 (`softmax-universe/craftmax`, `examples/aide-fast-loop/` — depends on FL-1 & FL-2):** Turnkey fast-loop launcher + automated latency/stability benchmark proving p95 < 1.0s and 0 idle flaps.
