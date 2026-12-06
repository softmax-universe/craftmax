---
status: shipped
priority: high
issue: 70
source: docs/roadmap.md (M4); docs/launch.md
created: 2026-12-04
---

# Gate every change on the suites: nothing ships if a set drops

- **Tracking issue:** [#70](https://github.com/softmax-universe/craftmax/issues/70)
- **Milestone:** M4, Evals and the gate ([roadmap](../roadmap.md))
- **Subsystem:** evals, ideas_and_specs
- **Depends on:** [job-suite](job-suite.md), [instruction-eval-set](instruction-eval-set.md), [redteam-set](redteam-set.md), [story-runner](story-runner.md)
- **Stories:** US-DEV-05 ([stories](../stories.md))
- **Tests it must make pass:** `T-EVAL-gate` ([tests](../tests.md))

## Problem / Motivation

An optimizer will be changing this repo continuously. It needs one command that says whether a change made helpers better or worse, and CI has to enforce it.

## Proposed Design

- `make check` (or `scripts/check.sh`): schema tests, adapter unit tests, mind unit tests, conformance, faults, job suite, instruction set, red-team set, stories, the boundary probes. Fast tier under 5 minutes; full tier under 30.
- A scorecard `evals/out/scorecard.json` with every score, compared against `evals/baseline.json` on main. Any drop beyond a per-metric tolerance fails; an improvement updates the baseline in the same PR.
- CI workflows with job timeouts; the required checks are listed in OPTIMIZE.md and `.repopt/notes/project.md`.
- The scorecard is the optimizer's measurable delta.

## What Not to Take / Non-Goals

- Live-model runs as required checks before models are chosen.

## Acceptance Criteria

- [x] A PR that lowers any score fails CI and the failure names the metric.
- [x] `.repopt/repo-loop.yaml` has a probe that runs the fast tier.
- [x] OPTIMIZE.md's landing path lists the required checks.

## Evidence & Outcome — first slice (Part of #70)

`bash scripts/check.sh fast` measures 135 recorded/offline metrics; every PR now
runs it without a path filter. `CRAFTMAX_JOBS_DISPOSABLE=yes bash scripts/check.sh
full` passed all 384 metrics in 160989ms against a fresh owned Paper fixture:
29/29 saved jobs, seven actual three-view stories and 68 explicit deferrals.
[Retained numeric evidence](../../evals/evidence/regression-gate-baseline.json)
and [runbook](../../evals/gate/README.md) separate current execution from retained
#231 baseline provenance. No live model or production/server authority.

`node --test evals/test/regression-gate.test.mjs`: 12/12 pass, including all384
single-metric drops, baseline/member tampering and actual baseline/95%-plain
category-mutant/restored CLI controls. The failure names
`instructions.plain.score`. The manifest probe runs the actual fast tier;
`OPTIMIZE.md` names `regression-gate` and the other required checks.

## Evidence & Outcome — pre-merge physical prevention

Repo Manager ruling39065 authorizes the scoped AGENTS.md exception. One fresh
owned Paper `regression-gate-physical` job runs all384 scores for non-prose/unknown
PR diffs; known prose gets explicit success, while the offline gate always runs.
The diff is NUL-delimited/no-renames; bad refs fail. Main protection was installed
and read back: strict=true, enforce_admins=true; required checks are both gates,
`demo`, `repopt-hygiene`, `villager-pack`, `require-job-timeouts`. The aggregate
also rejects physical failure/cancel/skip/missing results.

Negative control [draft PR254](https://github.com/softmax-universe/craftmax/pull/254),
exact `6690b15949afdef56538e6e1af7eb08316940aca`, changed one real server-view story
assertion to require a nonexistent owner. [Hosted demo47534277461](https://github.com/softmax-universe/craftmax/actions/runs/47534277461)
executed all384 scores: offline gate SUCCESS, physical gate FAILURE, demo FAILURE;
`stories.US-SRV-07.passed: score 0 regressed from base 1`, assertions3<4 and
stories.passed6<7. Canonical `wait_for_ci.py --run-id 47534277461 --head-sha
6690b15949afdef56538e6e1af7eb08316940aca --expect
47534277461:regression-gate-physical=failure --expect 47534277461:demo=failure
--expect 47534277461:regression-gate=success --once` returned0. PR was BLOCKED and
closed UNMERGED (mergeCommit=null). No scorer/baseline changes hid the failure.

Positive implementation head `2eab17676c0df85543a278b2b9dc1bd84d0806c4`:
- `CRAFTMAX_JOBS_DISPOSABLE=yes bash scripts/check.sh full`: PASS384,
  elapsed169130ms, base1845bcc, bootstrap=false, notRun=[], failures=[];
  jobs29/29, stories7passed/0failed/68explicit deferrals. Independent isolated
  cold review repeated full384 PASS in162442ms on fresh owned Paper.
- `node --test evals/test/physical-paths.test.mjs evals/test/regression-gate.test.mjs`:
  14/14pass, including all384 independent metric drops, docs/rename/bad-ref and
  actual aggregate success/failure/cancel/skip/empty-result controls.
- `npm --prefix driver test`:880pass; `npm --prefix evals test`:221pass,
  one explicit opt-in owner skip; `(cd adapter && ./gradlew --no-daemon test jar)`:
  BUILD SUCCESSFUL,454tests/0failure/error/skip.
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes`:
  PASS98. `../bin/actionlint -shellcheck= .github/workflows/demo.yml`: exit0.
- [Hosted positive demo47534272437](https://github.com/softmax-universe/craftmax/actions/runs/47534272437):
  SUCCESS, physical gate SUCCESS and demo SUCCESS; canonical exact-run waiter0.

Final PR head/CI and review evidence are in PR253's Test Plan. Deferred give#180
and manual/server stories remain non-passes. The proposed all-tests one-command
pipeline is not claimed by these score commands; separate required workflow
lanes retain schema/unit/conformance/fault/boundary checks. No live model.
