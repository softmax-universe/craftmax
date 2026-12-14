# BQ-4 prospective cohort v5: run58

## Scope and immutable input

Owner authorization: card human answer `authorize_contract_change`, followed by the override to apply the authorized measurement-contract change and finish. Cohort v5 was frozen and pushed at `66fa3db09716c561c35a1aeea8c2e96af60b8891` before this invocation; see ../bq4-live-20261212/cohort-v5.md. Historical runs remain unchanged. Exactly one live nightly invocation was made in this worker run.

    CRAFTMAX_BQ_HOST_MODULE="$PWD/evals/build-quality/pool-paper-host.mjs" \
    CRAFTMAX_BQ_STATE="$PWD/.craftmax/bq58-state" \
    node evals/build-quality/nightly.mjs --cap-usd 15 \
      --run-id bq4-subscription-r58 \
      --out-dir docs/evidence/aide-scale/bq4-live-20261214/run58

Panel: claude-sonnet-5 / gpt-6-astra. Disjoint helper inventory: gpt-6-luna (not called). Subscription credential remained in process environment/headers. No metered alternative, paid top-up, frozen-policy adjustment or subsequent live retry was attempted.

## Real result

Exit 3, diagnostic. Calibration valid:false, ungraded:true, judgeDrift:false, hardDrift:false. Eight of eleven controls fully graded and satisfied all frozen expectations. Every deterministic hard assertion matched.

Sonnet recognition for reference-cow, reference-tree and judge-half-built exhausted the single permitted schema retry: both attempts on each control classified `wrong-keys`. The strict reply validator requires exactly binding+guesses; arbitrary extra/missing keys are not repaired or accepted. The safe diagnostics do not retain the invalid payload, so its actual key names and root cause are unknown. No claim of a transport defect, truncation or recognition disagreement is supported by these observations.

GPT recognized the cow and tree and passed their visual cutoffs. GPT's half-built guesses were piano/table/bench; v5 correctly leaves that control's recognition unscored. GPT rejected its visual quality and preferred the matching positive in both pairwise orders. Thus the prior half-built recognition expectation conflict is no longer the scored contradiction, but valid calibration still fails on Sonnet schema conformance.

All 90 scheduled candidate samples are ungraded, coverage 0, quality/passRate/Elo null. No candidate Paper worlds started, no baseline seeded and no regression comparison evaluated. A completed diagnostic invocation is not the required complete nightly build-quality run.

65 actual calls: 457246 prompt tokens, 22629 completion tokens, $0 incremental subscription USD, unknownCostCalls 0. The $15 ledger did not stop admission. Unknown reasoning-token counts on some responses do not imply known zero reasoning usage. No player identities, chat transcripts, server details or malformed replies are published.

Published repository artifacts: run58/report.html, run58/summary.json, run58/calibration.json and run58/alert.json.

## Verification and remaining gates

- Adapter jar: BUILD SUCCESSFUL (8 actionable tasks).
- Targeted cohort/judge/calibration/diagnostics: 47/47 pass.
- Villager tests: 11/11; evaluator: 166/166.
- Ops aide-scale: 42 pass, 4 skip, 0 fail.
- Doctor: FAIL, 160 checks pass, regression_fast_tier fails. One direct reproduction of `bash scripts/check.sh fast` rejects seven newer-main catalog members missing from this stale branch (US-GOL-01/02 and US-MIN-01..05), catalog executable count 30 versus base 37. No baseline was weakened or regenerated. Fetched main is d405e1cc, 274 commits ahead of this branch. Integration must preserve those newer stories.
- Initial full evals: 1018 pass, 1 fail, 2 skip (1021 total). The sole failure was panel-r37.test.mjs pinning the old panel's v4 corpus identity while evaluating it against v5. Updated the test to require v5 and assert both inequality with the historical v4 digest and equality with the observed v5 digest. This changes only a stale test assertion, not live scoring, corpus, payload validation or historical evidence. Targeted panel test passes. Final `npm --prefix evals test`: 1019 pass, 0 fail, 2 skip (1021 total), 495644ms.

PR #335 remains draft. Six required branch checks remain required; the effective main ruleset now additionally requires the merge queue. Current head has GitGuardian success and Proof skipped, not the required six checks. No merge, nightly enablement, full live acceptance, baseline, Elo trend or regression qualification is claimed.
