---
status: shipped
priority: medium
issue: 76
source: docs/roadmap.md (M6); docs/launch.md
created: 2026-12-04
---

# Build the helper inspector: the plot, the helper's trail and the job against its plan

- **Tracking issue:** [#76](https://github.com/softmax-universe/craftmax/issues/76)
- **Milestone:** M6, Safety, debugging, views and operations ([roadmap](../roadmap.md))
- **Subsystem:** ops
- **Depends on:** [helper-timeline-and-triage](helper-timeline-and-triage.md)
- **Stories:** US-OPS-03 ([stories](../stories.md))
- **Tests it must make pass:** `T-VIZ-inspector` ([tests](../tests.md))

## Problem / Motivation

A timeline says what happened; it doesn't show where. For build and mine jobs the question is spatial: what was the plan, what got placed, where did it get stuck.

## Proposed Design

- A private offline browser view from the wire log plus a trusted spatial-plan sibling journal: observed near/scan cells, the helper's trail, and planned cells coloured by matching done/pending/failed receipts. Chat remains withheld by the shared log's privacy projection.
- A time slider tied to the timeline.
- Reads a closed log snapshot. Live-follow is not implemented.

## What Not to Take / Non-Goals

- Rendering the whole world; only what the helper saw.

## Acceptance Criteria

- [x] Opening the roof-build story's log shows 200 planned cells and all of them done at the end.
- [x] A smoke test loads the page headless and finds no console errors.
- [x] It works from a log produced by the server operator's side in the shared format. Qualification: Repo Manager explicitly authorized a reference-side producer instead; no operator-produced artifact or operator acceptance is claimed.

## Evidence & Outcome

Built on merged #247/#75 (`5a648857`), preserving #44's decision/model hashes.
The Repo Manager's binding scope ruling authorized an additive trusted spatial-plan
record and reference-side producer qualification. `recordPlan` emits only accepted
typed spatial cells; `plan_sha256` equals both the recomputed projection and the
existing WireLog decision digest. Old logs show trail only / `no plan recorded`.
See [format, semantics and commands](../../ops/inspector/README.md).

- `CRAFTMAX_INSPECTOR_DIR=PRIVATE_CAPTURE CRAFTMAX_BUILD_ONLY=build-roof npm --prefix driver run conformance -- --suite build` (owned disposable Paper, fresh private capture): tests1/pass1/fail0/skip0; `Inspector written; 200 planned / 200 done / 0 pending / 0 failed`; roof200/200, trips4, actions837, rejected0, duplicate_placements0, wall72707.964ms,165.044blocks/min. Existing reducer, owner/RCON exact-world and material-conservation checks all pass. The capture observes actual serialized socket sends/received frames, not invented audit receipts. No inference call is needed.
- `CRAFTMAX_PLAYWRIGHT=/external/playwright/index.mjs node ops/inspector/browser-check.mjs PRIVATE_CAPTURE/inspector.html`: actual offline Chromium/file page, planned200/done200, console_errors0/page_errors0/network_requests0; time_slider/layer81/mobile_no_overflow all true. Default authored-wire browser fixture passes separately; it is not the physical acceptance evidence.
- `node --test ops/inspector/*.test.mjs`: tests11/pass11/fail0/skip0, including digest/foreign/duplicate/uncertain fences, non-string block rejection even with matching digests, actual root-correlated duplicate/conflicting/protocol-error receipts, temporal job replacement, mine `done/broken`, privacy, exact CLI and old-log compatibility.

This is private static forensic world data, not a whole-world renderer, enduring
world-state reconstruction, live service, production mind host, model evaluation
or deliverable adapter. Raw player-bearing logs stay private and uncommitted.
Correct-cell skips without mutation receipts remain pending/unknown. No protected
partner docs or existing decision/model privacy projection are changed.
