---
status: idea
priority: medium
issue: 82
source: docs/roadmap.md (M6); docs/launch.md
created: 2026-12-04
---

# Roll a new mind version out to a share of helpers, and roll it back

- **Tracking issue:** [#82](https://github.com/softmax-universe/craftmax/issues/82)
- **Milestone:** M6, Safety, debugging, views and operations ([roadmap](../roadmap.md))
- **Subsystem:** ops, connector
- **Depends on:** [runtime-image](runtime-image.md), [metrics-and-alerts](metrics-and-alerts.md), [regression-gate](regression-gate.md)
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
