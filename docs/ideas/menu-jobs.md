---
status: shipped
priority: medium
issue: 59
source: docs/roadmap.md (M3); docs/launch.md
created: 2026-12-04
---

# Offer jobs from the helper's menu

- **Tracking issue:** [#59](https://github.com/softmax-universe/craftmax/issues/59)
- **Milestone:** M3, Allay mind ([roadmap](../roadmap.md))
- **Subsystem:** minds
- **Depends on:** [menu-ops](menu-ops.md), [skill-build](skill-build.md), [skill-mine](skill-mine.md)
- **Stories:** US-OWN-08 ([stories](../stories.md))
- **Tests it must make pass:** `T-STORY-US-OWN-08` ([tests](../tests.md))

## Problem / Motivation

Menus are the path that needs no model and no typing, which matters most for younger players. The mind has to build a menu from what this helper can do here and map a choice straight to a skill.

## Proposed Design

- On `mc.clicked`, send `menu.open` with the jobs available now: follow, wait, haul between named places, build a named shape at the looked-at block, clear a marked region, and a status item showing the current job.
- `menu.chosen` maps to a job with no model call; missing parameters open a second page (size, material) rather than a chat question.
- Labels are fixed strings from a reviewed list.

## What Not to Take / Non-Goals

- Free text in menus.

## Acceptance Criteria

- [x] A full build job is started and finished using only clicks, with zero model requests in the wire log.
- [x] Every label is in the reviewed list file.
- [x] The menu shows only jobs whose acts the helper reports.

## Evidence & Outcome

`node evals/stories/run.mjs --id US-OWN-08` with disposable Paper running:
**1 story / 1 passed / 0 failed / 0 skipped**, all three views pass. Five actual
owner clicks open four menus and finish **9/9** oak-plank floor cells. Wire:
**50 outgoing actions, 9 places, 0 model requests, 0 schema violations**. Owner
block packets and independent RCON checks include a one-cell halo; source/hand
are empty and there are no dropped items. `evals/out/menu-wire.jsonl` retains
105 normalized event/action/result rows without authenticated hello credentials;
a retained real run is in [the evidence](../evidence/menu-jobs/README.md).

`minds/menu/labels.js` is the reviewed fixed vocabulary; the story asserts every
outgoing title/item label against it and observes chosen labels plus local Stop
in actual client windows. No owner/world prose becomes a menu label.

The same story independently removes each required action: **26 capability
omissions / 26 jobs hidden**. `node --test minds/test/menu.test.js` also covers
missing places/menu support, stale/wrong-owner/body/pre-ack/invented choices,
consumed-page replay, unavailable bodies, busy status, claim/ray refusals and all
24 shape/size/material combinations. The controller compiles direct typed jobs
into the landed build/mine/haul/small-job reducers, never a model request.

This is an opt-in pure host seam and executable reference story, not production
claim/place discovery or runtime deployment. Menu haul faults resolve the existing
empty-plan owner-help decision locally without emitting a model request; stop
receipts, held items and failed-action bans remain authoritative. Occupied-hand,
rejected movement and stuck-action regressions retain the stop barrier, ignore
external model replies and prove later explicit admission (59/59 menu tests).
Trusted immutable body capabilities,
claim and materials/delivery bindings are required; recreate and reconcile on
session/kit/claim changes. See `minds/menu/README.md`. Adapter-local Stop remains
unchanged, and the existing `menu` suite still tests it without the runtime.
