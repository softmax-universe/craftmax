---
status: idea
priority: medium
issue: 131
source: loopy environments/arc_agi/worlds/minecraft/helper.cjs (blocks_placed, placed_blocks_present, MC_OBSERVED_BLOCKS_FILE, DigPosition, walkTo no-break routes)
created: 2026-12-09
---

# Confirm placements, digs and reach against a second view of the world

- **Subsystem:** client-adapter, spec
- **Depends on:** [client-adapter](client-adapter.md); placement custody separately depends on [block-provenance-and-grief-guard](block-provenance-and-grief-guard.md). The narrow opt-in dig second view does not require that ledger.

## Problem / Motivation

Mineflayer marks a dug block as air before the server agrees, and it counts a
placement as done when the packet is sent. A client-adapter body can therefore
report work that never happened. loopy's Minecraft helper fixed this with four
checks that CraftMax's client adapter does not have yet.

## Proposed Design

1. **Placement custody:** keep `blocks_placed`, `placed_blocks_present` (each
   one re-checked in its own dimension before reporting) and `last_placement`,
   and expose them as `mc.state` evidence fields.
2. **Second view:** an optional observer client (or the server's audit, where
   there is one) writes the blocks it sees. A dig reports `done` only after the
   second view confirms the block is gone.
3. **Real reach:** a dig or place needs eye-to-block-centre distance within
   reach *and* a raycast that hits that block face (loopy `DigPosition`).
4. **Walk without editing:** `mc.goto` uses pathfinder settings that never
   break or place blocks unless the job allows it.

## What Not to Take / Non-Goals

- loopy's ARC environment wrapper and its scoring. Only the body checks.
- Changing the Paper adapter, whose server-side evidence is already
  authoritative.

## Dig-only implementation subset

The opt-in independent-client dig path is implemented in
[`client-adapter/second-view.md`](../../client-adapter/second-view.md). It retains
all local observed-effect/material checks and adds raw inbound exact-cell air
confirmation in the same dimension; missing cells remain unknown. Regression
`driver/test/client-second-view.test.mjs` covers optimistic local air versus solid
observer, stale/wrong-cell/dimension data, refusal, replacement and cancellation.
The owned disposable smoke is `driver/spike/client-second-view.mjs`; its narrow
physical dig proof passed on 2026-12-14 (see the linked evidence). This dig-only
subset is shipped; implementation/unit proof alone does not establish it.
Placement custody, the ledger and remaining acceptance below are not shipped.

## Acceptance Criteria

- [ ] Client-adapter conformance test: a dig the server rejects returns `failed`, not `done`.
- [ ] A test removes a placed block and checks that `placed_blocks_present` drops.
- [ ] A test places a target behind glass: the act is refused for no line of sight, even within reach distance.
- [ ] `npm --prefix client-adapter test` and the conformance suite pass.
