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

After measurements and cold-review/landing receipts remain pending. No speedup
is claimed from the graph alone.

## Executable checks

`npm --prefix evals ci --ignore-scripts --no-audit --no-fund`
`node --test scripts/test-factory-ci.mjs`

Negative cases include every failed/cancelled/skipped/missing required shard,
missing selection, failed selector, behind-main 3-dot selection and owned cleanup.
