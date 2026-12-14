---
status: idea
priority: high
issue: 132
source: coworld-minecraft bot/skills/index.js (SKILL_ACTS), bot/skills/oss-acts.js, bot/skills/{seal,surface,door-state,stonecutter,stash-memory,signs}.js, bot/sdk/schema.js, game-pack/howto.md, docs/CAPABILITIES.md, docs/OSS-SKILLS.md
created: 2026-12-09
---

# Close the act gap with coworld-minecraft in three optional-capability batches

- **Subsystem:** spec, adapter, client-adapter, driver
- **Depends on:** [optional-acts](optional-acts.md) (#26, capability switch pattern), [client-adapter](client-adapter.md) (#35, pinned body bridge)
- **Not this doc:** crafting/smelting (PR #119, PR #118), give (#180 [owner-transfer-primitive](owner-transfer-primitive.md)), build jobs ([skill-build](skill-build.md)), 26.4 upgrade (PR #114)

## Problem / Motivation

coworld-minecraft's body exposes 62 act kinds (`BASE_KINDS` + `SKILL_ACTS` + `OSS_ACTS`). CraftMax's wire has 30 `mc.*` ops in `spec/v0.1/ops/`. A helper that gets into water or lava, falls into a cave, meets a skeleton or needs a sign on a chest has no wire op to do it, so the mind can only fail or call a human. The client-adapter already pins coworld's body at `5effc0c` (`client-adapter/upstream.mjs`), so for player bodies most of these acts exist one import away; the Paper reference adapter has none.

Already covered and not to repeat: `mc.place` takes `face` (covers most of `place_on`), `mc.interact` sets fence gates, `mc.torch`, `mc.explore`, `mc.attack`, `mc.harvest`, `mc.till_sow`, `mc.trade`, `mc.breed`.

## Proposed Design

Every new op is optional: a schema in `spec/v0.1/ops/`, a false-by-default `optional-acts.<name>` switch, advertised in `body.appeared.capabilities.ops` only when enabled, otherwise `rejected/unsupported` (same rule as `docs/survival-body-ops.md`). No change to `docs/interface.md` or `docs/integration.md`. Paper executors go in `adapter/.../core/SurvivalWork.java` (single-body acts) and `AreaWork.java` (multi-cell acts); player bodies map the op onto the pinned upstream act in `client-adapter/`.

**PR A: hazards and escape.** `mc.seal_liquid {liquid,radius,block}` (sources first, then flow, from a safe cell, never digs; port `seal.js`), `mc.escape_liquid {}` (nearest standable dry cell within 8), `mc.dig_down {dist}` (stops above lava, water or a drop over 3), `mc.to_surface {strategy?}` (walk, soft, stair with a 6-block stone cap; port `surface.js`), `mc.flee {dist, from?}` (pathfinder with `canDig=false`). Codes: `none_found`, `no_blocks`, `unsafe`, `no_exit`, `unreachable`, `hazard`.

**PR B: build and movement.** `mc.pillar {height<=16, block}`, `mc.bridge {dir, length<=24, block}` (sneaking), `mc.write_sign {x,y,z,text,back?}` (4x15 chars, through the reply filter; own or unowned signs only), door support added to `mc.interact` (wooden doors, both halves read, reach plus raycast; port `door-state.js`) instead of a new op, `mc.stonecutter {item,count}` (server recipe list, no button probing). All refuse cells outside the claim and inside or under someone else's build.

**PR C: survival.** `mc.fish {seconds}` (rod and visible water), `mc.defend {range}` (hostiles only, through the existing `mc.attack` target rail), `mc.shoot {mob}` (line-of-fire clearance: no player, pet, villager or golem within 2 of the line), `mc.equip {item, slot}` covering armour, offhand shield and `mc.shield {seconds}`, `mc.reclaim {x,y,z}` (only blocks this body placed; depends on [block-provenance-and-grief-guard](block-provenance-and-grief-guard.md)). Stash memory (`stash-memory.js`) stays a mind feature, not wire.

**Receipt vocabulary.** CraftMax `done` already needs per-op `$defs/done` evidence, which is stricter than coworld's `completion` ladder. Take only the mapping rule: upstream `settled` or `none` never becomes wire `done`; only `observed_effect` plus the op's own native evidence does. Add the five capability words (available, connected, acting, completed, reliable) to the conformance report in `driver/conformance/capabilities.mjs` so a report says which level each advertised op reached.

## Reporting slice outcome

The qualification kit now projects attributable available/connected/acting/
completed/reliable levels into JSON and HTML (`driver/kit/capability-levels.mjs`).
Completion requires explicit request-bound independent server+owner assertions;
repeat evidence is scoped to distinct requests, never inferred from a suite pass
or cached receipt. See `driver/kit/README.md` for coverage and limits. The survival
act batches and their physical acceptance below remain unimplemented by this
reporting-only slice; issue #132 is not closed.

## What Not to Take / Non-Goals

- `burst` raw keys, `window` raw slot clicks, `program`, `board`, `break_at`: they bypass per-op evidence.
- `obtain`/`plan_for`/`know`/`query` planner acts: mind side, and partly PR #118.
- `bed` beyond the shipped `mc.sleep`, `use_on` buckets, `activate` levers: separate ideas if wanted.
- Any op becoming required, or any act that attacks players, pets or villagers.

## Acceptance Criteria

- [ ] Each batch adds schemas plus examples; `npm --prefix driver test` passes and the examples validate in `driver/conformance/examples.test.mjs`.
- [ ] With every new switch off, `node --test driver/conformance/optional.test.mjs` shows each new op `rejected/unsupported` with zero world reads and zero effects.
- [ ] PR A: a new `driver/conformance/hazards.test.mjs` suite (`npm --prefix driver run conformance -- --suite hazards`) on a lava-pool and pit fixture: seal leaves no visible lava source within radius (RCON `execute if block` check), escape ends on a dry standable cell, `dig_down` stops above lava every time across 20 seeded pits.
- [ ] PR B: pillar/bridge cells match RCON reads; a sign on another player's chest is `rejected`; a door is open/closed on both halves after `mc.interact`.
- [ ] PR C: `mc.shoot` with a villager in the line of fire is `rejected` with no arrow fired; `mc.reclaim` on a block the body did not place is `rejected/protected`.
- [ ] A client-adapter receipt with upstream `completion:'settled'` and no native evidence never yields wire `done` (`node --test driver/test/client-*.test.mjs`).
