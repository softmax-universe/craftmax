---
status: shipped
priority: high
issue: 52
source: docs/roadmap.md (M3); docs/launch.md
created: 2026-12-04
---

# Write the mine skill: clear a box inside the claim

- **Tracking issue:** [#52](https://github.com/softmax-universe/craftmax/issues/52)
- **Milestone:** M3, Allay mind ([roadmap](../roadmap.md))
- **Subsystem:** minds
- **Depends on:** [skill-haul](skill-haul.md), [pointing-and-regions](pointing-and-regions.md)
- **Stories:** US-OWN-06 ([stories](../stories.md))
- **Tests it must make pass:** `T-JOB-mine` ([tests](../tests.md))

## Problem / Motivation

"Dig out a 5 × 5 basement" is the other half of building. It needs a safe order, somewhere for the drops to go and respect for hazards.

## Proposed Design

- Job `mine {box, drops_to?}`. Clear top-down, layer by layer, nearest-first; store drops in the named chest when the hand fills.
- Stop and ask before breaking next to lava or water seen in `mc.state.scan`, or a container.
- Never touch a block outside the box; clip the box to the claim before starting and say so.
- Uses `mc.clear_area` when reported.

## What Not to Take / Non-Goals

- Ore finding or tunnelling beyond the box.
- Tool choice until the server operator answers the tools question.

## Acceptance Criteria

- [x] `T-JOB-mine`: a 5 × 5 × 3 box is empty at the end, nothing outside it changed, and every drop is in the chest.
- [x] A lava block beside the box produces a question to the owner before any adjacent block is broken.
- [x] A box that straddles the claim edge is clipped and the reply says so.

## Evidence & Outcome

With an isolated reference Paper server running (`demo/server.sh up`; load
`demo/server.sh env`), `node evals/jobs/run.mjs --only mine` reports **3 tests,
3 pass, 0 fail/cancel/skip**:

1. **75/75** real digs clear the 5 × 5 × 3 dirt box. The entire **170-cell shell**
   is unchanged in owner packets and six complete RCON block-state plane compares;
   chest slots and real store receipts agree on **64 + 11 = 75** drops. Hand empty,
   no ground drops, no claim/reach refusals. Each dig has a fresh overhead query.
2. Lava: fixed owner question, **0 adjacent digs**, shell unchanged; **14** earlier
   safe digs remain accounted for in hand/chest. No owner authorization or model
   override is supplied, so work does not continue.
3. Actual reference claim x=-8..7: requested x=6..9 clears **8 inside cells**,
   preserves **8 outside cells**, deposits all 8 drops, and says “I clipped the
   mining box to your claim” before the first dig. No not_in_claim rejection.

`minds/core/mine.README.md` records typed job/context and host stop obligations.
Selection is nearest-first before approach, then locked for overhead rescan;
missing visible cells are unknown, never invented air. An early side-view lava
failure led to overhead inspection; a floored-arrival reselection loop led to
locking the chosen target and a finite action cap. These failures were not waived.

Pure/host regressions cover frozen replay, broader containers, contradictory
receipts, claim ceilings and cancelling queued unsent digs on a newly seen hazard.
All three Paper tapes replay byte-for-byte. No live provider/model is called.
This ships typed mining, not chat grounding, production claim-context delivery or
US-OWN-06's separately deferred complete owner story. Optional clear_area is not
advertised by the current reference adapter; only required acts are used.
