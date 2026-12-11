# BQ-4 live attempt — 2026-12-11

Status: diagnostic only; acceptance NOT complete. PR #335 remains draft.

## Required invariant

Calibration must pass its frozen BQ-2 expectations before any candidate world is admitted. Invalid calibration must not yield a quality score, Elo, baseline, or promotion evidence. Do not change thresholds in response to these results.

## Actual execution

Source head: `5dfd2fd60a9a4f71aec53c16c85fc1549b432c40`.

Command (subscription credential already injected into the runner environment):

    CRAFTMAX_BQ_HOST_MODULE="$PWD/evals/build-quality/pool-paper-host.mjs" \
      node evals/build-quality/nightly.mjs --state-dir <private-state> \
      --out-dir evals/out/bq-live --run-id bq-live-20261211-r9 --cap-usd 15

Exit: 3. Panel: `claude-sonnet-5-5`, `gpt-6.1-sol`; helper: `gpt-6-luna`; no critic. This is a new cohort, not default-panel history. The subscription route completed 54 calls with $0 incremental usage against the $15 cap. No paid-provider keys were requested or sent to CI.

The attached summary preserves all 90 scheduled samples: 0 graded, 90 ungraded, coverage 0, quality/Elo null, no baseline seeded. Calibration: hard drift false, judge drift true, ungraded true. The attached HTML is a diagnostic report, not a completed nightly-quality report.

Examples from the frozen controls:

- `reference-cow`: Claude guessed sheep/lamb/goat and assigned detail 1/5; the expected recognition and rubric positive did not hold.
- `reference-cozy`: both judges returned valid rubric results but the median detail was 1.5 and appeal 2, below the frozen positive expectation.
- Multiple other controls were ungraded. The original artifact did not preserve recognition/rubric failure reasons; this PR now retains the safe enum reasons in future diagnostic reports without retaining provider error bodies.

## Verified local gates

- Reproduced the prior D1b command once: 23/23 pass, ~50 seconds. The previous 30-second tool timeout was not a failing assertion.
- `repopt doctor . --run-probes --quiz`: 161 checks passed.
- `npm --prefix evals test`: 967 pass, 2 skipped, zero failures.
- `node --test evals/villager/*.test.mjs`: 11 pass.
- `node evals/villager/run.mjs`: 166/166 cases passed.
- `node --test ops/aide-scale/*.test.mjs`: 42 pass, 4 skipped, zero failures.
- Required hosted checks on the source head passed, including physical regression and demo.

## Separate physical diagnostic

After building the adapter jar with the pinned JDK, `node evals/build-quality/live-smoke.mjs` started real Paper, claimed an owned plot, spawned Pip, received the real owner request and showed a preview. The adapter refused confirmation with `unsupported draft; preview remains viewable but cannot be confirmed`; the observation deadline then ended the diagnostic (exit 1). This proves neither completion nor quality. The fixture closed afterward. It is separate from the calibration-gated nightly run and must not be counted as a scheduled sample.

## Bounded transport investigation (run 11)

Source head: `36296c28e5e872e6cc368a2ad1ba82fa61c441e9`.
Frozen fixtures, rubric, prompt set, cutoffs and panel IDs were not changed.

- Added a focused subscription-port regression: reply binding is now attached by the transport, just as in the existing metered port, rather than relying on a model echo. Both vendor wire shapes are asserted; 1/1 passes.
- An OpenAI-only image-block hypothesis was tested and rejected. This pool accepts OpenAI chat envelopes but passes Anthropic content blocks through to the native API; `image_url` receives HTTP 400. Native Anthropic `image` blocks were restored before the recorded final calibration. No provider error body is retained in the artifact.
- The final calibration-only call used `calibrate()` with the provisioned live port and a shared $15 ledger. `calibration-r11.json` preserves its safe control verdicts and reasons. Exit 3: judge drift true, hard drift false, ungraded true. Nineteen calls, $0 incremental spend; one unknown-cost provider failure latched the ledger stopped. No candidate worlds were admitted, and no quality/Elo/baseline was generated.
- The valid `reference-cow` result had median proportions 2.5, detail 2, appeal 2.5; Claude guessed sheep/lamb/goat. Its scan contains only 52 white-wool and 8 brown-wool cells. Claude's description of a plain quadruped without patches or muzzle is consistent with that palette, not a swapped fixture or wrong image digest.
- The valid cottage and tree results also missed frozen positive expectations. Claude described the tree's simple trunk and two canopy tiers and scored detail 2. The cozy scan has 36 brown-wool cells only; Claude scored detail 2 for a plain chair without cushions/armrests. GPT's cozy call then failed, leaving that whole control ungraded.
- GPT recognition replies were inconsistent with Claude's visible descriptions (cow: sailboat; tree: table/desk/bench). This is a panel/vision-route compatibility concern, not evidence to replace recognition with the request label. Independent `vision_analyze` calls also returned “no image attached” for the existing PNGs; harness friction was filed. No score was inferred from those calls.
- `repopt doctor . --run-probes --quiz`: 161 checks passed after fetching `origin/main`. The first fresh-checkout eval run had 12 provenance failures due to missing historical Git objects; after fetching the exact recorded SHAs, all 24 affected provenance tests passed. The full rerun on the unchanged corrected source passed: 969 tests, 2 skipped, zero failures (`npm --prefix evals test`). Villager tests 11/11; villager run 166/166; ops 42 pass/4 skipped.

Required invariant: retain these frozen expectations and the no-score gate. A transport binding correction does not make the hand-authored positive scans pass the live panel. A new approved calibration fixture/panel cohort or a proven vision-route repair is still required before a full nightly run; do not repeatedly rerun the same invalid cohort or lower cutoffs.

## Remaining work

BQ-2 calibration/model-port owners must investigate the fixed positive controls and live panel compatibility without tuning frozen expectations to this candidate. Any deliberate fixture/rubric/panel change must form a new version/cohort. Then rerun calibration and the full live set, publish its complete report, obtain exact-head independent cold review and required CI, and merge #335. No nightly schedule is installed by this evidence capture.
