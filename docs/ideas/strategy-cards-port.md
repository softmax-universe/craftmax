---
status: idea
priority: medium
issue: 144
source: macromackie-minecraft-lab workspaces/minecraft/runtime/src/play-assets/skills/*/SKILL.md (26 cards); Minecraft connection actions under workspaces/minecraft/shell/ (22 *.mjs scripts, building/logistics/survival playbooks)
created: 2026-12-09
---

# Port macromackie's strategy cards and action playbooks into the cogent skill library

- **Subsystem:** skills (`skills/cogent/` after consolidation slice S1), minds
- **Depends on:** [minecraft-consolidation spec](../specs/active/2026-12-09-minecraft-consolidation.md) S1; [coworld-act-parity](coworld-act-parity.md) for cards that need missing acts

## Problem / Motivation

macromackie has 26 short strategy cards (`SKILL.md`) and 22 small action
scripts with three playbooks. Several of them cover situations CraftMax's skills
don't handle: crossing gaps, getting back dropped gear, portals, and marking a
way home.

## Proposed Design

Each card becomes either a cogent skill (`(obs, mem) => act` on `mc.*` acts)
or a prompt card the mind can recall. Mapping:

| Card / action | CraftMax today | Plan |
| --- | --- | --- |
| build-a-shelter, gather-resources, make-stone-tools, mine-exposed-ore, smelt-and-refuel, eat-when-safe, follow-teammate, navigate-waypoints, craft-and-place | coglet pack (build-shelter, gather-wood, craft-tools, mine-stone/iron, eat-when-hungry, follow-friend, go-to) / minds small jobs | merge good rules into the existing skill |
| loot-containers, chest-transfer, handoff-surplus | haul skill, container ops | merge |
| bridge-a-gap, build-a-stair, extend-staircase | none | new; needs `pillar`/`bridge`/`place_on` |
| recover-dropped-gear, keep-a-loadout | none | new |
| mark-a-return-route, recover-a-route, remember-worksite, return-to-worksite, scout-landmarks | none (go-to only) | new, using helper memory |
| harvest-gravel, make-torches, place-wall-torch, fit-door, cover-patch | none | new; door needs door-state act |
| light-a-portal, repair-ruined-portal, survey-portal-frame, cross-a-portal | none | new; low priority |
| build-together | owner-collective-mind | idea input only |
| attention-rules, policy-workflow | mind prompt | fold into the cogent guide |

## What Not to Take / Non-Goals

- macromackie's shell runtime and Orbit glue.
- Cards that need acts we don't have stay listed as blocked. They are not faked
  with raw packets.

## Return-route subset evidence

The endpoint-only slice adds `skills/cogent/{mark-worksite,return-route}.js`:
owner/world-bound current-cell marks and bounded returns through existing
`go-to`. No path witness, edges, exploration or portal behavior is inferred.
Canonical state lacks world identity, so the shipped CLI refuses this subset;
only a host with an authoritative `observeWorld` read seam can enable it.
This is offline synthetic fixture evidence, not Paper or whole-catalog delivery.
`tests/return-route.test.mjs` covers mark/return, stale/unknown/foreign routes,
owner/presence/Stop isolation, current claim/observation precedence, missing goto,
failed goto and unknown-receipt no replay. Run `npm --prefix skills/cogent test`.
The rest of #144 remains open.

## Make-torches subset evidence

`skills/cogent/make-torches.js` reaches carried torch stock only: `total` 1..64
(default 16), `maxCrafts` 1..16 (default 16). Each call requests one output
item from carried stick and coal/charcoal; the server chooses the recipe yield.
`mc.craft.args.count` requests output, not repetitions (canonical schema and
`client-adapter/survival-craft.mjs`). Fresh inventory must independently show the
correlated receipt's actual output; no vanilla yield or multiplier is inferred. No mining, smelting,
placement, table acquisition, or new acts. Owner/Stop/presence observations are
required; capability loss and uncertain receipts are terminal without replay.

Required invariant: success needs fresh observed stock, not a crafted receipt.
Suggested verification: `node --test skills/cogent/tests/make-torches.test.mjs`
and `npm --prefix skills/cogent test`. These are synthetic offline fixtures,
not Paper recipe qualification, physical acceptance, or whole-catalog completion.
Physical acceptance remains unqualified; #144 and all catalog criteria remain open.

## Acceptance Criteria

- [ ] Every row is either merged, shipped as a skill with a test under `skills/cogent/test/`, or listed as blocked with the missing act.
- [ ] The new skills pass `npm --prefix skills/cogent test` on recorded worlds.
- [ ] bridge-a-gap crosses a 3-block gap on the reference fixture once `bridge` lands.
