---
status: shipped
priority: low
issue: 40
source: docs/roadmap.md (M7); docs/launch.md
created: 2026-12-04
---

# Publish saved test worlds with reference paths and costs

- **Tracking issue:** [#40](https://github.com/softmax-universe/craftmax/issues/40)
- **Milestone:** M7, Silicon golem ([roadmap](../roadmap.md))
- **Subsystem:** driver
- **Depends on:** [golem-body](golem-body.md)
- **Stories:** US-SRV-02 ([stories](../stories.md))
- **Tests it must make pass:** `T-PATH-reference` ([tests](../tests.md))

## Problem / Motivation

The server operator builds the Java pathfinding. The design offers saved worlds with mineflayer-pathfinder's paths and costs so the server operator can compare. None exist.

## Proposed Design

- Ten small saved worlds (flat, stairs, pit, water, lava edge, door, ladder, wall to dig through, bridge gap, claim edge).
- For each, start and goal, the reference path, its cost, and whether digging or placing was needed, as JSON.
- A comparison script that takes a path from any implementation and reports the cost ratio.

## What Not to Take / Non-Goals

- Porting a pathfinder to Java.
- GPL or LGPL code.

## Acceptance Criteria

- [x] `node driver/bench/paths.mjs --check` regenerates every reference path and matches the checked-in files.
- [x] The golem body in the reference adapter reaches the goal on at least eight of ten worlds; the misses are listed.

## Evidence & Outcome

- `node driver/bench/paths.mjs --check`: all ten regenerated paths match byte-for-byte; all ten independently edge-replay at cost ratio1. No server/network/model required. Saved voxel volumes and JSON paths include start/goal, engine/data versions, parsed-world hash, cost and dig/place flags; `--compare WORLD candidate.json` independently validates/costs coordinate paths.
- `CRAFTMAX_PATH_DISPOSABLE=yes node --test driver/bench/golem.test.mjs`: ten actual Paper checks pass; eight real `done/arrived` outcomes, two recorded `timed_out` misses (ladder: no climb primitive; wall: goto never implicitly excavates). Bridge uses three explicit protected ordinary placements, not operator gap-filling. Open-door, saved-ramp and dry-detour scope is explicit.
- [Runbook and cost semantics](../../driver/bench/README.md); [raw receipts, positions, TAP, failed attempt and commands](../evidence/path-reference-worlds/README.md). Runtime/fixture source `3c09c66b7e291068d41a4dd5aa61fbbaec271353` builds on merged golem PR188. Reference fixtures only, no Java pathfinder port, partner-rule change or server delivery.
