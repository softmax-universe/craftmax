# BQ-4 run 31 bounded recovery

Required invariant: invalid calibration admits no candidate world or quality result. Frozen corpus v3, scoring policy v2, recognition synonyms, expectations and renderer are unchanged. PR #335 remains draft and nightly stays disabled.

Integrated main d27f9ac7 (including #349's actual D1b owner-teardown requalification). `node --test evals/test/d1b-product-evidence.test.mjs` now passes 43/43, zero skips. No hash-only refresh or relaxed evidence assertion was made here.

Live diagnostic: attempted only the previously ungraded noise, half-built and top-only controls through the unchanged pool-paper-host port and shared $15 ledger. A temporary script loaded the frozen manifest/scans, called judgeCase with the frozen panel/helper IDs and retained safe bound replies or transport-failure flags after each call. It did not invoke physical work, alter calibration, publish quality or combine prior replies into a passing run. Raw diagnostic is `control-diagnostic-r31.json`. The first Claude recognition request failed; the ledger latched stop after one admitted call (unknownCostCalls=1, spentUsd=0). All three controls remain ungraded. Subsequent local port calls were denied by the stopped ledger, not additional provider requests. Temporary script removed after diagnosis.

Authenticated pool discovery succeeded, but `/v1/models` listed no Claude models. A minimal non-image request to `claude-sonnet-5-5` returned HTTP 429, error code `pool_exhausted`: `All eligible accounts exhausted for model='claude-sonnet-5-5' (tried=[]): No eligible accounts available`. GPT subscription routes are still advertised. This is not evidence of a paid-key requirement; no paid top-up, credential forwarding or model substitution was requested. Harness friction recorded. Restoring a Sonnet subscription route is necessary to grade remaining controls.

The independent frozen-label mismatch from run29 remains: `calibration.mjs:36` correctly rejects front-only cottage GPT recognition `house` against prompt label `cottage` and synonym `small house`; that reply is schema-valid and should not be retried as malformed. No noun normalization, synonym addition, threshold adjustment or control weakening was done. Restoring the route alone does not make calibration valid. No unchanged full calibration retry was performed to seek a lucky passing result.

Verification on integrated source:

- `repopt doctor . --run-probes --quiz`: 161 checks pass (after installing declared dependencies; initial invocation failed the fast probe because dependencies were absent).
- `bash scripts/check.sh fast`: pass, 135 metrics.
- `npm --prefix evals test`: 999 tests, 997 pass, 0 fail, 2 skipped; exit 0, duration 418106 ms. Nightly and Paper runner tests are CPU-heavy but completed; no hang was claimed or gate weakened.
- `node --test evals/villager/*.test.mjs && node evals/villager/run.mjs && node --test ops/aide-scale/*.test.mjs`: combined exit 0. Ops: 46 tests, 42 pass, 4 conditional skips, 0 fail.

Main branch protection still requires regression-gate, regression-gate-physical, demo, repopt-hygiene, villager-pack and require-job-timeouts; repository ruleset list is empty. Local green checks are not exact-head CI or merge permission. Full nightly live acceptance remains unmet.

Suggested next mechanism: owning scope resolves unavailable Sonnet subscription routing and rules on the frozen front-only recognition mismatch without outcome-driven edits; requalify the entire frozen cohort before admitting candidates. Do not repeat provider calls while no eligible Sonnet route exists or claim these diagnostic controls as a valid calibration.
