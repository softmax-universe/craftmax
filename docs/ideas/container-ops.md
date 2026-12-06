---
status: shipped
priority: high
issue: 25
source: docs/roadmap.md (M1); docs/launch.md
created: 2026-12-04
---

# Add container and pickup actions to the spec, reference adapter and conformance suite

- **Tracking issue:** [#25](https://github.com/softmax-universe/craftmax/issues/25)
- **Milestone:** M1, Complete contract and rig ([roadmap](../roadmap.md))
- **Subsystem:** spec, adapter, driver
- **Depends on:** [align-wire-names](align-wire-names.md)
- **Stories:** US-OWN-03, US-OWN-13, US-OWN-24, US-NBR-05 ([stories](../stories.md))
- **Tests it must make pass:** `T-CONF-containers` ([tests](../tests.md))

## Problem / Motivation

The demo's allay can only hold what it breaks. interface.md requires `mc.take`, `mc.store`, `mc.view_container` and `mc.pickup` from every helper, and haul and build jobs can't run without them.

## Proposed Design

- Schemas and examples for the four operations with the argument names in interface.md (`item`, `count`, container `x,y,z`).
- Reference adapter: chests, barrels and shulker boxes inside the owner's claim; reach 4; the one-stack hand as the only inventory; `mc.pickup` gathers dropped items within 8 blocks that fit the hand.
- Reason codes: `not_in_claim`, `out_of_reach`, `no_item`, `inventory_full`, `not_a_container`, `container_full`. Partial success reports the count moved in `evidence`.
- Container changes go through the server's inventory events with the owner as the responsible player.

## What Not to Take / Non-Goals

- Ender chests, hoppers, furnaces and villager trades.
- Opening containers the owner couldn't open.

## Evidence & Outcome

`export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test jar)` builds both the adapter and separate conformance-only protection injector. `demo/server.sh up`; `eval "$(demo/server.sh env)"; npm --prefix driver run conformance -- --suite containers` passes **38 tests / 38 pass / 0 fail / 0 skipped**. This same command proves every box below:

- Sixteen replacement regressions cover take/store after open/click listeners replace a chest, barrel, shulker or the other double-chest half with identical data and contents. Commit re-resolves the live inventory after the final snapshot gate; detached tile entities cannot duplicate or lose items. The twelve single-container cases fail before the fix and all sixteen pass after it.
- Vanilla chest-opening gates include sitting cats on either half; the owner cannot be bypassed through direct inventory access.
- Three-view roundtrips cover chests, barrels and shulker boxes, partial movement, duplicate IDs, stack limits and retained item components.
- The three foreign-chest tests reject take/store/view with `not_in_claim`, empty evidence, unchanged server contents and unchanged owner-client contents; a double chest straddling the boundary is also opaque.
- The seeded conservation case executes **100 steps** (`0x25c0ffee`: take 38, store 36, pickup 26), retaining **64 items** after every step. Wire counts, owner container/equipment/dropped-item count packets and independent RCON slots/equipment/drops agree.
- Real owner-attributed inventory open/click and item-pickup callbacks deny without mutation; listener mutation is preserved rather than overwritten, reentrant kill cancels once, and a slow callback cannot commit beyond the deadline.

`npm --prefix driver test` passes **233/233**. `(cd adapter && ./gradlew --no-daemon test)` passes **256 tests, 0 failures/errors/skips**, including the shared spec examples and platform boundary. `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes` reports **PASS — 93 checks**.

This is the reference test fixture, not a server operator deliverable or a haul/build mind. Haul/build story completion remains with #50/#51, not claimed by the operation suite.

## Acceptance Criteria

- [x] `npm --prefix driver run conformance -- --suite containers` passes with three views (wire, owner client, RCON).
- [x] Taking from a chest outside the claim is `rejected` / `not_in_claim` and the chest is unchanged.
- [x] `mc.view_container` on another player's chest returns nothing but the rejection.
- [x] Item counts are conserved across 100 random take/store/pickup steps.
