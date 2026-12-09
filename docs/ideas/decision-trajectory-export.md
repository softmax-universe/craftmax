---
status: idea
priority: low
issue: 133
source: cogame-crafter docs/TRAINING.md, src/crafter/training.nim; cogame-minecraft tools/export_posttrain.nim, tools/train_bridge.nim
created: 2026-12-09
---

# Export whole recorded games as training conversations

- **Subsystem:** evals, minds
- **Depends on:** [session-replay](session-replay.md), [obtain-diamond-progression-eval](obtain-diamond-progression-eval.md)

## Problem / Motivation

The eval runs produce decision records we can't train on today. cogame-crafter
and cogame-minecraft export games for post-training with rules that keep the data
clean. Without those rules, an export leaks validation games into training and
teaches from plans that were rejected.

## Proposed Design

1. `evals/export/trajectories.mjs` turns recorded sessions into chat-format
   conversations containing only what the body could see and what the mind sent.
2. The split is by whole game (seed + run ID), never by turn.
3. Rejected, capped or repaired plans are kept as context but never as labels.
4. Export fails if a session lacks a run ID, source revision or model record.
5. Optionally, a numeric bridge (observation vector → act index) for RL, kept
   separate.

## What Not to Take / Non-Goals

- No training runs, and no choice of model. That's David's decision.
- No owner chat from real players, only eval and fixture sessions.

## Acceptance Criteria

- [ ] An export test shows no game ID appears in both train and val.
- [ ] A test checks that a rejected plan never appears as an assistant label.
- [ ] Exporting a session with no run ID exits non-zero.
