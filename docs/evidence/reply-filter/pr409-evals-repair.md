# PR409 integration evidence repair

Source tree: custody-write-boundary at 2522f199 (no product edits during capture).
This repairs two evals-unit assertions; demo was its failing aggregate. No workflow,
scanner exclusion, grant policy or production admission was changed.

## Historical native transaction

`native-equipment-transaction-paper.json` was introduced at 18eb3b45. All 136
recorded source digests reproduce from that original Git tree. Later test-only
rarity/enchantment/name helpers changed NativeProbeSupport; the old capture cannot
prove that current source. The test now preserves the entire original capture,
checks every digest against 18eb3b45, and retains the partial-scope/negative
assertions. This is historical partial proof, not current native qualification.

## Fresh D1b executions

Retained the previous six rows unchanged as
`d1b-pr409-pre-requalification.jsonl`, independently verified against 486b6edf.
Current `d1b-product-stories.jsonl` contains six new real serial public CLI runs:

    node evals/stories/run.mjs --id ID --data-class CLASS

IDs OWN05/OWN07/OWN20, each minor/adult. All six exit 0, empty stderr and validated
story results. Each row binds the same complete 793-file source manifest; source
bytes were checked before and after every execution. OWN05 runs both required
and optional modes with injected 150ms RTT and retains measured throughput.

Fixture: pinned Paper 26.4 build53, built adapter, loopback disposable state;
CRAFTMAX_FILL_AREA=true and CRAFTMAX_CLAIM_RADIUS=32. The first attempt correctly
failed OWN05 because optional fill_area was disabled; all six attempted outputs
are retained in the worker workspace as d1b-pr409-failed-optional-disabled.jsonl,
not relabeled as successes. Corrected-fixture six-run capture succeeded.

Paper and owner bridge stopped. Independent connect checks return ECONNREFUSED
for all owned ports 39665/39666/39675/39680. These product regressions do not
exercise monitor production grants. Grants remain OFF; equipment/world denial
and original native acceptance blockers are unchanged.

Focused evidence tests pass (4 tests, 0 skips); fast regression gate passes.
Doctor passes 163 checks with its historical-source-freeze heuristic warning.
Exact-head CI and GitGuardian SUCCESS are still required; NEUTRAL/too-large and
SKIPPED Proof are not acceptance. No final whole-PR qualification is claimed.
