# BQ-4 run40: option B, diagnostics only

Owner `Answer: b` selects the diagnostics-only alternative from review-r39. Implement proposals B and C; proposal A is not authorized. No live inference, candidate world or nightly run was performed. PR #335 stays draft; scheduled live execution stays disabled. This is not BQ-4 delivery or live acceptance.

## Changed

- Calibration reports `judgeExpectations` for each available schema-valid recognition and pairwise layer, including when a peer is ungraded. A known contradiction no longer disappears behind the combined control's ungraded status. `judgeDrift` may be true at the same time as `ungraded`.
- Per-judge visual comparisons are diagnostics only. The existing frozen full-panel median rubric verdict remains authoritative. `panelVisualOK` can expose a known full-panel visual contradiction even if a later pairwise call fails. No single-judge rubric veto was added.
- Each invalid schema attempt records a safe failure-class enum: empty, not-json, wrong-keys, binding, guess-count, guess-length, score-range, reason, winner, truncated, or schema fallback. Truncated is used only when provider metadata declares an output limit. It is not inferred from malformed prose.
- Private WeakMap transport metadata leaves valid public port replies and strict schemas unchanged. No malformed text, arbitrary provider stop reason or exception body is retained. Valid replies remain graded regardless of stop metadata. Per-call usage accounting and the single retry are unchanged.
- Nightly calibration JSON and candidate summary rows publish the failure enums. Historical run34/run36/run37 files are not rewritten, and their lost malformed replies cannot be reconstructed from these diagnostics.

## Required invariant

Frozen prompts, rubric, scoring policy, panel IDs, calibration scans/expectations, one schema retry and pass/fail cutoffs are unchanged. Ungraded controls still invalidate calibration and admit no candidate activity. Diagnostics must not silently introduce per-judge rubric gates or turn missing data into pass.

Suggested verification: recorded-port fault tests exercise mixed graded/ungraded controls, panel-median disagreement, unavailable layers, strict schema rejection, truncation through mocked native vendor transports, exact two-attempt metering, no malformed-text retention, and publishing with zero physical calls.

## Offline verification

- Focused existing + new tests: 50/50 passed. Final diagnostics-only tests (including the added mocked native transport truncation/accounting test and defensive class fallback): 13/13 passed.
- `repopt doctor . --run-probes --quiz`: 161 checks passed.
- Villager tests: 11/11; villager run: 166/166.
- Ops: 42 passed / 4 skipped / 0 failed after `npm --prefix driver ci`. Initial ops invocation failed because the fresh clone lacked driver dependencies; this was an installation issue, not a source change.
- Run41 full eval suite on authorized code head `92cc4f001469684030c2b30cc5e2cf0db0bcae5a`: 1021 tests, 1019 passed, 2 skipped, 0 failed (421348 ms). Fresh clone dependencies were installed for evals, minds, driver and connector before acceptance.
- Run41 independently repeated diagnostics 13/13, doctor 161 checks, villager tests 11/11, villager run 166/166, and ops 42 passed / 4 skipped / 0 failed. Frozen-file diff below remains empty.
- A local-only main integration probe was discarded, not pushed: it introduced a D1b exact-source evidence mismatch at `evals/test/d1b-product-evidence.test.mjs:147` for `adapter/.../paper/HelperBodies.java`. No evidence hashes were refreshed. Main integration is not part of the authorized diagnostics deliverable; PR #335 remains draft and conflicting. Do not treat the authorized-head passing tests as main-integrated or live acceptance.
- `git diff --exit-code f3e53984 -- evals/build-quality/prompts.json evals/build-quality/scoring-policy.json evals/build-quality/rubric.json evals/build-quality/calibration/ docs/evidence/aide-scale/bq4-live-20261212/run37/`: no changes.

## Remaining boundary

The last real run remains run37: invalid calibration, 90/90 samples ungraded, no quality, baseline or Elo. Option B authorizes no new live run and no prospective calibration expectation change. These diagnostics cannot satisfy the real-nightly acceptance criterion. Any further such change needs a distinct owner decision; do not rerun until lucky, merge the draft or declare BQ-4 done.
