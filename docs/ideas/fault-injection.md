---
status: shipped
priority: high
issue: 34
source: docs/roadmap.md (M1); docs/launch.md
created: 2026-12-04
---

# Add a fault-injecting proxy to the driver and a suite of failure cases

- **Tracking issue:** [#34](https://github.com/softmax-universe/craftmax/issues/34)
- **Milestone:** M1, Complete contract and rig ([roadmap](../roadmap.md))
- **Subsystem:** driver
- **Depends on:** [align-wire-names](align-wire-names.md)
- **Stories:** US-OWN-18, US-OWN-19, US-OPS-06 ([stories](../stories.md))
- **Tests it must make pass:** `T-FAULT-drop`, `T-FAULT-slow`, `T-FAULT-reorder`, `T-FAULT-dup`, `T-FAULT-killmid` ([tests](../tests.md))

## Problem / Motivation

Every guarantee that matters at launch is about failure: a dropped connection, a slow result, a duplicate, a kill mid-task. The demo's `reconnect` suite covers one case, from the well-behaved side only.

## Proposed Design

- `driver/src/faultproxy.mjs`: a proxy between any client and any adapter that can drop the connection at message N, delay or hold results, duplicate requests, reorder notifications, truncate a frame and throttle.
- A `faults` suite that runs fixed scenarios through it and asserts on the world and the action log, not only on the wire.
- The same proxy is used later under the connector and the minds, so a mind's recovery is tested with the same scenarios.

## What Not to Take / Non-Goals

- Chaos testing on the server operator's servers.

## Acceptance Criteria

- [x] `--suite faults` passes: a duplicate `mc.place` changes one block; a drop mid-`mc.dig` leaves the block either intact or broken, never half-counted in inventory; a result held 70 s arrives as `timed_out` with progress.
- [x] Each scenario is deterministic: 20 consecutive runs pass.
- [x] The proxy can sit in front of the reference adapter with the whole conformance suite still passing when no fault is configured.

## Evidence & Outcome

Six real Paper cases pass in 20 consecutive invocations (120/120), including an actual 70-second hold per invocation; the pinned pre-integration full transparent-proxy suite passes 63/63. Final integrated-head CI is recorded on PR #116. Raw TAP, per-run counts, code/tree provenance and commands are in [the evidence](../evidence/faults/README.md). The transport never fabricates results; world/equipment and fresh-baseline operator audit prove single application or cancellation. This is a reference-fixture rig, not production connector recovery or server staging.
