---
status: idea
priority: medium
issue: 86
source: docs/roadmap.md (M8); docs/launch.md
created: 2026-12-04
---

# Run the conformance suite, the stories and a load test on the server operator's staging server

- **Tracking issue:** [#86](https://github.com/softmax-universe/craftmax/issues/86)
- **Milestone:** M8, server staging and launch ([roadmap](../roadmap.md))
- **Subsystem:** ops, partner_proposal
- **Depends on:** [conformance-kit](conformance-kit.md), [load-and-soak](load-and-soak.md), [story-runner](story-runner.md)
- **Stories:** US-SRV-01, US-MOD-01, US-MOD-04, US-MOD-05 ([stories](../stories.md))
- **Tests it must make pass:** `T-SRV-conformance`, `T-SRV-stories`, `T-SRV-load` ([tests](../tests.md))

## Problem / Motivation

Everything before this runs against our reference adapter. Launch gates are defined on the server operator's staging server with the server operator's mod, moderation and limits. This is blocked on the server operator providing staging and test accounts.

## Proposed Design

- A config for the kit and the story runner that points at the server operator's staging endpoint and fixtures.
- Record every difference between the reference adapter and the server operator's adapter as either a kit bug, a reference bug or an interface question.
- Run the load profile at each rollout stage's size and fill in launch.md's gates with measured numbers.

## What Not to Take / Non-Goals

- Starting before the server operator has a staging server; until then this stays `idea`.

## Acceptance Criteria

- [ ] The kit's report on the server operator's adapter is committed (no operator-confidential content).
- [ ] Stories tagged `needs: server` pass.
- [ ] launch.md has measured values for every gate at the first stage's size.
