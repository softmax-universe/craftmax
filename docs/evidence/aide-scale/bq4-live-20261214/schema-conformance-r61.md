# BQ-4 run61: bounded schema-conformance fix for Sonnet `wrong-keys`

Trigger: run58 recorded Sonnet recognition `wrong-keys` on both attempts for reference-cow, reference-tree and judge-half-built (coverage 0/90, diagnostic only).

## Finding (bounded probes, no nightly, no candidate worlds)

Direct pool calls (claude-sonnet-5, reference-cow contact sheet, recognition layer, same request builder and prompt) were classified by top-level reply keys:

- Old trailing instruction ("matching \"output\""), 8 calls: 3 returned the instruction wrapper `{instruction, output}`, 1 omitted `binding`, 4 were `{binding, guesses}`.
- Same with `response_format: json_object`, 8 calls: 3 `{instruction, output}`, 2 `{guesses}`, 3 `{binding, guesses}`. `response_format` does not fix it; the pool does not honor `json_schema`.
- New trailing instruction (top-level keys are the keys inside "output"; do not repeat "instruction" or wrap in "output"), 12 calls with and 12 without json_object: 24/24 `{binding, guesses}`, except 1 `{guesses}` (the transport already injects `binding` via bindJudgeReply, so that shape is accepted).

Root cause: the prompt's "matching output" wording let Sonnet echo the whole prompt object (`instruction`+`output`), which the strict validator rightly rejects. Prompt-wording incompatibility, not a validator, binding or policy defect.

## Change

Only the trailing transport sentence in `pool-paper-host.mjs` and `live-judge.mjs` is clarified. Frozen prompts payload (`request.prompt`, binding, rubric, scoring policy, panel IDs, calibration corpus and expectations, cutoffs), strict `validateReply`, single schema retry and failure-class diagnostics are unchanged. The sentence is outside the binding digest. `test/pool-host.test.mjs` updated to pin the new sentence.

## Verification

`node --test evals/build-quality/test/*.test.mjs evals/build-quality/*.test.mjs`: 161 tests, 158 pass, 0 fail, 3 skip.

## Not claimed

No new live nightly was run; this is not acceptance. A fresh complete nightly (calibration + 90 samples) still requires an owner-authorized invocation, and the branch still needs integration with newer main (doctor regression_fast_tier catalog 30 vs 37) before landing.
