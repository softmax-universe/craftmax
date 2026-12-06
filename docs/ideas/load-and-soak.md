---
status: in-progress
priority: high
issue: 80
source: docs/roadmap.md (M6); docs/launch.md
created: 2026-12-04
---

# Run load and soak tests with simulated owners

- **Tracking issue:** [#80](https://github.com/softmax-universe/craftmax/issues/80)
- **Milestone:** M6, Safety, debugging, views and operations ([roadmap](../roadmap.md))
- **Subsystem:** ops, evals
- **Depends on:** [simulated-owner](simulated-owner.md), [aide-shim](aide-shim.md), [metrics-and-alerts](metrics-and-alerts.md)
- **Stories:** US-OPS-10, US-OPS-06 ([stories](../stories.md))
- **Tests it must make pass:** `T-LOAD-fleet`, `T-SOAK-24h`, `T-LOAD-recovery` ([tests](../tests.md))

## Problem / Motivation

Launch means thousands of helpers at once. The gates must hold at that size, for a day, through restarts. The first target is our own rig; the second is the server operator's staging server.

## Proposed Design

- A load profile: owners arrive and leave, each gives an instruction every few minutes, a share click villagers. Sizes 300, 1,000 and 3,000 helpers across several adapters.
- Real reference adapters up to the size one machine can hold; the wire-level fake beyond it, with the difference stated.
- Scenarios during load: restart a runtime instance, restart a server, rotate a token, kill-all and release, drop the model for five minutes.
- A 24-hour soak at 1,000 helpers watching memory, file handles and log growth.

## What Not to Take / Non-Goals

- Load on the server operator's production servers.

## First slice (Part of #80)

The [bounded socket fleet fixture](../../ops/load/README.md) now runs300/1000/3000
synthetic owners through real Connector sockets and scripted stop-probe receipts.
[Retained results](../evidence/load/README.md):1500/1500,5000/5000,15000/15000;
zero failed probes, sampled FDs22/31/22. No mind/model, AIDE, Paper, physical
job/gate, recovery or24-hour clearance. Short-run RSS increases are retained,
not called a stable trend. All original acceptance boxes remain open.

## Acceptance Criteria

- [ ] `T-LOAD-fleet`: at 3,000 helpers every launch gate we can measure on our rig holds, and results are committed under `docs/evidence/load/`.
- [ ] `T-SOAK-24h`: no growth trend in memory or handles; zero helpers lost.
- [ ] `T-LOAD-recovery`: each scenario returns to all-working inside the recovery gate, which is then written into launch.md.
