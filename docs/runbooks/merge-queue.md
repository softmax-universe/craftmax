# GitHub Merge Queue for `main`

Why: several PRs touching hotspot paths (`examples/flightdeck/*`) race to
merge and each one invalidates the others' green checks. The queue serializes
landings and re-tests every entry on top of the queue base instead of forcing
manual rebases.

## Workflow readiness (this repo)

The workflows behind the five required sub-minute checks run on `merge_group`:

| Required check | Workflow |
| --- | --- |
| `regression-gate`, `demo` | `.github/workflows/demo.yml` |
| `repopt-hygiene` | `.github/workflows/repopt.yml` |
| `villager-pack` | `.github/workflows/villager.yml` |
| `require-job-timeouts` | org workflow, `softmax-universe/org-workflows` (already lists `merge_group`; its job is `if: pull_request`, so it reports skipped = passing on queue entries — it only inspects PR-changed workflow files) |

Heavy live-Paper/Fabric physical qualification (`regression-gate-physical`, `paper-smoke`, `fabric-26-4-smoke`, `story-shard`, `paper-conformance-shard`, etc.) runs post-merge in `.github/workflows/paper-soak.yml` on `push: [main]` and every 6 hours (`schedule`).

`github.event.pull_request` is unset on `merge_group`, so PR-only context is
replaced by the queue payload:

- base: `github.event.pull_request.base.sha || github.event.merge_group.base_sha`
- head/checkout: `github.event.pull_request.head.sha || github.event.merge_group.head_sha`
  (`head_sha` is the speculative merge commit of the queue entry on top of the
  queue base)
- The `changes` filter and `regression-gate-physical` scope selection still use
  the 3-dot `base...head` merge-base diff for `merge_group`; the `changes` job
  now fails closed (all suites run) if that diff cannot be computed.
- Push/schedule-only load steps stay skipped for `merge_group`, same as PRs.

`evals/test/regression-gate.test.mjs` ("required workflows run under
merge_group...") pins these properties.

## Enabling the queue (repo admin, one ruleset)

Merge queue is only available through repository rulesets, not classic branch
protection. Classic protection on `main` currently requires the six checks
(`strict=false`, `enforce_admins=true`); there are no repo rulesets.

1. Settings -> Rules -> Rulesets -> New ruleset -> New branch ruleset.
2. Name `main merge queue`; Enforcement `Active`; Target branches: Default branch.
3. Enable **Require status checks to pass** with the six checks above (they
   must match the job names exactly).
4. Enable **Require merge queue**: merge method `Squash` (matches
   `gh pr merge --squash`), build concurrency 1-3, "Only merge non-failing
   pull requests", status check timeout >= 20 min (physical gate runs ~10 min).
5. Save. Keep classic protection (`enforce_admins`) in place; rules layer and
   the stricter wins.

After the flip, land with `gh pr merge --squash --auto` (or the "Merge when
ready" button); GitHub adds the PR to the queue. Rollback: set the ruleset to
`Disabled`.
