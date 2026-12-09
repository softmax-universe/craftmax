---
status: in-progress
priority: medium
created: 2026-12-07
source: monofuel/wayfolk@0db23d9 (goal.md, native/pasture_skills/, native/trade_skills/, native/structure_skills/portals.nim)
---

# Client-adapter survival skills: death recovery, pastures, villager trading, and bounded Nether round-trips

- **Subsystem:** client_adapter, minds
- **Depends on:** `client-adapter.md` (#35), `wayfolk-bounded-resource-discovery.md` (bounded-route design), shipped native feed/breed #60, trade #67, gate/place/ignite #87.
- **Implementation:** [player survival orchestration](../../client-adapter/survival-skills.md), `client-adapter/survival-skills.mjs`, read-only native observer and opt-in death lifecycle, pure checks in `minds/survival/verify.js`.

## Problem / Motivation

CraftMax's Mineflayer `client-adapter` already supports core survival acts (`survival-attack`, `survival-craft`, `survival-eat`, `survival-harvest`, `survival-sleep`, `survival-smelt`), but long-running survival bots still lack four practical capabilities Wayfolk covers: recovering their own drops after death, tending livestock pens, executing villager trades, and performing bounded Nether portal round-trips.

## Proposed Design

Add bounded, verifiable survival skills scoped strictly to the `client-adapter` player profile (never weakening Paper partner-server claim rules):

The capability prerequisites are shipped. This slice adds opt-in bounded orchestration, not low-level effects; absent advertised operations still refuse before dispatch. Default death-terminal behavior and all Paper helper claim rules remain unchanged.

1. **Death drop recovery:** Record the bot's own death coordinates + pre-death inventory manifest; after respawn, navigate back on a bounded safe route and recover only drops with trusted ownership provenance or an exclusively fenced recovery area. Item type/count and location alone never prove ownership: skip ambiguous or merged foreign drops, keep the recovery obligation unresolved, and resume only after current inventory/custody reconciliation.
2. **Pasture & livestock care:** Verify fenced enclosure/gate integrity, feed/breed cows, sheep, or chickens within a bounded pen population cap, and close gates behind the bot.
3. **Villager trading:** Inspect visible merchant offers, match requested input/output items and counts against carried stock, execute bounded trades, and verify inventory deltas.
4. **Bounded Nether portal round-trip:** Separate *"build & light portal"* from *"visit Nether and return"*; verify supported exit ground on arrival, record the departure portal, and keep the return obligation open if the exit is unsafe/blocked.

## What Not to Take / Non-Goals

No Paper helper survival authority, arbitrary exploration, inventory-based ownership guesses, or new low-level client acts. Reuse existing client acts/skills; this single-PR slice adds bounded orchestration and verification, not a new survival engine.

## Acceptance Criteria

- [x] Unit tests in `driver/test/client-survival-skills.test.mjs` and `minds/test/survival.test.js` verify all four invariants, schema-valid dispatch and checkpoint restoration.
- [x] Recovery refuses same-type/count foreign drops without an exclusive lease, mixed/merged entities and manifest uncertainty; only reconciled holdings reach the unfinished-job resume callback. Unsupported equipment/cursor custody persists unresolved, successive completed recoveries use distinct keys, and capture persists independently of lease authorization. Stop survives restoration and is rechecked before job resume.
- [x] Prerequisite acts are shipped; absent feeding/breeding/trading capabilities refuse with zero effects. No private native bypass or new low-level act is added.
- [x] Existing `client_adapter` fast checks and `bash scripts/check.sh fast` pass.

## Evidence & scope

The linked runbook specifies trusted durable host/custody responsibilities and the
narrow native pickup profile. Death recovery is opt-in and waits for native
respawn, not a new respawn act. Portal visits verify actual native dimensions,
safe observed support and retain blocked return obligations; radius-1 arrival
alone is insufficient. Unit/serialization proof is not physical composite,
SIGKILL, production-host or arbitrary survival-engine qualification.
