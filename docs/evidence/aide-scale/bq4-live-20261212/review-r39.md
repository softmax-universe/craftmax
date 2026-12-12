# BQ-4 engineering review (run39): calibration expectations and schema-retry protocol

Authorization: owner `Answer: review`. Scope is an engineering-only review. No live run, no inference, no spend, no edit to frozen scoring, calibration, prompts, rubric, panel or code. PR335 stays draft; nightly stays disabled. Everything below is a *proposal for a new cohort*, not applied.

Evidence read: run34/36/37 `calibration.json` and reports, `calibration.mjs:30-45`, `judge.mjs:52-62`, `judge-reply.mjs`, `judge-policy.mjs:30-39`, `scoring-policy.json:5`, `calibration/judge-manifest.json`, `calibration/generate-judge.mjs:23-31`, spec lines 145-163.

## Finding 1: the half-built recognition expectation is stricter than the spec and unstable

- The spec says incomplete or front-only models *may* be recognized, and must fail hard/completeness checks or visual cutoffs and lose the pairwise comparison to the matching positive. It does not require recognition.
- The manifest nevertheless freezes `recognition:true` for `judge-half-built`, and `calibration.mjs:36` requires **every** judge to match the label. The control therefore asserts a model behaviour that the spec makes optional.
- Observed GPT guesses for the same half-built cow scan, across three GPT identities:

| Run | GPT model | Guesses |
| --- | --- | --- |
| 34 | `gpt-6.1-sol` | cow, sheep, horse |
| 36 | `gpt-6.1-sol` | piano, table, bench |
| 37 | `gpt-6-astra` | piano, keyboard, table |

  Run36 vs run34 shows the same model flipping on a literally identical image digest, so the expectation is not a stable property of the panel. Sonnet: cow in run34 and run36; run37 ungraded.
- In every run where the half-built cow was graded, the properties the spec actually requires held: hard completion/structural failure (deterministic), failed visual cutoffs, and both-order pairwise losses to the reference cow. Recognition was the only mismatch.
- Not a defect: `front-only` cottage now passes under the run36 authorized contract (recognition true). Its guesses are stable (`house`, and cottage/cabin/hut from Sonnet).

Proposal A (new cohort v5, controls only): set `recognition:null` (unscored) for `judge-half-built`, matching the existing `reference-cozy` null convention, and keep hard, visual and both-order pairwise expectations. Keep `recognition:true` for front-only only if the owner wants the spec's "includes correct recognition of an incomplete model" example; it already passes and gives the required positive example, so one recognized-incomplete control satisfies the spec. This is an expectation change decided from observed outcomes, so it must be authorized as a new cohort and must not be reported as the same cohort passing.

## Finding 2: top-level `judgeDrift` is not computed over ungraded controls

In run37 GPT's half-built recognition mismatch is real, but the combined control is ungraded (Sonnet), so `graded&&...` at `calibration.mjs:43` leaves `judgeDrift:false`. Validity still comes out false via `ungraded`, so no wrong score is emitted, but the report can read as "no drift" while a schema-valid judge reply already contradicts a frozen expectation. Run37.md notes this. Proposal B: evaluate per-judge expectations on whichever judges graded, and report them separately from the `ungraded` coverage flag. Reporting-only; validity logic unchanged.

## Finding 3: Sonnet `invalid-reply` is undiagnosable and concentrated on cow-like inputs

- Sonnet exhausted its single schema retry in run34 (noise), run36 (reference-cow, top-only, plus a pairwise order), run37 (reference-cow, half-built cow). The reference-cow recognition has failed for Sonnet in both runs where Sonnet 5.x was on the panel. GPT has not had this failure.
- `askJudge` (`judge.mjs:52-62`) collapses every failure into `{valid:false}` and `judge-reply.mjs` deliberately never retains text. So the evidence cannot separate: (a) more than three guesses, or a guess over 128 chars, (b) JSON truncated at `max_tokens`, (c) prose/second JSON object defeating the greedy `/\{[\s\S]*\}/` match in `bindJudgeReply`, (d) extra/missing keys (`object()` requires exact keys), (e) empty or refusal text.
- The spec's one-retry-then-ungraded rule is correct and must stay: do not add retries or loosen validation to rescue Sonnet. That would be outcome-driven tuning.
- Proposal C (privacy-safe, no scoring effect): record a failure *class enum* per invalid attempt: `not-json`, `truncated` (provider stop reason), `wrong-keys`, `guess-count`, `guess-length`, `score-range`, `empty`. No model text, so the "never log malformed text" invariant holds. Add `stop_reason`/token counts, already in usage logs. After one capped diagnostic run that gives a cause, any transport fix (for example an explicit `max_tokens` or prefilled JSON turn for Anthropic) is a separately reviewed transport change.

## Recommendation and what is not authorized

1. Adopt Proposals A, B and C together as one new prospective cohort (v5): regenerate the manifest and digests offline, add boundary tests for both sides of the changed expectation, and pin that v3/v4 digests are unchanged.
2. Only then authorize **one** capped (default $15, subscription $0 incremental) live run on the same disjoint panel (`claude-sonnet-5` / `gpt-6-astra`, helper `gpt-6-luna`). It may still fail on Sonnet invalid replies; proposal C is what makes that actionable.
3. Until the owner decides: no cohort edit, no rerun, no merge, PR335 draft. Not done: the "real nightly completes calibration + full set" criterion remains unmet.
