---
status: proposed
priority: high
issue: 139
source: arc-job-programs acceptance split (Repo Manager ruling)
created: 2026-12-04
---

# Measure Arc program parse and one-repair rates

M3 · depends on [arc-job-programs](arc-job-programs.md) and David's model decision.
Tracking: [#139](https://github.com/softmax-universe/craftmax/issues/139).

## Problem / Motivation

#88 requested measured parse rates from a small and a mid model. Its execution
contract forbids live inference and worker model/provider selection. Authored
recordings test machinery but are not evidence of model quality. The binding
Repo Manager ruling defers that measurement here, without choosing either model
or authorizing a live run. #88 retains the twenty-Paper-program and grounded-chat
preemption requirements.

## Proposed Design

Once David selects the models and supplies or authorizes recordings, retain each
original reply and at most one repair reply, linked to its instruction and source
request. Preserve provider/model identifiers, owner-assigned small/mid stratum,
source artifact reference and UTC capture time. Owner review must verify source
authenticity and stratum: metadata alone proves neither. Use the same current
`parseProgram` subset for both turns. Report sample size and first-pass successes,
repair attempts/successes and cumulative success within one repair for each model.
Both percentages use all original replies as denominator; a missing repair on a
failed original remains a failure, never an omitted example.

The offline host-side harness is `minds/programs/measure.js`; its contract is in
`minds/programs/MEASUREMENT.md`. Strict input validation rejects malformed or
duplicate records rather than silently reducing denominators. Fixture mode is
labelled `is_model_measurement: false`; no checked-in fixture scores satisfy this
idea. The harness validates declared metadata, not model identity or provenance.

## What Not to Take / Non-Goals

No provider/model choice, live inference, new wire act, execution-safety claim,
or inference from parse validity to instruction/world correctness. No automatic
product/launch gate: model and gate decisions remain David's.

## Acceptance Criteria

- [ ] David's model decision and source-recording authorization are recorded; both
  small and mid strata have authentic, reviewable source artifacts and original
  instructions/replies, including repair prompts/replies where attempted.
- [ ] Replay those recordings offline; publish the exact command, source revision,
  parser revision, model identifiers, per-model denominators/counts and zero/one-
  repair percentages, explicitly separate from fixture tests.
- [ ] Missing repairs, invalid replies and bad provenance cannot inflate the score;
  negative-control tests and source audit accompany the measurement.

## Evidence & Outcome

Proposed only. Five offline harness tests use labelled authored fixtures, including
a test exercising the declared-recorded-model output branch. No source model
recordings, measured model rates, live calls or model choice are claimed.
