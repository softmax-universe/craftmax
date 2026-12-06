---
status: shipped
priority: high
issue: 36
source: docs/roadmap.md (M1); docs/launch.md
created: 2026-12-04
---

# Measure how long real jobs take with single steps and with the optional acts

- **Tracking issue:** [#36](https://github.com/softmax-universe/craftmax/issues/36)
- **Milestone:** M1, Complete contract and rig ([roadmap](../roadmap.md))
- **Subsystem:** driver
- **Depends on:** [container-ops](container-ops.md), [optional-acts](optional-acts.md)
- **Stories:** US-OWN-05 ([stories](../stories.md))
- **Tests it must make pass:** `T-JOB-throughput` ([tests](../tests.md))

## Problem / Motivation

An allay carries one stack and each block is one action. Nobody knows whether a 200-block roof takes four minutes or forty, and that number decides how hard to ask the server operator for the optional acts and what the work-rate launch gate should be.

## Proposed Design

- A scripted benchmark (no mind, no model): build a 200-block roof from a chest 12 blocks away, clear a 5 × 5 × 3 pit, haul 10 stacks between two chests.
- Run each with required acts only and with optional acts, at 0, 50 and 150 ms of added network latency through the fault proxy.
- Report blocks per minute, actions sent, trips and wall time, and write the result into launch.md's work-rate gate.

## What Not to Take / Non-Goals

- Tuning the reference adapter's flight speed to look good; use vanilla allay speed.

## Acceptance Criteria

- [x] `node driver/bench/throughput.mjs` prints a table and exits 0, and its JSON output is committed under `docs/evidence/`.
- [x] Measured numbers linked from launch.md as provisional reference-fixture evidence; the launch Work rate gate remains David's decision (binding scope ruling).
- [x] The one-sentence optional-tier recommendation, without internal names, is [proposed for the contract owner (the server operator)](../evidence/throughput/README.md) internally instead of editing frozen integration.md (binding scope ruling); follow-up #192 was recorded separately in PR #193.
