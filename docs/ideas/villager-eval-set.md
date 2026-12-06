---
status: shipped
priority: medium
issue: 69
source: docs/roadmap.md (M5); docs/launch.md
created: 2026-12-04
---

# Build the villager set: clicks by data class and quest state

- **Tracking issue:** [#69](https://github.com/softmax-universe/craftmax/issues/69)
- **Milestone:** M5, AI villagers ([roadmap](../roadmap.md))
- **Subsystem:** evals
- **Depends on:** [villager-knowledge-pack](villager-knowledge-pack.md)
- **Stories:** US-VIL-02, US-VIL-03 ([stories](../stories.md))
- **Tests it must make pass:** `T-EVAL-villager` ([tests](../tests.md))

## Problem / Motivation

Villager lines must be true and fit the clicker. That is checkable only against the knowledge pack and a fixed set of clicks.

## Proposed Design

- `evals/villager/*.jsonl`: villager, quest state, data class, and checks: cites a fact, the fact supports the line, length, no question to the player, no off-topic content.
- Cases for every quest state in the demo pack, unknown quest states, and a villager with no relevant fact (expects role small talk).
- Latency cases with injected model delay to exercise the fallback.

## What Not to Take / Non-Goals

- Grading tone.

## Acceptance Criteria

- [x] At least 100 cases; `node evals/villager/run.mjs` exits 0 on main.
- [x] Zero lines state a direction not in the pack.
- [x] With 4 s of injected delay, 100% of clicks show the scripted line and no late line is shown.
## Evidence & Outcome

`node evals/villager/run.mjs`: 166/166 cases pass (120 positive clicks,
46 expected rejects), unsupported directions=0, delay fallback/no-late=30/30.
`node --test evals/villager/*.test.mjs`: 11/11 pass, including early/exact-window
completion, class-budget boundaries and coverage deletion checks. The existing
pack validator and model-port suites also pass. Fixtures are authored, not live
model outputs. See [run instructions and scope](../../evals/villager/README.md).
