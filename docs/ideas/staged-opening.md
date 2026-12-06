---
status: shipped
priority: medium
issue: 31
source: docs/roadmap.md (M1); docs/launch.md
created: 2026-12-04
---

# Add a staged-opening control to the reference adapter and the suite

- **Tracking issue:** [#31](https://github.com/softmax-universe/craftmax/issues/31)
- **Milestone:** M1, Complete contract and rig ([roadmap](../roadmap.md))
- **Subsystem:** adapter, driver
- **Depends on:** [align-wire-names](align-wire-names.md)
- **Stories:** US-MOD-05 ([stories](../stories.md))
- **Tests it must make pass:** `T-CONF-opening` ([tests](../tests.md))

## Problem / Motivation

Launch is staged: a list of owners, then a share of players, then everyone, with the server operator able to turn it back down. Nothing in the rig models this, so we can't test what happens to a helper whose owner falls out of the share.

## Proposed Design

- Operator commands `helper open list <players>`, `helper open share <percent>`, `helper open all`, `helper open none`. Membership in a share is a stable hash of the player ID.
- An owner who falls outside gets `body.gone` / `switched_off`; their helper waits and rejects actions with `switched_off`. Coming back inside sends `body.appeared`.
- The setting is saved to disk and survives a restart.

## What Not to Take / Non-Goals

- Any wire operation for Softmax to change the opening; it is the server operator's control only.

## Acceptance Criteria

- [x] `--suite opening` passes: list, share up, share down mid-task, none.
- [x] Turning the share down cancels running tasks for the dropped owners within one second and leaves the others untouched.

## Evidence & Outcome

`eval "$(demo/server.sh env)"; npm --prefix driver run conformance -- --suite opening`
passes two real-Paper tests: list/none/all, permission and malformed-command fences,
closed observations/actions, restart identity, share up/down mid-task, an unaffected
owner's completed task, and unchanged cohorts after restart. The first measured
withdrawal cancelled in 6 ms (<1 s); the suite asserts this bound on every run.

`core/StagedOpeningTest` additionally checks nested shares for 10,000 UUIDs,
0/100 endpoints, every persisted mode, malformed snapshots and failed writes.
An absent file retains existing reference-world behavior (all); a corrupt file
refuses adapter startup. `opening.txt` is atomically replaced before publishing
a cohort; save failure leaves the old setting unchanged. List names must be
online or supplied as canonical UUIDs; unknown names reject the whole command.
No wire setter, live model, server server change or launch gate claim is added.
