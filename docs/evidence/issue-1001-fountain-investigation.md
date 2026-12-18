# Issue 1001: fountain investigation checkpoint

Status: investigation only; no product fix or missing-water regression test yet.

## Confirmed evidence

- Reported failing CraftMax revision: `f14f7a7523f7b4cf41b5445d95405e21855e92d5`.
- Training run: `2026-12-18T04-31-11.015Z`, adaptive suite, flat world.
- Affected episode: `L1:stone-fountain`.
- Failure: `Independent verification refused: fountain water basin missing`.
- The training verifier (`craftmax-train/curriculum/small-build-verification.mjs`) rejects fewer than eight observed water cells. It also checks basin size, sealed stone floor, containment, pedestal/spout and connected flow. Successful fill receipts alone do not prove these properties.
- Current product fountain guidance already requires at least eight basin water blocks, a sealed stone floor and a receipt-confirmed closed rim before water placement.
- Existing test command `cargo test -p craftmax-minecraft-product --test fountain_clearance` passed all three tests during investigation. Those tests cover placement bounds, not completed basin geometry.

## Unresolved

No causal defect has been established. Do not interpret this checkpoint as proof of a fixed episode. The fetched dashboard trace is condensed and shows empty action arguments; detailed action arguments and independent before/after world scans are still needed to distinguish incomplete construction from observation/timing problems.

## Required invariant and next work

Required invariant: construction at the authenticated gaze target must produce a contained water basin accepted by the unchanged independent verifier; action receipts are not sufficient evidence.

Suggested mechanism: retrieve detailed evidence for the failed run, identify the writer/execution path that omitted or removed water, add a permanent test that fails before the fix and passes afterward, then run the affected episode with independent observation. Obtain independent code review and exact-head green required CI before merging. No PR, review, CI result or merge is claimed by this document.
