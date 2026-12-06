---
status: shipped
priority: high
issue: 39
source: docs/roadmap.md (M1); docs/launch.md
created: 2026-12-04
---

# Carry what the owner is pointing at, and let an owner mark a box

- **Tracking issue:** [#39](https://github.com/softmax-universe/craftmax/issues/39)
- **Milestone:** M1, Complete contract and rig ([roadmap](../roadmap.md))
- **Subsystem:** spec, adapter, driver
- **Depends on:** [align-wire-names](align-wire-names.md)
- **Stories:** US-OWN-02, US-OWN-06, US-OWN-11 ([stories](../stories.md))
- **Tests it must make pass:** `T-CONF-pointing` ([tests](../tests.md))

## Problem / Motivation

"Dig here" and "clear this area" mean nothing unless the helper knows where here is. interface.md says `mc.heard` and `mc.clicked` carry the owner's position and looked-at block; the wire draft carries neither, and there is no way to mark a region.

## Proposed Design

- `mc.heard` and `mc.clicked` gain `owner_pos` and `looking_at {x,y,z,block}` (null beyond 6 blocks).
- A stand-in region tool in the reference adapter: the owner clicks two corners with a stick; the box (at most 96 cells in the inclusive clipped volume, inside the claim) is attached to the next `mc.heard` as `region`; the future `menu.chosen` implementation (#27) must share the same single-consumption rule.
- The stand-in is labelled as ours; how the server operator's players mark a region stays an open point.

## What Not to Take / Non-Goals

- Deciding the server operator's selection UI.

## Acceptance Criteria

- [x] `--suite pointing` passes: looked-at block matches the owner client's ray; a region outside the claim is clipped to it; a region is consumed by one instruction.
- [x] The instruction-grounding eval can read every place it needs from these fields.
## Evidence & Outcome

- `npm --prefix driver run conformance -- --suite pointing`: 5/5 against Paper, owner client ray/selection acknowledgements and RCON; includes clipping, once-only consumption, null/out-of-range rays, refusals, stranger isolation and lifecycle resets.
- `npm --prefix driver test`: place-input contract tests read owner position, looked-at block and inclusive region from spec examples; the same extractor reads live conformance events. This proves the input seam for #54/#67, not their future inference scores or full end-to-end owner stories.
- Strict schemas include valid null/pointed/selected examples and invalid missing/unknown/type cases; both Node and Java validate them. See PR test plan for full command counts and hosted CI.
- server selection UI remains open. The stick tool and its 96-cell cap are reference stand-ins only; no model/provider or partner documents changed.
