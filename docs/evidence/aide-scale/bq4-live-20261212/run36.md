# BQ-4 run36: authorized prospective cohort, calibration still invalid

Human option A (`Answer: a`, card t_51476c608ab84612) was applied prospectively, frozen and pushed as source commit `29ca41646e061929572762143ebbe01223ff3c38` before live inference. See [cohort-v4.md](cohort-v4.md). Run34 is unchanged. No second live attempt or post-observation policy/panel/threshold edit was made.

## Actual run

    CRAFTMAX_BQ_HOST_MODULE="$PWD/evals/build-quality/pool-paper-host.mjs" \
    CRAFTMAX_BQ_STATE="$PWD/.craftmax/bq36-state" \
    node evals/build-quality/nightly.mjs --cap-usd 15 \
      --run-id bq4-subscription-r36 \
      --out-dir docs/evidence/aide-scale/bq4-live-20261212/run36

This used the injected subscription pool credential only in process environment/HTTP headers, never files, argv or CI. Panel remains `claude-sonnet-5-5`, `gpt-6.1-sol`; helper inventory `gpt-6-luna` (not called). Cohort `sha256:20536e82deb9eb54355af8cb1da869d80762580be5829443edb298e974f65a9d`.

The single fresh run exited 3 after all eleven controls. 66 judge calls logged usage: 471364 prompt tokens, 31096 completion tokens, $0 incremental subscription USD, no unknown-cost calls, $15 cap, not spend-stopped. Successful inference is established; this is not an authentication/balance blocker.

Published actual outputs: [HTML](run36/report.html), [summary](run36/summary.json), [calibration](run36/calibration.json), [alert](run36/alert.json). These are diagnostics, not quality acceptance.

## Frozen outcome

- `valid:false`, `judgeDrift:true`, `hardDrift:false`, `ungraded:true`.
- Reference cow: Sonnet recognition invalid-reply after the one permitted retry; GPT recognizes cow and gives positive rubric scores.
- Negative cuboid: Sonnet's first pairwise order invalid-reply after retry. The reverse order and both GPT orders prefer the reference cow.
- Half-built cow: schema-valid GPT guesses piano/table/bench, not cow. Sonnet includes cow. The frozen control requires recognition by each judge, so this is semantic judge drift despite correct failed visual/hard checks and both-order losses. No synonym or expected outcome was revised.
- Top-only rotated cottage: Sonnet recognition invalid-reply after retry; GPT fails recognition as newly required and loses both orders with a failed visual rubric.
- Reference cottage and front-only cottage now satisfy their authorized recognition contracts. Seven controls are fully graded and meet all expected layers. Every deterministic control assertion matches.
- Invalid schema text is not published, so no exact malformed payload diagnosis is asserted. Usage counts include malformed attempts. The transport/schema retry repair does not guarantee model compliance.

All 90 scheduled candidates remain ungraded, coverage 0, null quality/pass rate/Elo, no baseline, no worlds. Alert is not-evaluated. The full-nightly acceptance criterion is still unmet; PR335 remains draft and nightly disabled. Do not rerun unchanged calibration until lucky or modify this frozen cohort based on these observations. Another prospective measurement/panel change requires a new explicit owner decision.

## Verification

- New prospective boundary suite: 7/7 pass; combined judge/cohort/pool suite: 33/33 pass. These authored tapes are offline contract evidence only.
- Adapter jar built successfully with repository Java21 launcher.
- `repopt doctor . --run-probes --quiz`: PASS161.
- Villager tests 11/11 and runner166/166. Ops42 pass/4 skip/0 fail.
- First full eval: 991 pass/14 fail/2 skip. Two failures were stale tests asserting old cottage nonmatch behavior; updated their expected results to the already-authorized frozen contract, without changing runtime/policy after inference. Twelve failures were absent historical Git objects; fetched the eleven exact named commits (one used by two tests), without changing archived evidence.
- Final full `npm --prefix evals test`: 1005 pass, 2 skip, 0 fail (1007 tests, 577357ms). Separate updated recognition contract 2/2 pass. Doctor after final note compaction: PASS161; two intermediate doctor invocations correctly rejected an over-budget worker note (4071, then4012 tokens), compacted below4000 rather than raising the budget. `git diff --check` passes. No hosted exact-head approval, merge or completed live nightly is claimed.
