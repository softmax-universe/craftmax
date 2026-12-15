# BQ-4 run37: authorized replacement panel remains ungraded

David's `Answer: panel` was implemented prospectively and frozen/pushed at `a44081a05ba7e10fe3908207c637baa3897fd961` before inference. See [panel-r37.md](panel-r37.md). No scoring, scan, prompt, rubric, expectation, transport or retry changes were made. Historical run34/run36 are unchanged.

## Actual invocation

    CRAFTMAX_BQ_HOST_MODULE="$PWD/evals/build-quality/pool-paper-host.mjs" \
    CRAFTMAX_BQ_STATE="$PWD/.craftmax/bq37-state" \
    node evals/build-quality/nightly.mjs --cap-usd 15 \
      --run-id bq4-subscription-r37 \
      --out-dir docs/evidence/aide-scale/bq4-live-20261212/run37

Exactly one live invocation, exit3. Replacement panel `claude-sonnet-5` / `gpt-6-astra`, disjoint helper inventory `gpt-6-luna` (not called). Cohort `sha256:d8b7d6e42db400ca79ac7e7684ee47353f6d8e3bfb4693d8d9b0f71352f3cdaa`. Both replacement identities performed successful native-image inference through the subscription route. No metered inference or paid top-up was requested. Credential remained in process environment/HTTP headers, not argv/files/CI.

65 calls: 457607 prompt tokens, 25242 completion tokens, $0 incremental subscription USD, unknownCostCalls0, cap$15, stopped:false. The cap was not the failure.

## Frozen result

[HTML report](run37/report.html), [summary](run37/summary.json), [calibration](run37/calibration.json), [alert](run37/alert.json).

- Calibration `valid:false`, `ungraded:true`, `judgeDrift:false`, `hardDrift:false` as emitted by the runner. Nine of eleven controls fully satisfy their expected layers. All deterministic assertions match.
- Sonnet exhausts its one schema retry on reference-cow and half-built-cow recognition; both controls are ungraded. Invalid model text is not retained/published, so no exact malformed-payload diagnosis is asserted.
- GPT recognizes the reference cow. For the half-built cow, schema-valid GPT guesses are piano/keyboard/table, not cow, while its visual rubric/comparisons reject incompleteness. This conflicts with the control's frozen recognition expectation, but the combined control is ungraded because Sonnet is ungraded; the runner's top-level judgeDrift flag remains false. Do not reinterpret false drift as successful calibration.
- All other positive/negative controls meet their hard, recognition, visual and pairwise contracts. Both orders of every graded negative comparison prefer the matching positive.
- No candidate worlds start: all90 scheduled samples ungraded, coverage0, null quality/passRate/Elo, no baseline seeded, regression alert not-evaluated. A live-paper host provenance string is not physical candidate execution proof.

The full-nightly acceptance remains unmet. PR335 remains draft and nightly disabled. No unchanged retry, measurement redesign, threshold widening, inferred approval, or merge is authorized by this result. The one panel-option attempt is exhausted.

## Verification

- Before inference: targeted replacement-panel/cohort/native-image/schema tests6/6 pass. Old cohort hash remains pinned and unchanged.
- Adapter jar: BUILD SUCCESSFUL.
- `bash scripts/check.sh fast`: PASS135 metrics.
- `repopt doctor . --run-probes --quiz`: PASS161.
- Villager:11/11 tests;166/166 cases. Ops:42 pass/4 skip/0 fail.
- Initial concurrent villager/doctor ran before dependency installation finished: missing AJV and failed fast probe. Reruns after installation pass; no runtime changes.
- Full `npm --prefix evals test`:1006 pass/2 skip/0 fail (1008 tests,519457ms).
- Branch protection retains six required checks; effective rulesets list empty. Draft-head checks show GitGuardian pass and Proof skipped; this is not required exact-head CI approval. No merge claimed.
