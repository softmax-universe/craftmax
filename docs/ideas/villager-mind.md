---
status: shipped
priority: high
issue: 61
source: docs/roadmap.md (M5); docs/launch.md
created: 2026-12-04
---

# Build the villager mind: one or two true, safe lines per click, inside the window

- **Tracking issue:** [#61](https://github.com/softmax-universe/craftmax/issues/61)
- **Milestone:** M5, AI villagers ([roadmap](../roadmap.md))
- **Subsystem:** minds
- **Depends on:** [villager-ops](villager-ops.md), [model-port](model-port.md), [villager-knowledge-pack](villager-knowledge-pack.md)
- **Stories:** US-VIL-01, US-VIL-02, US-VIL-03, US-VIL-04 ([stories](../stories.md))
- **Tests it must make pass:** `T-EVAL-villager`, `T-STORY-US-VIL-01` ([tests](../tests.md))

## Problem / Motivation

A villager answers a click with a line about the player's quest. It has about three seconds, must be right about directions and lore, must fit the clicker's data class, and holds no conversation.

## Proposed Design

- `step` on `villager.clicked`: look up the villager's facts and the quest state, call the model once with a strict schema (one or two lines), apply the data-class limits in code, send `villager.say`.
- A cache keyed by villager, quest state and data class, so a repeat click answers without a model call; cached lines rotate so it doesn't sound stuck.
- A deadline inside the mind (default 2.5 s): if the model is late, send nothing and let the server operator's scripted line show.
- Stateless per player: nothing about the clicker is remembered.

## What Not to Take / Non-Goals

- Conversation, trading, quests that change state.
- Speaking without a click.

## Acceptance Criteria

- [x] `T-EVAL-villager` passes on the recorded set.
- [x] p95 click-to-say under the gate with the recorded backend plus injected model latency; fallback share under the gate.
- [x] For `minor` clickers every line passes the code limits with a model that ignores them.

## Review repairs

Cold review of `19176e6` found unsafe role synthesis, replacement of the required
script and inherited model-port validator growth. The baseline cache repair
landed separately in #181. The mind now requires the current hint or script,
including before caching; uncited roles use only the closed reviewed occupation
set, even for role-script packs. Two red-first regressions reproduce both speech
findings on the old code and pass after repair. No recordings were regenerated.
`node --test minds/test/villager-boundaries.test.js`: 9/9 regressions pass.
`NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`:
380/380 pass, including the inherited model-port cache regression.

## Evidence & Outcome

`node evals/villager/run.mjs`: independent oracle 166/166; actual mind 166/166,
30 recorded clicks, injected-latency p95 2000 ms (<3000), fallback 0/30 (<2%).
The normal recorded baseline is separate from 30 injected 4000 ms fault cases;
all late calls actually finish with no say. All 46 hostile replies (23 minor)
are discarded before the wire. The source replies are existing authored fixtures,
not live-model outputs. `minds/test/villager-mind.test.js`: 12/12 regressions.
`minds/test/villager-boundaries.test.js`: 9/9 regressions cover required primary
content, unsafe role metadata (including role scripts), uncited role
bearings, literal `null`/`constructor` state IDs, Unicode separators, early timer
rearming, projection-inclusive deadlines and Unicode opaque click-token bounds.
No recordings regenerated for these fixes.

`node evals/stories/run.mjs --id US-VIL-01` (also 02, 03, 04), with an owned
disposable Paper server and `demo/server.sh env`: each 1 story passed, 0 failed,
0 skipped, all three views asserted. Actual click/class/quest, recorded-port
private answer, hostile minor reply, true direction, slow/offline scripted
fallback and no late duplicate; RCON checks stationary non-trading NPCs.

The [host contract](../../minds/villager/README.md) documents trusted bindings,
explicit class budgets, opaque server quest projection, cache rotation, deadlines
and session fences. No production host, server quest schema, live provider/model,
quest mutation or conversation is claimed. The story table remains a historical
main-run snapshot (new stories are not-run there until refreshed from main).
