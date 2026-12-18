---
status: idea
priority: high
issue: 128
source: coworld-minecraft bot/modes.js, bot/survival.js, bot/auto-eat.js, bot/tests/modes.test.mjs, docs/OSS-SKILLS.md (Body reflexes)
created: 2026-12-09
---

# Give walking and player bodies bounded, owner-switchable reflexes in the adapter

- **Subsystem:** spec, adapter, client-adapter, driver
- **Depends on:** [coworld-act-parity](coworld-act-parity.md) PR A (escape and flee executors), [golem-body](golem-body.md), [client-adapter](client-adapter.md)

## Problem / Motivation

A CraftMax body does nothing on its own between actions. Allays are invulnerable (`HelperBodies.java` sets it only for `Allay`), but golems and client-adapter players can burn, drown, be killed by one zombie or stand stuck while `mc.stuck` fires every 3 s. The only remedy is a mind round trip, which is too slow for lava and costs tokens. [mind-pure-step-loop](mind-pure-step-loop.md) explicitly left "porting coworld-minecraft's body or reflexes" out of scope, so nobody owns this today.

coworld-minecraft's `bot/modes.js` runs seven reflexes on every tick with zero model calls: `self_preservation` (lava, fire, drowning, hazard blocks touching the body), `cowardice` (creeper within 6, outnumbered, low health), `self_defense` (one hostile within 5, health above 8), `hunting` (eat safe food at food 14 or less), `unstuck` (no movement or inventory change for 15 s), `torch_placing` (pitch dark, no torch within 6) and `item_collecting` (off by default). A reflex suspends the running act, does one bounded manoeuvre with player inputs and resumes the act from world state. It ends the act with `hazard` or `no_progress` only after repeated failure.

## Proposed Design

- **Where:** a pure `ReflexPolicy` in `adapter/.../core/` (no Bukkit imports) that reads a `BodyPort` snapshot and returns at most one manoeuvre per tick; `TaskRunner.tick()` asks it before advancing the task. Player bodies use coworld's `createModes` through the pinned upstream in `client-adapter/`, with the same config and event shape.
- **Switches:** per-body config `{self_preservation, cowardice, self_defense, hunting, unstuck, torch_placing}` and thresholds (`fleeHp 8`, `hungerAt 14`, `stuckSeconds 15`, `hazardGiveUp 3`). The owner turns modes on or off with `/helper reflex <mode> on|off`; the server operator sets the defaults and a ceiling. A new optional op `mc.reflexes {modes}` lets the mind change them; it cannot enable a mode the operator disabled.
- **Suspend/resume receipts:** a new optional event `mc.reflex {mode, reason, phase: trigger|result, task, outcome, ms, resumed}` in `spec/v0.1/events/`. While a reflex owns the body the task's deadline clock stops and its result stays pending. Resume re-plans from the world (a mining job continues after stepping back from lava). Giving up ends the task `failed` with code `hazard` or `no_progress`. Each trigger and result goes through `ActionAudit` and counts in ops metrics (`craftmax_reflex_total{mode,outcome}`).
- **Kill switch and stop:** `KillSwitch.killed()` and `mc.stop` cancel any soft reflex at once and prevent new ones. Lava and drowning escapes are the only hard reflexes: they finish their bounded escape (at most 3 s) and then stop. Away work and jobs see a reflex only as a paused task.
- **Rails:** reflexes never dig, never place anything except one torch, never attack players, pets, villagers, golems or named mobs, never leave the owner's claim, and use only perceivable state.

## What Not to Take / Non-Goals

- `item_collecting`: picking up items is ownership-sensitive ([container-ops](container-ops.md) `mc.pickup` rules); keep it off.
- Mindcraft's falling and animal-hunting modes, and anything that runs a model.
- Reflexes for allays (invulnerable, flying) beyond `unstuck`.

## Policy slice (#128)

`adapter/core/ReflexPolicy` is a pure per-body reducer; `KillSwitch.reflex` applies
both independent latches on each evaluation. Config intersects an operator ceiling
and owner selection. Allays can select only unstuck. The returned plan has a fixed
1–3 s deadline; Stop/kill prevents all new plans and cancels soft plans immediately.
Only an already-running lava/drowning escape can finish before its original 3 s
ceiling. Claim/perception loss and mode disable still cancel hard escapes.

Required invariant for future hosts: keep reducer state per body across Stop and
completion, use a monotonic clock, execute each one-shot effect (eat/attack/torch)
at most once per plan, and call `finish` after completion. A continuing plan is not
a new effect. Before every effect recheck current perception, the entire movement
edge in claim, collision, target protections, and inventory. TORCH means exactly
one ordinary torch, not a generic block placement; there is no dig action. Snapshot
steps are already-selected escape/flee directions, not a pathfinder or hazard scan.
Three hazard/unstuck triggers within 25 s give up on the fourth; completion imposes
a 1 s cooldown. `HAZARD`/`NO_PROGRESS` are terminal task recommendations.

This slice is not wired into `TaskRunner`/`HelperBodies`, and does not advertise
`mc.reflexes`, add commands, suspend task deadlines, or implement SurvivalWork
hazard execution. Defaults and existing body behavior therefore remain unchanged.
Unit reducer/kill/allay proof is not Paper lava or task-resumption acceptance.

## Acceptance Criteria

- [ ] `(cd adapter && ./gradlew --no-daemon test)` includes `ReflexPolicyTest` with grid fixtures for every mode, cooldowns and give-up counts, ported from `bot/tests/modes.test.mjs`.
- [ ] New `driver/conformance/reflex.test.mjs` on Paper: a golem digging beside a lava pool steps back, emits `mc.reflex` trigger and result, resumes, and finishes the dig with zero damage ticks in lava; the fourth trigger on the same edge within 25 s ends the task `failed/hazard`.
- [ ] With all modes off, the same fixture shows zero `mc.reflex` events and unchanged task timing.
- [ ] `mc.stop` during a `self_defense` reflex returns the body idle within 1 s; with the kill switch on, no reflex fires.
- [ ] No reflex breaks a block, attacks a non-hostile or places a non-torch block across 200 seeded steps (RCON block diff and entity health check).
