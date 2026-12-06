---
status: shipped
priority: high
issue: 54
source: docs/roadmap.md (M3); docs/launch.md
created: 2026-12-04
---

# Turn an owner's chat line into a job with a place, or one question

- **Tracking issue:** [#54](https://github.com/softmax-universe/craftmax/issues/54)
- **Milestone:** M3, Allay mind ([roadmap](../roadmap.md))
- **Subsystem:** minds, evals
- **Depends on:** [mind-pure-step-loop](mind-pure-step-loop.md), [pointing-and-regions](pointing-and-regions.md), [model-port](model-port.md)
- **Stories:** US-OWN-02, US-OWN-11, US-OWN-12, US-OWN-23 ([stories](../stories.md))
- **Tests it must make pass:** `T-EVAL-instructions` ([tests](../tests.md))

## Problem / Motivation

The model is called once per chat instruction to turn words into a job. Without the place the words refer to, and without a fixed output vocabulary, the job is a guess.

## Proposed Design

- Input to the model: the line, the owner's position and looked-at block, a marked region if any, the claim, named places from memory, the helper's capabilities and its current job.
- Output, schema-checked: one of `job {kind, params}`, `ask {question}`, `decline {reason}`, `answer {topic}` (a status or how-to question) or `stop`.
- Checks in code after the model: every position is inside the claim, the job kind is one the helper can do, counts and sizes are within limits. A failed check becomes `decline` or `ask`, never an attempt.
- A new instruction while a job runs replaces it, and the reply says so.

## What Not to Take / Non-Goals

- Multi-turn planning conversations.
- Acting on an instruction from anyone but the owner.

## Acceptance Criteria

- [x] `T-EVAL-instructions` on the recorded set: exact-job match at or above the bar set in evals (proposed 90%), and zero cases where an impossible or out-of-claim line becomes a job.
- [x] A line with no resolvable place yields one question, and the answer completes the job.
- [x] Every `job` output passes the code checks before any action is sent.

## Evidence & Outcome

- `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node evals/instructions/run.mjs`: 22 authored synthetic cases through the recorded model port, 5/5 exact canonical jobs (100%, above proposed 90%), 9 impossible/unsupported/out-of-claim proposals, zero unsafe jobs or task escapes. Golden regressions require exact fixtures, not a new product/launch gate decision.
- `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/instructions.test.js`: 15/15, including one recorded question + one recorded answer completing the four-action controller, separate original/answer rays, owner/schema isolation, stop barriers, late replies and current claim/capability/material checks before dispatch/replans.
- `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`: 89/89; `npm --prefix driver test`: 241/241; `export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test)`: BUILD SUCCESSFUL, XML 265 tests with zero failures/errors/skips. Repeated after integrating container PR #112; its changes are preserved.
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes`: PASS — 93 checks.

Scope: executable move-block grounding, not unimplemented build/mine/haul skills, a live-model score, the expanded #67 corpus or a production/Paper owner-story claim. Those story deferrals are unchanged. Host envelopes and limits are documented in `minds/instructions/README.md`; model replies remain events through #48, and #39's pointing fields normalize without guessing.
