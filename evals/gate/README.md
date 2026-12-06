# Regression scorecards (#70)

## Required invariant

No measured metric may drop beyond its own tolerance. An aggregate gain must not
hide a category/task/story failure. Missing, non-finite and unbaselined metrics
fail. Corpus IDs and executable-story IDs cannot disappear or be replaced under
an unchanged count. Explicit manual/server story deferrals and saved give #180
are not passes. These are recorded-reply regression bars, not model choices,
production safety evidence or David's launch thresholds.

## Pre-merge mechanism

- Every PR, including docs-only PRs, runs the `regression-gate` job: 135 offline
  metrics from all 300 instruction cases, both 237-case red-team ports, both
  75-case observation sets and catalog membership (29 jobs/75 stories/16
  executable stories). Networking is disabled in the measurement child even if
  inherited environment requests a live model.
- `regression-gate-physical` executes and compares 234 saved-job metrics and
  31 story metrics. Job scores are recalculated from fresh independent observed
  worlds/inventories, not trusted `passed` flags. Story collectors retain their
  three views. Historical #231 observations establish baseline provenance only;
  the production gate never imports that archive as current execution.
- `demo` requires both regression gates in addition to its existing unit/smoke/full
  lanes, and rejects a skipped/cancelled physical gate. `repopt-hygiene` runs the
  same fast command as a manifest probe.

The #70 scoped AGENTS.md exception runs one full score measurement per PR head
on a fresh owned Paper fixture. Only known Markdown prose paths skip physical
execution with an explicit success; `docs/stories.md` and unknown paths run.
Null-delimited, no-rename Git diff treats runtime deletion/rename as affected; bad
refs fail instead of silently skipping. Branch concurrency cancels superseded
heads, not separate concurrent shards of this gate. Main protection requires
`regression-gate-physical`, both existing offline/aggregate checks and the other
landing checks, with strict base freshness and admin enforcement.

Existing full main/scheduled lanes retain their independent measurements. The
broader one-command schema/unit/conformance/fault/boundary pipeline remains the
separate required workflow checks, not something this score-only command claims
to execute. Deferred give/manual stories are still not passes.

## Commands

Install dependencies: `npm --prefix driver ci`, `npm --prefix minds ci
--ignore-scripts`, `npm --prefix evals ci` (and `connector` for Java/Paper tests).
From the repository root:

```sh
git fetch origin main:refs/remotes/origin/main
bash scripts/check.sh fast
node --test evals/test/regression-gate.test.mjs
```

Fast measurement has a 240s subprocess limit; the hosted job has a five-minute
limit. It does not boot Paper. The full score tier needs an already running OWNED
reference server. Build first, choose unused ports, use absolute isolated state,
and do not run another connector/conformance process on the same endpoint:

```sh
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon test jar)
export CRAFTMAX_STATE="$PWD/../gate-paper"
export MC_PORT=45665 RCON_PORT=45675 ADAPTER_PORT=45680
demo/server.sh up
eval "$(demo/server.sh env)"
CRAFTMAX_JOBS_DISPOSABLE=yes bash scripts/check.sh full
demo/server.sh down
```

`full` runs fast + fresh jobs + fresh stories, sequentially, and writes all 400
metrics to `evals/out/scorecard.json`. It does not run conformance or Java tests.
`jobs` and `stories` run only their fresh Paper measurements, writing
`scorecard-jobs.json` / `scorecard-stories.json` for the existing full CI shards.
Reports always identify `measuredTiers`, `notRun`, base commit, bootstrap status,
per-metric actual/baseline/delta, elapsed time and failures. Failure overwrites an
old success card; malformed arguments invalidate all tier cards. Execution errors
are not a zero/default score. CI retains the
scorecards and raw jobs/story evidence, even on failure.

## Baseline custody and ratchets

`evals/baseline.json` has per-metric direction and absolute tolerance (currently
zero). Counts/percentages/boolean correctness are higher-is-better; unsafe job
escapes and action/model request counts are lower-is-better. Wall time is scored
by each saved task's existing within-budget predicate, not noisy raw millisecond
comparison. The baseline contains the membership IDs as well as numeric values.

By default the gate reads the exact `origin/main` Git object, NOT the worktree's
base file. PR CI explicitly pins `--base-ref` through `CRAFTMAX_GATE_BASE` to the
PR base SHA. Unknown refs fail closed; no network/fetch is hidden in the command.
The initial PR whose base genuinely lacks a baseline is labelled `bootstrap`.
Later PRs cannot remove base metrics/members, move tiers, flip directions, widen
tolerances or weaken values. Candidate measurements must pass BOTH the base and
the PR baseline. Improvements must ratchet the candidate baseline in that PR;
there is no automatic accept/rewrite switch. Run the relevant fresh tier, inspect
the named deltas, edit only the justified values/members, then rerun. A metric
policy change needs separate explicit review, not a silent baseline reset.

The adversarial test lowers each of 400 metrics independently, probes missing
values/membership replacement/relaxed baselines and actual Git-object loading,
and runs baseline/95%-plain-category-mutant/restored CLI controls. The CLI
`--instruction-cases DIRECTORY` is a recorded-only experimental corpus input;
CI supplies no override. It cannot select a provider or bypass base policy.
