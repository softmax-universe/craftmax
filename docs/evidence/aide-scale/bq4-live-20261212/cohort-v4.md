# BQ prospective cohort v4

Authorization: card t_51476c608ab84612 human answer `a` on 2026-12-12 approves option A: widen cottage synonyms, correct the rotated-top-only expectation, harden schema retry handling, freeze a new cohort, and perform one fresh capped live run. This is prospective only. Run34 and its invalid verdict remain unchanged.

Frozen inputs before new candidate observation:

- Prompt set 1.1.0: cottage accepts exactly `cottage`, `small house`, or `house` (trimmed/case-folded). No substring matching or new target vocabulary is exposed to judges.
- Scoring policy 3.0.0, rubric 1.0.0: all existing cutoffs, unanimity, panel medians, Elo parameters and regression threshold unchanged.
- Calibration corpus/manifest 4.0.0: rotated top-only cottage now expects failed target recognition, failed visual rubric, both-order loss to upright cottage, and the same deterministic hard failures. Half-built cow and front-only cottage still require successful recognition and failed completeness/visual quality. All scan/image bytes stay unchanged.
- Panel unchanged: pool Sonnet 5.5 / GPT 6.1 sol, disjoint helper GPT 6 luna. New prompt/policy/corpus hashes create a new cohort. No cross-cohort comparison or baseline reuse.
- Malformed model text returns through the askJudge schema boundary so it gets exactly one retry, rather than being mislabeled provider-unavailable. HTTP/timeout failures remain provider failures. Usage is settled before parsing; rejected text is never published. This does not coerce guesses or alter semantic verdicts.

Independent boundary tests in `test/cohort-v4.test.mjs` prove exact accepted/rejected cottage terms, top-only recognition drift in both directions, retained incomplete recognition, and malformed JSON retry exhaustion/recovery. Existing dimension, disagreement, hard-check, coverage and pairwise-order tests remain required.

Required invariant: one new live run under $15; do not iterate calibration until lucky or modify this frozen cohort after observing it. Invalid calibration remains diagnostic, admitting no candidate worlds. Scripted tapes are intentionally re-authored for the prospective contract; they are not live provider evidence.
