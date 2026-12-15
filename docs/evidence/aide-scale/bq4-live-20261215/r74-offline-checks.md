# Recovery-run offline checks (run 74)

Source logic is unchanged from PR head `40d771219737775842f24cfea73f233cb69b1759`; run 74 adds interruption documentation only. Locked Node dependencies were installed locally before checking. No live inference or calibration replay occurred.

- `CRAFTMAX_GATE_BASE=origin/main repopt doctor . --run-probes --quiz`: exit 0, 165 checks passed. Existing warnings: mutable-source hash freeze in nucr-lock and worker-notes preamble token budget.
- `node --test evals/build-quality/test/nightly.test.mjs evals/build-quality/test/calibration-cohort.test.mjs`: 14 passed, zero failed.
- `node --test evals/villager/*.test.mjs`: 11 passed, zero failed.
- `node evals/villager/run.mjs`: 166/166 scenarios passed.
- `node --test ops/aide-scale/*.test.mjs`: exit 0 but zero tests discovered. The current tracked tree has no matching ops/aide-scale test path; this is not subsystem coverage.
- `npm --prefix evals test`: exit 1, 1456 tests, 1398 passed, 56 failed, 2 skipped. Failures include unavailable historical Git objects/paths in source-pinned evidence tests and missing `javac` in Java moderation tests; the roleplay CLI test consequently had no JSON to parse. This checkout was cloned from the persistent rig, not a complete archive of every historical feature branch. These are observed failures, not waived acceptance. No historical evidence or tests were altered to conceal them.

Full acceptance remains unverified. The immediate live blocker is the owner-bounded invocation being interrupted before calibration finished (see r73-interruption.md), not a scored candidate regression. Do not merge PR #335 or mark BQ-4 complete on these offline results.
