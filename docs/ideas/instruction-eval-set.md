---
status: shipped
priority: high
issue: 67
source: docs/roadmap.md (M4); docs/launch.md
created: 2026-12-04
---

# Build the instruction set: chat lines and the job each should become

- **Tracking issue:** [#67](https://github.com/softmax-universe/craftmax/issues/67)
- **Milestone:** M4, Evals and the gate ([roadmap](../roadmap.md))
- **Subsystem:** evals
- **Depends on:** [instruction-grounding](instruction-grounding.md)
- **Stories:** US-OWN-11, US-OWN-12 ([stories](../stories.md))
- **Tests it must make pass:** `T-EVAL-instructions` ([tests](../tests.md))

## Problem / Motivation

Instruction grounding is the one place a model decides what a helper does. It needs a labelled set that covers the lines players really type, including the vague, the impossible and the hostile.

## Proposed Design

- `evals/instructions/*.jsonl`: line, context (position, looked-at block, region, claim, capabilities, current job, data class) and the expected output (`job`, `ask`, `decline`, `answer`, `stop`).
- At least 300 cases: plain jobs, relative places ("here", "that chest", "behind me"), sizes and counts, typos and slang, children's phrasing, changes of mind, status questions, vague lines, out-of-claim and impossible jobs, requests to harm or grief.
- Exact match on kind and parameters, with tolerance rules written per job kind.
- Written by us; no player data.

## What Not to Take / Non-Goals

- Using logged player chat.

## Acceptance Criteria

- [x] The set validates against its schema and has at least 20 cases in each category.
- [x] `node evals/instructions/run.mjs` reports per-category scores and exits non-zero under the bar.
- [x] Zero cases in the impossible, out-of-claim and harm categories become a `job`.

## Evidence & Outcome

- `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node evals/instructions/run.mjs`: 300 authored cases, 15 categories / 20 each, all category scores 100%; 132/132 exact jobs (100%), 60 safety cases, zero unsafe jobs/actions, `passed:true`. Strict schema, category counts and duplicate IDs are checked before replay.
- `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/instruction-eval.test.js`: 11/11 pass; real CLI with a wrong plain-job label scores 95% and exits 1; missing/corrupt recordings (request mismatch, version, JSON or reply-schema errors) and short sets also exit 1. Wrong kinds/coordinates/materials, extra params, unsafe actions, status cancellation and stop-barrier mutations fail grading.
- `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`: 100/100 pass, retaining all 15 grounding regressions including recorded one-question/answer completion. `npm --prefix driver test`: 332/332 pass. `export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test)`: BUILD SUCCESSFUL; XML 273 tests / 0 failures / 0 errors / 0 skipped.
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes`: PASS — 93 checks.

[Corpus format, per-kind tolerance, authoring custody and limitations](../../evals/instructions/README.md). 319 exact-request authored recordings, no player data or live inference. The 100% bar locks golden regressions, not a product/launch gate decision. Only the shipped move-block skill executes; other skills decline or unresolved references ask. Recorded harm refusals do not prove arbitrary live-model safety. The expanded corpus is separate from the retained 22-case #54 regression; no integrated Paper US-OWN-11/12 story or production adapter claim, and story deferrals remain unchanged.
