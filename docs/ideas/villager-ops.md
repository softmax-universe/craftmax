---
status: shipped
priority: high
issue: 28
source: docs/roadmap.md (M1); docs/launch.md
created: 2026-12-04
---

# Add AI villagers to the spec, reference adapter and suite, with the scripted fallback

- **Tracking issue:** [#28](https://github.com/softmax-universe/craftmax/issues/28)
- **Milestone:** M1, Complete contract and rig ([roadmap](../roadmap.md))
- **Subsystem:** spec, adapter, driver
- **Depends on:** [align-wire-names](align-wire-names.md)
- **Stories:** US-VIL-01, US-VIL-04, US-VIL-05 ([stories](../stories.md))
- **Tests it must make pass:** `T-CONF-villager` ([tests](../tests.md))

## Problem / Motivation

AI villagers are the second helper in the rollout. `villager.clicked` and `villager.say` exist only as a table row, and the 3-second fallback to a scripted line is unimplemented anywhere.

## Proposed Design

- `villager.clicked {player, data_class, villager, quest_state}` on a right-click; `villager.say {villager, player, text}` answers that click only.
- The adapter holds a per-click window (default 3 s, configurable). A `villager.say` inside it is moderated and shown to the clicker; after it, the villager's scripted line is shown and a late `villager.say` is `rejected` / `too_late`.
- Villagers in the reference adapter: a tagged villager with no trades, no movement, a name from the approved list and a scripted line in config. `quest_state` is an opaque JSON object set by an operator command in tests.
- A villager never receives chat, and never speaks unless clicked.

## What Not to Take / Non-Goals

- Quests, trading or movement.
- The server operator's real quest-state shape (an open point); the field stays opaque until agreed.

## Acceptance Criteria

- [x] `--suite villager` passes: click → event with the clicker's data class; say → only the clicker sees it; no answer → scripted line at the window; late answer → `too_late`.
- [x] Two players clicking the same villager get independent windows.
- [x] With the runtime disconnected every click shows the scripted line.

## Evidence & Outcome

`villager.clicked` and `villager.say` additionally carry a required opaque `click`
token, echoed with the villager and pseudonymous player IDs. This distinguishes
independent, overlapping clicks (including repeats by the same player) and fences
old sessions. The 3 s monotonic window is configured in `villagers.yml`; a refused
moderated reply leaves the script armed. Socket replacement never replays clicks
and never suppresses their fallback. No model/provider or quest logic is added.

- `demo/server.sh up; eval "$(demo/server.sh env)"; npm --prefix driver run conformance -- --suite villager`: 8 tests, 8 pass, 0 fail/skipped. Minor/adult clicks, private answers, opaque quest state, fallback timing, late/consumed/token-mismatch replies, two players and overlapping repeat clicks, moderation, offline/replacement, and operator/kill/off-hand fences.
- Same command with `--suite menu --suite talk --suite villager`: 26/26 pass, zero failures/skips; existing allay talk/menu behavior retained.
- `npm --prefix driver test`: 499 tests, 499 pass, 0 fail/skipped.
- `export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test check jar)`: BUILD SUCCESSFUL, XML 329 tests, 0 failures/errors/skips; includes exact-deadline and monotonic-wrap window tests.

This closes the reference contract/fixture, not the villager mind (#61), server quest
shape, production lore or vanilla-human story acceptance.
