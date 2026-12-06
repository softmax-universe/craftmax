---
status: shipped
priority: high
issue: 62
source: docs/roadmap.md (M5); docs/launch.md
created: 2026-12-04
---

# Define the knowledge pack a villager speaks from

- **Tracking issue:** [#62](https://github.com/softmax-universe/craftmax/issues/62)
- **Milestone:** M5, AI villagers ([roadmap](../roadmap.md))
- **Subsystem:** minds, core_design
- **Depends on:** none
- **Stories:** US-VIL-03 ([stories](../stories.md))
- **Tests it must make pass:** `T-EVAL-villager` ([tests](../tests.md))

## Problem / Motivation

A villager that invents directions is worse than a scripted one. The server operator owns lore, quests and geography, and how the server operator hands them over is an open point. We need our own format now so the mind and the evals can be built against it.

## Proposed Design

- A pack per town: `villagers.json` (name, role, place, scripted line), `places.json` (named places with positions and directions between them), `quests.json` (quest id, states, the hint for each state), `lore.md` (short approved paragraphs).
- The mind may only state a direction or quest hint that is in the pack; the reply schema carries the ids of the facts it used, and a line citing none is treated as small talk limited to the villager's role.
- A validator, and a sample pack for the reference server's test town.
- An import step is left for whatever the server operator provides.

## What Not to Take / Non-Goals

- Copying the server operator's documents into the repo.
- Retrieval infrastructure; packs are small enough to load whole.

## Acceptance Criteria

- [x] `node minds/villager/validate-pack.mjs packs/demo-town` exits 0.
- [x] Every line in the villager eval set that contains a direction cites a `places.json` fact that makes it true.
- [x] The format is described in one section of design.md.

Item 2 is verified by the offline villager eval set (#69):
`node evals/villager/run.mjs` checks every displayed direction against its
coordinate-backed fact, including negative fixtures for false bearings and
unrelated citations. The pack validator also checks scripted lines and hints.
