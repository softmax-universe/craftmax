---
status: in-progress
priority: high
created: 2026-12-07
source: monofuel/wayfolk@0db23d9 (native/tree_skills/)
---

# Whole-tree forestry skill with player-build protection, dirt-pillar cleanup, and replanting

- **Subsystem:** minds, client_adapter
- **Depends on:** none (builds on existing `mc.dig`, `mc.place`, `mc.pickup`, `client-adapter/survival-harvest.mjs`)

## Problem / Motivation

Naive log harvesting either chops wooden player structures, leaves floating upper trunks on tall/2×2 trees, abandons temporary dirt pillars when interrupted, or strips a plot bare without replanting. Wayfolk's `native/tree_skills/` solves these edge cases cleanly using only local block observations.

## Proposed Design

Add a pure-step forestry skill in `minds/` (and optional parity helper in `client-adapter/`) with four invariants:

1. **Natural-tree vs. player-build heuristic:** Only select candidate trunks grounded on natural soil (`dirt`, `grass_block`, `podzol`, `moss_block`, `rooted_dirt`) with contiguous vertical logs and adjacent leaf canopy; refuse logs adjacent to player-build markers (planks, slabs, stairs, doors, torches, glass).
2. **Single & 2×2 trunk completion:** Detect 2×2 trunks (spruce/jungle/dark oak) and cut all columns cleanly before marking the tree complete.
3. **Bounded dirt-pillar scaffold + cleanup ledger:** Allow up to 4 simultaneously outstanding plain `minecraft:dirt` blocks to reach tall crowns, recording every placed scaffold coordinate in durable job memory (`pillar_blocks`). Tear down every recorded block and collect drops before finishing—and retain pending cleanup across pauses, disconnects, or cancellations. A pause/reconnect may clean and reuse the same recovered dirt to rebuild access; this is a live-block/material bound, not a cumulative receipt bound.
4. **Matching-sapling replanting:** After clearing the trunk base and collecting drops, replant a matching sapling on the original soil cell when available in inventory.

All block cuts/placements remain strictly inside the owner's claim via existing `mc.dig`/`mc.place` wire acts.
Required runtime invariants: a qualified adapter atomically guards log cuts against
adjacent build markers after protection callbacks; scaffolding requires a trusted
exclusive-writer lease over its cells through cleanup, not just a claim. The pure
reference skill refuses missing assertions, fences custody loss and retains
unresolved obligations. The disposable fixture supplies exclusive writer custody;
a production host/lease producer and native-client parity are not part of this slice.

## Acceptance Criteria

- [x] Pure-step unit tests in `minds/test/` prove natural trees are harvested while wooden cabins/planks adjacent to logs are refused without breaking a block.
- [ ] Pure-step and physical Paper/client-adapter tests prove a tall tree uses ≤4 live temporary dirt blocks, removes 100% of recorded pillar blocks on normal completion and after mid-cut interruption/resume, and replants a matching sapling.
- [ ] `npm --prefix minds test` and `bash scripts/check.sh fast` pass.

## Implementation progress (not shipped)

The opt-in pure reducer is `minds/core/forestry.js`, documented in
`minds/core/forestry.README.md`. Its simulated-world tests cover natural/build
classification, all four 2x2 columns, a three-block supported staircase,
confirmed-scaffold cleanup, pause/cancel, JSON restoration/reconnect and saplings.
Uncertain placement entries remain durable obligations, never inferred owned
from visible dirt. Known scaffold is cleaned even when another effect is unknown.

Physical forestry acceptance, final exact-head test gates/review and PR merge
remain open. See [candidate evidence and unresolved review findings](../evidence/forestry/progress.md).
The Paper candidate has now cut five real logs and recovered four dirt scaffold
blocks, but complete replant/interruption acceptance is still unverified. The
native client palette remains unchanged. Do not treat simulated tests or the
ordinary physical regression gate as forestry-world acceptance.
