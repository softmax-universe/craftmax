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
| `require-job-timeouts` | Organization workflow in `softmax-universe/org-workflows` |

Keep optional checks off the queue. Harbor haul verification runs on affected PRs
and main pushes. Run `node --test evals/harbor/haul-filter/verify.test.mjs` locally.

Run extended unit and Paper/Fabric qualification [on demand](../../AGENTS.md#local-first-testing-and-core-ci).
A green queue entry establishes core coverage only.

`github.event.pull_request` is unset on `merge_group`, so PR-only context is
replaced by the queue payload:

- base: `github.event.pull_request.base.sha || github.event.merge_group.base_sha`
- head/checkout: `github.event.pull_request.head.sha || github.event.merge_group.head_sha`
  (`head_sha` is the speculative merge commit of the queue entry on top of the
  queue base)
- The `changes` job compares `base...head` for both smoke checks. Missing or incomplete
  comparisons run both checks. A failed selector blocks `demo`.

`evals/test/regression-gate.test.mjs` ("required workflows run under
merge_group...") pins these properties.

## Active queue

The repository's [main-merge-queue ruleset](https://github.com/softmax-universe/craftmax/rules/29400987)
enables the queue and controls the squash strategy. Classic branch protection
requires the five checks above. Check the live settings before diagnosing a blocked entry.

```sh
gh api repos/softmax-universe/craftmax/rules/branches/main
gh api repos/softmax-universe/craftmax/branches/main/protection/required_status_checks
```

Follow the [landing procedure](../../OPTIMIZE.md) after exact-head review and
authorization. Verify the merge group checks independently of the PR checks.
