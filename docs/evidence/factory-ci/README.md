# Factory companion CI acceleration

Required invariant: preserve every existing correctness command, pinned source
verification, PR-side native/Paper qualification, owned Paper cleanup and stable
`factory-companion` check. The six required contexts and native queue ruleset
29400987 are unchanged. No provider, secrets, runner size or destination changes.

Mechanism: one pinned build, exact-run artifact fan-out, cached Cargo dependency
work keyed by Rust version + locks + manifests + build.sh (contains source pin),
parallel offline/Flightdeck/native/Paper suites, and always-run strict summary.
Cached outputs are not qualification: every correctness command executes again.
The source artifact excludes upstream Git history and is bounded below 100 MiB.
Path selection uses only 3-dot merge-base diffs; unusable diffs run everything.

## Baseline

Raw jobs/step API projections: [baseline.json](baseline.json).

- Successful main push run49243871341 at58d139e3: wall895s, job890s,
  queue5s; build401s; Full Flightdeck138s.
- Successful PR run49239885936 at69731f09: wall905s; see raw projection
  for exact step/queue measurements.
- The earlier failed run49244040064/job151497342743 (518s, build365s,
  Flightdeck138s) is diagnostic only, not a successful full-workload baseline.
- Before this change, factory-companion.yml had no merge_group or schedule
  trigger, so no successful same-workflow queue/schedule baseline exists.

## Measured parallel run (cold cache)

[after-cold.json](after-cold.json) records all seven successful check jobs for
PR run49248879309 at d502bbc1. First selector start08:55:47Z to summary
completion09:07:54Z was727s, including inter-job scheduling (not initial queue).
Pinned build356s; Full Flightdeck126s; native335s, Flightdeck137s and Paper62s
ran in parallel after the375s build job. Every qualification command passed.
The successful serial PR baseline was905s including initial queue; exact
initial queue comparison remains pending REST quota recovery. Comparing only
first-job-start to completion against successful main's890s gives163s (18.3%)
less elapsed execution/scheduling; these are different heads/runs, not a
controlled cache-only speedup. No warm-cache gain is claimed.

Independent cold review found rename-out-of-scope selection could skip gates;
selector now uses `--no-renames` with PR/merge-group regression coverage.
Final exact-head CI and native queue/landing receipts remain pending.

## Executable checks

`npm --prefix evals ci --ignore-scripts --no-audit --no-fund`
`node --test scripts/test-factory-ci.mjs`

Negative cases include every failed/cancelled/skipped/missing required shard,
missing selection, failed selector, behind-main 3-dot selection and owned cleanup.
