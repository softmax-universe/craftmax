---
status: shipped
priority: medium
issue: 75
source: docs/roadmap.md (M6); docs/launch.md
created: 2026-12-04
---

# Show one helper's timeline, and queue the stuck ones

- **Tracking issue:** [#75](https://github.com/softmax-universe/craftmax/issues/75)
- **Milestone:** M6, Safety, debugging, views and operations ([roadmap](../roadmap.md))
- **Subsystem:** ops
- **Depends on:** [wire-log-trace-id](wire-log-trace-id.md)
- **Stories:** US-OPS-03, US-OPS-09 ([stories](../stories.md))
- **Tests it must make pass:** `T-VIZ-timeline` ([tests](../tests.md))

## Problem / Motivation

An operator answering "why did Pip stop?" needs events, decisions, model calls, actions, results and lines in one ordered view, and a list of helpers that gave up.

## Proposed Design

- A static page generated from a wire log and the mind's journal: one row per step, expandable to the prompt, the reply and the action results.
- A triage list: helpers whose job ended in a help message, sorted by time, each linking to its timeline and its replay command.
- Grouping by cause (reason code and job kind) so repeated failures become one item, and one click files it as an idea.

## What Not to Take / Non-Goals

- A live service in the first version; files and a static site.

## Acceptance Criteria

- [x] `node ops/timeline.mjs <log> --body <id>` writes a page that renders with no network access.
- [x] For the stuck-helper story, the triage list has one entry with the right cause.
- [x] The page shows nothing about players other than the owner's pseudonymous ID.

## Evidence & Outcome

Built on merged #219/#44 (`5702d71`), not a parallel log format.
`node --test ops/timeline/*.test.mjs`: 12 tests,12 pass,0 fail/skip.
`npm --prefix ops test`:151 tests,147 pass,0 fail,4 explicit pre-existing
optional-environment skips. `CRAFTMAX_PLAYWRIGHT=/external/playwright/index.mjs
node ops/timeline/browser-check.mjs`: offline Chromium renders12 rows,1 queue
entry with cause `stuck/come`,0 network requests,0 page errors,0 raw-player-text
matches; details expand, triage anchor resolves,390px page has no overflow.
The tests also run the exact bare `node ops/timeline.mjs LOG --body ID`
command successfully, then the optional trusted-journal form for triage.

The stuck story executes the real small-job reducer and WireLog offline; it is
not a Paper/world, live-model or production-host claim. A typed host journal
supplies real job/help transitions; wire refusals alone leave the queue unknown.
Same-owner grouping/deduplication, later-state clearing and hostile privacy cases
are covered. Prompt/reply/chat remain hashed or withheld per #44. Replay links
regenerate a static forensic view; lossless world replay (#74), automatic idea
filing and live fleet integration are not added. See [contract](../../ops/timeline/README.md).
