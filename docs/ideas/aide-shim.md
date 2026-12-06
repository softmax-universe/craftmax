---
status: shipped
priority: high
issue: 42
source: docs/roadmap.md (M2); docs/launch.md
created: 2026-12-04
---

# Build the shim that carries the connector's events and actions to the AIDE backend

- **Tracking issue:** [#42](https://github.com/softmax-universe/craftmax/issues/42)
- **Milestone:** M2, Connector and runtime ([roadmap](../roadmap.md))
- **Subsystem:** connector
- **Depends on:** [connector-core](connector-core.md), [aide-scale-check](aide-scale-check.md)
- **Stories:** US-OWN-02 ([stories](../stories.md))
- **Tests it must make pass:** `T-CONN-shim` ([tests](../tests.md))

## Problem / Motivation

Helpers launch on the AIDE backend. The connector speaks the coglet adapter protocol so it can move to the Wasm runtime unchanged; something thin has to translate that into AIDE `surface.event` and `surface.act`.

## Proposed Design

- A separate module with no knowledge of Minecraft: it maps `event` to `surface.event` and `surface.act` to `act`, one helper ID to one AIDE agent.
- Kill and health pass through in both directions.
- It is the only code that is deleted at the Wasm transition; keep it under 500 lines and free of state.

## What Not to Take / Non-Goals

- Changing aide-harness.
- Putting helper logic in the shim.

## Acceptance Criteria

- [x] An echo mind on AIDE moves a block on the reference adapter through connector and shim.
- [x] Removing the shim and pointing the connector at `coglet-runtime` with a trivial coglet passes the same test (this is transition stage 2).
- [x] A kill from the adapter stops the AIDE agent's actions within one second.

## Implementation and acceptance (#42)

`connector/runtime/aide_shim.py` supplies game-independent lossless mapping;
`aide_session.py` owns bounded authenticated surface transport, pending RPCs,
heartbeat and fail-closed kill/revocation/disconnect. Combined source stays under
500 lines; no helper memory or model/provider is added. The real pinned AIDE
backend/bubblewrap echo now emits `mc.stop` through this seam and the production
SDK/SQLite/Node Connector to a real WebSocket fake game endpoint. Socket tests
retain exact-retry custody and reject stale/foreign identities.

All three original boxes now hold on the owned reference fixture. The identical
`paper.test.mjs` passes with actual pinned AIDE/bubblewrap and, without either
shim module imported, a real native-engine/WAMR guest scheduled by coglet-runtime.
Both runs yield two durable outcomes, two exact adapter audit changes and four
independent owner/RCON block views plus an empty hand. The guest's three native
steps commit with measured nonzero compute; it emits place only after reading
the successful dig receipt through transactional WASI.

`node --test connector/runtime/kill.test.mjs` passes: an actual adapter
`helper kill` fences the active AIDE session in 50,309 us and leaves no live
backend/bubblewrap/policy process in 277,243 us, conservatively measured from
before sending RCON. No post-kill outbound action; unchanged adapter audit over
a further 1,100 ms. This is an observed bound, not a worst-case production SLA.
The binding now treats a validated bound-helper adapter kill as authority even
without a body.gone subscription, before releasing any batch private data/results.

Commands/raw evidence: [transition proof](../evidence/aide-shim/transition/README.md).
The scale benchmark and UNAPPROVED STAND-IN bar remain separate; no provider,
model, launch gate, production host or production deliverable is selected. See
[mapping, session API and reproduction](../../connector/runtime/aide-shim.md).
