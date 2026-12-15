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

## Bounded prompt/input compatibility pass (run 12)

Source head: `7a1b17852b22678ed6c54391099cb7f81bcf2b06`.

- Inspected `judge.mjs:26-38`, `live-judge.mjs:13-25` and `pool-paper-host.mjs:15-18`. Recognition receives no target label; rubric receives the exact frozen rubric and owner request; no helper transcript, receipt or design is projected. The subscription wire had omitted the metered port's image labels and precise JSON-output instruction. It now uses those same labels/instruction, including explicit A/B labels for pairwise; the focused native-vendor/binding regression passes. This is input-context parity, not a relaxation of grading.
- Independent synthetic 256×256 red and blue PNGs reached both exact panel model IDs successfully (4/4 colour answers correct, subscription $0 incremental). `vision-route-r12.json` preserves these diagnostic responses/usage. This rules out universal image dropping, not a high-resolution image problem. A separate original 3072×1536 cow-sheet description by GPT reported faint linework and mostly empty background rather than the solid quadruped described by Claude; the issue is content/resolution-dependent, not proven to be a binding fault.
- `rubric.json:3-10` specifies only 1=poor to 5=excellent and dimension descriptions; it has no size-relative scoring anchors. Adding anchors or telling judges to award small minimal fixtures passing detail scores would change the frozen rubric interpretation based on observed failures. No such change was made. The manifest explicitly describes its provenance as authored scripted replies/offline controls, not live calibration evidence (`calibration/judge-manifest.json:3`).
- One exact-head live calibration completed: exit 3, valid false, judge drift true, hard drift false, ungraded true; 65 subscription calls, $0 incremental against $15, zero unknown-cost calls and ledger not stopped. `calibration-r12.json` retains safe control results, reasons and pairwise verdicts. All five positive controls missed frozen visual expectations; cow/cottage recognition also failed for Claude. The cow detail median was 1; Claude again identified a sheep/goat/pig and described absent cow-specific detail. GPT described multiple sheets as faint/blank and returned inconsistent recognition. One noise control was ungraded. No candidate run was admitted, no quality/Elo/baseline was produced.
- Required local checks on this source head: doctor 161 checks passed; evals 969 pass/2 skip/0 fail; villager 11 tests and 166/166 cases pass; ops 42 pass/4 skip/0 fail. Fresh checkout needed `npm ci` in connector, driver, evals and minds; initial missing-package failures were environmental and the final checks above used installed dependencies.

Required invariant: frozen expectations and no-score gate remain unchanged. Suggested mechanism: stop same-cohort retries; obtain an explicit ruling on a separately versioned, live-qualified fixture/rubric/panel cohort, or repair a demonstrated resolution-dependent vision-route fault without changing the frozen images. Neither transport text parity nor a colour diagnostic makes these fixed positives live-qualified.

## Bounded overall-verdict correction (run 23)

Code source: `05f25269` (calibration assertion correction; preserved prior worker local hash `0470537`); subsequent commits compact worker notes only. The approved v2 fixture cohort is retained; no fixture, rubric, cutoff, prompt or panel ID changed in this run.

- The recorded census timeout did not reproduce as an assertion failure: `node --test driver/test/send-site-census.test.mjs` passed 50/50.
- Fixed `calibration.mjs` to compare `rubricPass` with the conjunction of all visual cutoffs. A negative control must fail the overall visual verdict, not every independent dimension. New regression allows good materials on an otherwise failing negative and rejects negatives that pass every cutoff. Focused judge suite: 29/29 pass.
- One live qualification after this correction exited 3: `calibration-r23.json` records 11 controls, 9 graded, 2 ungraded; hard drift false, judge drift true, valid false. All five positive visual expectations still failed; closed-label positives also missed recognition. GPT guesses remained inconsistent (cow: ladder); this is not evidence that changing a label or lowering cutoffs is valid. Spend: 68 subscription calls, $0 incremental of $15, no unknown-cost calls. No candidate samples were admitted, and no quality, Elo or baseline was produced.
- Separate real Paper smoke exited normally but returned helper completion status `failed`, zero built cells, one receipt, one subscription call/$0. `smoke-r23.log` preserves this diagnostic; it is not live build acceptance.
- Local checks: doctor 161 pass; full evals 971 pass/2 skipped/0 fail; villager 11 tests and 166 cases pass; ops 42 pass/4 skipped. Adapter jar built successfully. Required hosted checks are not all green; hygiene exposed a worker-notes token overage, corrected by further compaction. Exact-final-head hosted acceptance and independent cold review remain outstanding.

Required invariant: invalid calibration continues to suppress all quality/promotion results. Do not repeat unchanged calibration. Remaining failures need a demonstrated vision-route or fixture-cohort correction, followed by full live acceptance; PR #335 stays draft.

## Required CI and vision diagnostic (run 24)

- Recovered run-23 edits and artifacts from the verified local WIP archive. The exact remote head `b45974bd` reproduced required CI failures: worker notes exceeded the 4000-token cap; driver census rejected the corrected `calibration.mjs` executable/call identities. This was an assertion failure, not a timeout. After reviewing the sole verdict-expression change, refreshed only that module's two census signatures. Classification remains fixture-only, 47 calls, no send sites, identical imports. Notes were compacted without raising the cap.
- Targeted judge+census tests passed 79/79; separate Node 24 census passed 50/50; doctor passed 161 checks. Villager tests passed 11/11 and 166/166 cases; ops passed 42 with 4 skipped. Full Node 24 evals passed: 971 tests, 2 skipped, zero failures (973 scheduled; 425.6 seconds).
- Four bounded subscription vision diagnostics used the exact same v2 cow image (and a diagnostic-only 1024x512 resampling) through the existing port. `vision-route-r24.json` records both exact panel IDs: Claude describes the black/white cow, pink muzzle and yellow horns at both sizes; GPT describes a blank/faint sheet at original size and an unrelated brown/tan structure at reduced size. No calibration input, rendering version, rubric, model ID, threshold or expected outcome was changed. This rejects downsampling as an evidenced repair; no unchanged full calibration retry was made. Spend: four calls, $0 incremental, no unknown-cost calls.
- Additional full driver run on Node 24: 1950 pass, 3 fail, 1 skipped. All three failures are child-reporter string assertions (`# tests N` versus Node24's `ℹ tests N`), not failed child cases. The two affected files pass together on the repository CI's Node22 (47 tests). These unrelated assertions were not weakened or edited. The repaired census passes under both Node versions.
- On pushed head `32e95885`, GitHub reports only two third-party checks and no Actions runs. Branch protection still requires regression-gate, regression-gate-physical, demo, repopt-hygiene, villager-pack and require-job-timeouts; effective branch rules API returned an empty list. Missing checks are not approval. PR remains draft; exact-head hosted acceptance remains outstanding.
- Pool model inventory returned HTTP 200 and advertises both exact panel IDs; the subscription route is viable and no paid-key/top-up request is justified. Independent `vision_analyze` again claimed no image attached for the existing PNG, and harness friction was recorded. That tool output is not quality evidence.

Required invariant: keep calibration fail-closed, PR #335 draft, and quality/Elo/baseline absent. The demonstrated panel-input incompatibility at `pool-paper-host.mjs:17-21` needs a route-level diagnosis outside this eval-owned slice; do not rewrite frozen controls or treat diagnostic-only reports as acceptance.

## Native-image route qualification (run 26)

See [run26.md](run26.md) and `calibration-r26.json`. The repaired native GPT
image path makes the cow control pass, but unchanged calibration still fails:
cottage/tree expose unmapped oak-log magenta rendering, exact recognition
expectations fail other controls, and four controls have unavailable Claude
pairwise replies. Full local acceptance checks pass; no candidate or quality
result was admitted. This is not a completed nightly run.

## Remaining work

BQ-2 calibration/model-port owners must investigate the fixed positive controls and live panel compatibility without tuning frozen expectations to this candidate. Any deliberate fixture/rubric/panel change must form a new version/cohort. Then rerun calibration and the full live set, publish its complete report, obtain exact-head independent cold review and required CI, and merge #335. No nightly schedule is installed by this evidence capture.
