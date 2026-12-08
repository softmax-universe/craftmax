---
status: proposed
priority: medium
created: 2026-12-07
source: monofuel/wayfolk@0db23d9 (goal.md, native/pasture_skills/, native/trade_skills/, native/structure_skills/portals.nim)
---

# Client-adapter survival skills: death recovery, pastures, villager trading, and bounded Nether round-trips

- **Subsystem:** client_adapter, minds
- **Depends on:** `client-adapter.md` (#35, shipped), `wayfolk-bounded-resource-discovery.md` (proposed)
- **Unshipped capability prerequisites:** Separately promoted client capability/spec work for entity feeding/breeding and merchant trading must land before this orchestration proposal is build-ready. No corresponding advertised acts exist today; intake must create and link those prerequisite cards before promotion, not assume container transfers provide them.

## Problem / Motivation

CraftMax's Mineflayer `client-adapter` already supports core survival acts (`survival-attack`, `survival-craft`, `survival-eat`, `survival-harvest`, `survival-sleep`, `survival-smelt`), but long-running survival bots still lack four practical capabilities Wayfolk covers: recovering their own drops after death, tending livestock pens, executing villager trades, and performing bounded Nether portal round-trips.

## Proposed Design

Add bounded, verifiable survival skills scoped strictly to the `client-adapter` player profile (never weakening Paper partner-server claim rules):

This is a dependent single-PR orchestration proposal, not an immediately build-ready capability implementation. Pasture feeding/breeding and trading remain blocked on the prerequisite advertised, schema-validated client acts and their native conformance proof; unsupported capabilities must refuse without effects.

1. **Death drop recovery:** Record the bot's own death coordinates + pre-death inventory manifest; after respawn, navigate back on a bounded safe route and recover only drops with trusted ownership provenance or an exclusively fenced recovery area. Item type/count and location alone never prove ownership: skip ambiguous or merged foreign drops, keep the recovery obligation unresolved, and resume only after current inventory/custody reconciliation.
2. **Pasture & livestock care:** Verify fenced enclosure/gate integrity, feed/breed cows, sheep, or chickens within a bounded pen population cap, and close gates behind the bot.
3. **Villager trading:** Inspect visible merchant offers, match requested input/output items and counts against carried stock, execute bounded trades, and verify inventory deltas.
4. **Bounded Nether portal round-trip:** Separate *"build & light portal"* from *"visit Nether and return"*; verify supported exit ground on arrival, record the departure portal, and keep the return obligation open if the exit is unsafe/blocked.

## What Not to Take / Non-Goals

No Paper helper survival authority, arbitrary exploration, inventory-based ownership guesses, or new low-level client acts. Reuse existing client acts/skills; this single-PR slice adds bounded orchestration and verification, not a new survival engine.

## Acceptance Criteria

- [ ] Unit tests in `driver/test/` and `minds/test/` verify death-recovery manifest reconciliation, pasture population/gate invariants, villager-trade inventory delta verification, and Nether round-trip return-obligation persistence.
- [ ] Recovery tests reject same-type/count foreign drops and mixed/merged entities without trusted provenance or exclusive fencing; uncertainty never resumes the interrupted job or reports recovery complete.
- [ ] Linked capability prerequisites are shipped before promotion; tests prove absent feeding/breeding or trading capabilities refuse without effects. This slice does not invent private bypasses or implement those low-level acts.
- [ ] Existing `client_adapter` fast checks and `bash scripts/check.sh fast` pass.
