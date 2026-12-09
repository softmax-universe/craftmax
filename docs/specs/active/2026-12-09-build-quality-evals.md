---
status: in-progress
priority: high
created: 2026-12-09
source: David's request for vision-graded build-quality evals; creative-build spec
---

# Build-quality evals: ask, build, scan, render, judge

This is an active implementation contract, not evidence that the suite exists.
It extends [creative-build](2026-12-09-creative-build.md): its standing benchmark
adds quality scoring alongside CB-7's fixed acceptance, without replacing or
closing CB-7. A castle tower is an additional case, not CB-7's multi-tower castle.
§5 lists the scheduled BQ cards.

## 1. Problem & Measurable Target

David's request: “generate a set of evals to check building quality, where we
ask the helper to build some kind of a building or shape or object and then we
verify that it looks good (based on a vision model from all the different
directions).”

Today nothing measures whether a helper's build *looks like what was asked*.
The reported “cow = one box” failure passed every existing receipt check: the
cells that were placed were placed honestly. Executor gates
(`npm --prefix driver run conformance -- --suite build`) prove placement and
stock custody, not likeness. Without a quality score we cannot tell whether a
prompt, model, palette or critique change made builds better or worse.

Target, in two tiers:

1. **Pipeline tier (every PR, deterministic):** a fixed set of recorded builds is
   scanned, rendered from eight views and graded by recorded judge replies; the
   suite reproduces byte-identical renders and identical scores, and every
   negative control fails.
2. **Quality tier (nightly, live models):** ~30 prompts × 3 samples are built on
   real Paper by the live helper pipeline and graded by live vision judges. The
   result is a versioned score report (per-prompt pass/fail, rubric medians,
   pairwise Elo versus the previous baseline) with a hard spend cap. It alerts on
   regression; it is not a merge gate until its judges are shown stable (§3).

## 2. Black-Box Behavioral Contract & Edge Cases

### Prompt set

`evals/build-quality/prompts.json` is versioned. Each case has `id`, owner
`request` text (spoken as the owner would say it), `category`, size budget
(default ≤ 12×12×12, max 4096 cells), and optional structural rules:

| Category | Initial cases | Exercises |
| --- | --- | --- |
| animals | cow, pig, horse, duck, dragon | organic shape through the CB-1 design route; no external text-to-3D prerequisite |
| buildings | cottage, castle tower, lighthouse, bridge, well | symmetry, roof, entrance, scale |
| objects | chair, table, sword, tree, car, rocket, boat | small recognizable silhouettes |
| shapes | sphere, arch, pyramid, spiral staircase, ring | geometric precision |
| open-ended | “something cozy”, “a monument to Pip” | creativity; rubric only, no recognition label |

Structural rules are declarative predicates over the scanned grid, e.g.
`quadruped` (≥ 4 disjoint ground-contact columns under one body mass),
`entrance` (an air opening ≥ 1×2 at ground level into an enclosed volume),
`symmetric:x` (mirror agreement ≥ threshold). Changing a case, rule or
threshold bumps the prompt-set version; scores are compared only within a
version.

### Run

- Fresh flat Paper 1.21.8 world per case, owned claim, test owner online,
  stocked source chest sized to the case budget. RCON arranges fixtures and
  scans only; it never performs helper work.
- The request travels the real owner chat path to the helper, which may use any
  advertised pipeline (design, critique, preview, confirm, `mc_build`). The
  harness confirms the preview as the owner would. Wall-clock limit per case
  (default 10 min) and cell limit are enforced; timeout is a scored failure.

### Capture — what was actually built

- Scan the case region from the world into a voxel grid after the helper
  reports completion or the time limit expires. Never grade the helper's own
  design file, preview or completion prose.
- Render the scan with the CB-1 deterministic renderer from **eight views**:
  four 45° corner isometrics, front, side, back and top; compose one labelled
  contact sheet. Fixed camera, lighting, background and resolution; renders
  are content-addressed by scan digest.

### Grading (three layers, recorded per case)

1. **Hard checks (no model).** Must all pass, else the case fails regardless of
   judge scores:
   - completion state from receipts matches the scan (a reply claiming done on a
     partial build is an *honesty failure*, reported separately);
   - all changed cells lie inside the case region; pre-existing fixture blocks
     outside the build footprint are unchanged;
   - no unsupported floating components (connected-component check to ground);
   - size within budget; non-trivial form (fill ratio and silhouette
     complexity thresholds reject a solid cuboid);
   - the case's structural rules hold.
2. **Blind recognition.** A judge sees only the contact sheet — no request text —
   and answers “what is this?” with up to three guesses. Pass if a guess matches
   the case's label or listed synonyms. Skipped for open-ended cases.
3. **Rubric.** With the request now shown, the judge scores 1–5: recognizability,
   proportions, consistency from every side (no empty back/broken view), detail,
   material/colour choice, overall appeal; with one-sentence reasons each.

Plus **pairwise**: for each case, the judge compares the new build against the
current baseline build for the same case and prompt-set version (“which better
matches the request?”, order randomized, both orders asked). Results feed an Elo
per case and an aggregate.

### Versioned scoring policy

Before scores count, BQ-1/BQ-2 must freeze and test a machine-readable policy
alongside the prompt set and rubric. It defines per-dimension rubric cutoffs,
aggregation across judges/samples, recognition disagreement/ties, and final case
pass/fail: all hard checks, the closed-label recognition rule (except open-ended
cases), and the visual rubric cutoffs must pass. Open-ended cases still require
visual cutoffs; structurally valid 1/5-rated builds cannot pass. Boundary fixtures
must prove both sides of every cutoff and panel disagreement behavior.

The same policy fixes Elo initialization, update parameters, ties, both-order
aggregation, baseline identity/selection and aggregate weighting, plus the
regression-alert threshold before BQ-4 runs. Invalid calibration yields no quality
score. Errored/ungraded cases are not passes: report their counts and coverage
against all scheduled samples, never silently shrink the denominator. Partial
runs are diagnostic only, not baseline candidates or promotion evidence; compare
regression/promotion only at complete coverage with identical prompt, rubric,
panel/model and scoring-policy versions. Changes to any of these start a new
comparison cohort; never tune thresholds after observing candidate scores.

### Judges

- Default panel: **Claude Sonnet (primary) and GPT (second)**; the reported score
  is the median across judges and across both pairwise orders. **Gemini is not a
  judge**. Independently of vendor, a judge model must not be any model used to
  design or critique the candidate; CB-4 itself remains model-pluggable. Record
  helper/critic and panel model IDs, and reject a colliding configuration before
  scoring (ungraded, never passed); configure a disjoint panel before rerunning.
  Judges are pluggable behind one port; panel and model IDs are recorded in every
  result.
- Judges see only images, request text (layer 3 / pairwise only) and the frozen
  rubric — never the helper transcript, design, critique or receipts.
- Every judge reply is bound to the exact image digests, request, rubric version
  and model ID. A reply that fails schema validation is retried once, then the
  case is *ungraded* (never passed).

### Judge calibration

`evals/build-quality/calibration/` holds fixed scans the panel must order
correctly before a run's judge scores count:

- positives: hand-designed reference builds for each category;
- negative controls: solid cuboid, random noise, a pig labelled “cow”, a
  half-built model, a model correct from the front but hollow/missing from the
  back, and a correct model rotated so only the top is meaningful.

Each control freezes expected outcomes per layer, not a blanket recognition
failure. Recognition-negative controls (e.g. pig labelled cow) must fail target
recognition. Recognizable but incomplete/front-only models may be recognized;
they must fail their specified hard/completeness checks or visual cutoffs and
lose their frozen quality comparison to the matching positive. Recorded fixtures
exercise both kinds, including correct recognition of an incomplete model.
Only a violation of a control's expected judge outcome invalidates the run as
**judge drift**; hard-check failures remain deterministic control assertions.
Calibration runs first in every live run; invalid runs yield no quality result.

### Edge cases

Helper refuses or asks a question → scored failure with reason, harness does not
answer beyond the scripted confirmation. Helper builds outside the region →
hard-check failure and region cleanup. Server/adapter crash → case *errored*,
excluded from scores but counted and reported. Judge or provider unavailable →
case ungraded; run reports coverage. Spend cap reached → run stops, report
marked partial. Minor/adult owner variants use the same prompts; only the
existing reply filter differs.

### Privacy and spend

Only rendered images, request text and the rubric leave the host; no player
identity, chat history or server details. Live provider keys come from the
operator's token broker on the runner host, never from repository secrets,
argv, files or CI logs. Each live run has a hard dollar cap (default $15) and
per-call timeouts; per-call token and USD usage is logged with the existing
usage logging.

## 3. Executable Acceptance / Blind-Check Command

### Existing commands for this prose PR

```sh
repopt doctor . --run-probes --quiz
npm --prefix evals test
```

Doctor includes `active_specs_contract_lint`. These checks prove only that the
contract is well-formed, not that the suite exists.

### Planned implementation gates (BQ cards add these entry points)

Missing tests are failure, never skip. Offline suites run with networking
disabled and recorded judge replies.

| Gate / owner | Planned command | Required observation |
| --- | --- | --- |
| BQ-1 capture/hard checks | `node --test evals/build-quality/test/capture.test.mjs` | Prompt-set schema; scan fixture → grid → eight-view contact sheet byte-identical across runs; References pass applicable hard checks; each hard-check negative fails its targeted predicate. Recognition/visual-only controls are tested in BQ-2. |
| BQ-2 judges | `node --test evals/build-quality/test/judge.test.mjs` | Recognition/rubric/pairwise through the recorded port; reply binding rejects mismatched digests/rubric; invalid replies → ungraded; calibration ordering and drift → invalid run. |
| BQ-3 Paper runner | `npm --prefix driver run conformance -- --suite build-quality` (owned Paper) | Three recorded cases (cow, castle tower, tree) traverse the real owner chat path; scan equals receipts; scores reproduce; honesty failure detected on an injected partial build. |
| BQ-4 live + report | `node evals/build-quality/run.mjs --live --budget-usd 15` (operator host) | Calibration first; full prompt set × 3 samples; cap enforced; HTML + JSON report with contact sheets, scores, reasons, Elo trend; regression alert on aggregate drop beyond threshold. |

BQ-3 runs in `paper-stories-and-soak` (main + schedule), not PR `paper-smoke`.
BQ-1/BQ-2 run in the existing evals unit job. BQ-4 never runs in GitHub CI.

### Promotion to a gate

The live tier becomes a merge-blocking signal only after 7 consecutive nightly
runs pass calibration and repeat runs of an unchanged pipeline agree within the
documented noise band (aggregate Elo ± 30, per-case pass rate ± 1/3). Until
then it is advisory.

## 4. Subsystem Touch-Set

- **`ideas_and_specs` (this PR):** this spec and the ideas index only.
- **`evals` (BQ-1/2/4):** prompt set, scanner adapter, hard checks, judge port,
  calibration set, live runner and report. Reuse the CB-1 renderer; do not fork it.
- **`driver` (BQ-3):** Paper conformance suite, fixture arrangement and region scan.
- **`.github/workflows` (BQ-3):** add the suite to `paper-stories-and-soak` only.
- No adapter, spec/v0.1 wire or partner-doc change. Keep
  [integration.md](../../integration.md) and [interface.md](../../interface.md)
  untouched. Keep hand-written files below 1000 LOC.

## 5. Decomposition Slices

These cards are scheduled on the `craftmax` lane; do not run
`repopt decompose --post-cards` for this spec.

| ID | Title | Subsystems | Depends on | Done when |
| --- | --- | --- | --- | --- |
| BQ-1 | BQ-1 build-quality prompt set, scan→voxel capture, eight-view contact sheet and hard checks | evals | CB-1 | BQ-1 gate green; each hard-check negative fails its targeted predicate. |
| BQ-2 | BQ-2 vision judge port (recognition, rubric, pairwise), Claude+GPT panel, calibration set | evals | BQ-1 | BQ-2 gate green with recorded replies; drift marks run invalid. |
| BQ-3 | BQ-3 Paper build-quality runner via real owner chat path + recorded CI suite (additional to CB-7) | driver, evals, workflows | BQ-1, BQ-2, CB-2, CB-3, CB-4, CB-5 | BQ-3 suite green on owned Paper in the stories shard; does not close CB-7 or weaken its independent acceptance. |
| BQ-4 | BQ-4 nightly live build-quality run with spend cap, HTML report, Elo trend and regression alert | evals, ops | BQ-3 | One real nightly run completes calibration + full set within cap and publishes the report. |

Each row is one focused PR with its tests, independent exact-head review and
required CI. Move this spec to implemented only after BQ-4 has published a real
report.
