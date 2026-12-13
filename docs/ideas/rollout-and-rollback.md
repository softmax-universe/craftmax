---
status: in-progress
priority: medium
issue: 82
source: docs/roadmap.md (M6); docs/launch.md
created: 2026-12-04
---

# Roll a new mind version out to a share of helpers, and roll it back

- **Tracking issue:** [#82](https://github.com/softmax-universe/craftmax/issues/82)
- **Milestone:** M6, Safety, debugging, views and operations ([roadmap](../roadmap.md))
- **Subsystem:** ops, connector
- **Depends on:** current Coglet rollout/job-reconciliation contract (not yet available), [metrics-and-alerts](metrics-and-alerts.md), [regression-gate](regression-gate.md). Historical [runtime-image](runtime-image.md) product dependency was retired by PR #354; its completion is not rollout acceptance.
- **Stories:** US-OPS-05 ([stories](../stories.md))
- **Tests it must make pass:** `T-OPS-rollback` ([tests](../tests.md))

## Problem / Motivation

Minds will change weekly once an optimizer is working on them. A bad version must reach few helpers and be gone in minutes, including on a runtime the server operator hosts.

## Proposed Design

- Versions are pinned per helper ID; a rollout assigns a share by stable hash, watches the gates for that share and proceeds or stops automatically.
- Rollback is a pin change; the helper's memory format is versioned and an older mind can read a newer file or refuses and starts the job from state.
- For an operator-hosted runtime, the same mechanism inside the image, with the server operator choosing when to take a new image.

## What Not to Take / Non-Goals

- Per-owner opt-in to experiments.

## Acceptance Criteria

- [ ] `T-OPS-rollback`: a version with a planted fault is stopped at the canary share by the gates and rolled back with no job lost.
- [ ] Two versions run side by side on the load rig with metrics split by version.

## Compatibility checkpoint — Part of #82

Hard part: preserve authoritative unfinished-job disposition across code changes;
a stopped or refused deployment is not a lossless rollback. The original two
acceptance boxes above remain unchanged and unproved. The bounded current slice
is documentation of existing compatibility, not implementation of rollout.

At `67db4718`, merged PR #354 (`5dae4c0ecd12fb34c4e73ca44975974fac34ee95`)
removed `connector/runtime/product/`, its config-v2/job-v1 contracts, the product
image target and `ops/image/test.sh`. Do not restore that retired implementation
or consume the historical schema pins in runtime-image as current contracts.

Current source boundaries:

- [Native companion](../../examples/coglet-companion/README.md#bounded-additional-guest-embedding-increment-not-a-five-way-router)
  embeds pinned guest bytes. `src/guests.rs:154-180` compares retained WAL setup
  (manifest, Wasm and provenance), refuses a changed bundled revision and refuses
  recovered pending events without explicit reconciliation. The supported code
  update is Stop, host shutdown, retained old state and a fresh approved state
  directory; jobs/effects are not replayed. Switching the executable back is not
  a proved job-preserving rollback.
- [Helper guest](../../coglets/minecraft-helper/README.md#required-invariants)
  binds completions to owner/executor/epoch/deadline and separately enrolled body
  links. Config removal fences retained work; roster changes require a fresh
  generation. These are authority fences, not a cross-version migration API.
- [Coglet architecture](../../coglets/README.md#relational-patterns--design-invariants)
  describes runtime-owned TreeHash patch probation/rollback. That general runtime
  mechanism does not establish per-helper canary selection, metric gating or
  unfinished Minecraft job reconciliation in this companion.
- [Metrics](../../ops/metrics/metrics.mjs) admits configured server aliases, helper
  kinds and closed per-metric enums; no mind-version label exists. The #79
  fire/clear load fixture and #70 score-regression gate are prerequisites, not a
  deployed automatic canary controller. Neither authorizes production thresholds.

Remaining implementation contract before resuming the original acceptance:

1. Specify the existing runtime integration point for per-helper immutable version
   assignments and old/new code admission; keep all authority/Stop fences intact.
2. Specify versioned state compatibility and explicit unfinished/uncertain-job
   disposition on update and rollback. Never infer completion or retry a physical
   effect from an absent receipt.
3. Define bounded version-cohort metrics and gate inputs without player/helper
   identity labels; gate numbers and model selection remain David's decisions.
4. Exercise a planted-fault canary and both-version load run using recorded replies,
   including independent job/world/receipt evidence. Only then tick the boxes.

No canary, rollback, no-lost-job, container update or production acceptance is
claimed by this checkpoint. #82 stays open; no new backend or contract is invented.
