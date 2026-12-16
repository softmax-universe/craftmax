---
status: idea
priority: low
issue: 130
source: coworld-minecraft game-pack/colympics.json, scripts/colympics-run.mjs, scripts/colympics-paper.sh, docs/VILLAGE-EVALS.md, scripts/village-{tasks,tally,review,panel}.mjs, scripts/outcome-runner.mjs, outcome-runner-lib.mjs
created: 2026-12-09
---

# Port Colympics, the village challenges and the paired outcome runner

- **Subsystem:** evals
- **Depends on:** [job-suite](job-suite.md) (#66); [coworld-act-parity](coworld-act-parity.md) for events that need missing acts

## Problem / Motivation

coworld-minecraft has a 12-event minigame suite (Colympics: parkour, blueprint,
gauntlet, deep_dive, boat, kitchen, spleef, cargo_hold, nightwatch, maze,
blind_vault, wool) and village construction challenges with tallies and a
review panel. It also has an outcome runner that plays two policies on the same
reset world for a fixed 600 s and keeps the reset evidence. These exercise
skills that CraftMax's job suite doesn't cover: movement, combat, and timed
co-op.

## Proposed Design

1. Port the event definitions as data under `evals/colympics/`. Each event gets
   a world snapshot, a time limit and an RCON-checked result.
2. Port the paired outcome runner. It runs both arms from the same snapshot,
   records proof of the reset, and reports per-event win/loss/tie.
3. Village challenges become job-suite plots with build checks.

## What Not to Take / Non-Goals

- Events that need acts CraftMax lacks stay deferred and are listed, not
  faked.
- Not part of the regression gate until the scores are stable.

## Acceptance Criteria

- [x] Catalog slice: `node evals/colympics/run.mjs --list` prints all 12 events, each marked runnable or deferred with concrete missing executor, grader, snapshot and capability prerequisites. See `evals/colympics/README.md`; this does not implement event execution or qualify scores.
- [ ] The paired runner refuses to report if the two arms' starting-world hashes differ.
- [ ] At least 4 events run offline on the reference fixture with recorded replies.
