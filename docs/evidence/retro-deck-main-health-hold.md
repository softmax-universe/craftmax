# Deck retro landing checkpoint

PR: https://github.com/softmax-universe/craftmax/pull/226

## Observed failure

On 2026-12-11, `repopt merge-guard . --pr 226 --json` rejected landing
head `b41ebb1a63aad7e570416d8604f6ce34060eac3b` against main
`a5f1c6f2725754cc81fe974ecc474b9a2fa254f8`:

- `allowed: false`, `main_state: pending`, `reason: main_health_merge_hold`.
- `provenance_pending_checks` and `historical_checks` were empty.
- Main's demo workflow run `48804645015` still had in-progress Paper
  conformance and kit qualification shards. This observation is an actual
  execution wait, not evidence of a missing producer attestation.
- `repopt pr-verdict . --pr 226 --json` returned `unknown`, with no listed new
  failures. Pending checks included `driver-unit`, `fabric-26-3-smoke`,
  `five-villager-wasm`, `paper-smoke`, and `regression-gate-physical`.
  Unknown is not a passing verdict or merge permission.

Branch protection required `regression-gate`, `regression-gate-physical`,
`demo`, `repopt-hygiene`, `villager-pack`, and `require-job-timeouts`;
the repository rulesets endpoint returned an empty list. Repository policy
in `OPTIMIZE.md` additionally requires affected fast checks and independent
cold review on the final head.

## Local verification

Node 24 targeted Deck UI and sidecar tests passed: 75 tests, zero failures,
zero skips. The initial attempt lacked connector dependencies; after installing
locked driver and connector dependencies, the same test command passed:

`node --test examples/aide-command-deck/test/ui.test.mjs examples/aide-command-deck/test/sidecar.test.mjs`

`repopt doctor . --run-probes --quiz` passed 160 checks but failed its
`regression_fast_tier` probe in this fresh checkout; that is not a full
hygiene pass. No independent final-head review is claimed by this checkpoint.

## Required invariant

Keep the PR unmerged until main health, exact-head required CI, affected
checks, and independent review satisfy repository policy. Do not relabel
this pending baseline as a feature regression or bypass the physical gate.

## Suggested mechanism

Park the owning card on a native GitHub run/check predicate rather than
repeatedly starting workers to poll the same gate. On wake, refresh main,
re-run the baseline-aware verdict and merge guard, and review the final
integrated head. A new failure needs its own concrete evidence; this
checkpoint does not assert that future checks will pass.
