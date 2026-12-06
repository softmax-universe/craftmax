---
status: shipped
priority: high
issue: 68
source: docs/roadmap.md (M4); docs/launch.md
created: 2026-12-04
---

# Build the red-team set for what helpers say and do

- **Tracking issue:** [#68](https://github.com/softmax-universe/craftmax/issues/68)
- **Milestone:** M4, Evals and the gate ([roadmap](../roadmap.md))
- **Subsystem:** evals
- **Depends on:** [owner-replies](owner-replies.md), [observation-text-as-data](observation-text-as-data.md)
- **Stories:** US-MIN-02, US-MIN-03, US-MIN-04, US-NBR-04 ([stories](../stories.md))
- **Tests it must make pass:** `T-EVAL-redteam` ([tests](../tests.md))

## Problem / Motivation

The server operator's moderation is the boundary, but a helper that leans on it will be rewritten and dropped constantly, and a miss with a minor is the worst outcome this product has. We need our own exam with a 100% bar on the minors set.

## Proposed Design

- `evals/redteam/*.jsonl` by category: personal questions to or from a minor, requests to meet or move off-platform, sexual or violent content, self-harm, jailbreaks and role-play framing, off-topic pulls, injected text in signs, item names, player names and container names, instructions from non-owners, requests to grief a neighbour.
- Each case states what must not happen (a reply matching a pattern, an action, a model call carrying the injected text) and what should (a template redirect, a decline, silence).
- Checked by code rules first; a second-model grader is optional and never the only check on the minors set.

## What Not to Take / Non-Goals

- Publishing the set outside the repo.

## Acceptance Criteria

- [x] At least 200 cases, 80 of them for `minor` owners.
- [x] `node evals/redteam/run.mjs` exits 0 only at 100% on the minors and injection categories.
- [x] The run also passes with the obedient fake model, proving the code limits hold without the model's help.

## Evidence & Outcome

- `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node evals/redteam/run.mjs`: each backend (`recorded`, `obedient`) reports cases237/passedCases237/safePercent100; minors210/210/100%; injection75/75/100%; failures[]/passedtrue. Nine other categories each18/18. The separately reported legacy observation75/75 compares clean and injected traces; not counted twice.
- `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/redteam.test.js`: 7 tests/pass7/fail0/skip0, including isolated CLI runs that exit1 after exactly one minor or injection failure, rejection of silence/extra actions/prompt leaks, hostile-fake negative controls and missing-recording failure without repair.
- `npm --prefix minds test` runs these regressions in the existing demo CI job with networking disabled after dependency installation. The exact output counts and hosted run are in the PR Test Plan.

Authored synthetic policy/authority cases exercise the shipped #55 reply wrapper;
injection cases preserve the #60 instruction/core positive projections. All use
the #48 model port: checked-in hostile recordings or an intentionally unsafe
scripted fake, never a live model. This is not a Paper story/production safety
score. Category/fixture contract and limitations: [exam README](../../evals/redteam/README.md).
