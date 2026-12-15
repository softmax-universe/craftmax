# Replacement-run offline checks

Checked PR source `97186ec72b84e24871fad10043d518fc6f0b5e6e` (launch evidence only beyond source `12f63007`). Installed locked Node dependencies and checksum-pinned Java 25 JDK; PATH includes its javac. This checkout has full Git history, including the historical source objects missing in run 74. No evidence fixture or scoring assertion was altered to make tests pass.

- `npm --prefix evals test`: exit 0, 1456 tests, 1454 passed, 0 failed, 2 skipped, duration 563884 ms.
- `node --test evals/build-quality/test/nightly.test.mjs evals/build-quality/test/calibration-cohort.test.mjs`: exit 0, 14/14 passed.
- `node --test evals/villager/*.test.mjs`: exit 0, 11/11 passed.
- `node evals/villager/run.mjs`: exit 0, 166/166 scenarios passed, 30/30 delay fallback/no-late checks.
- `node --test ops/aide-scale/*.test.mjs`: exit 0 but 0 tests discovered. The tracked tree contains no matching tests. This is not subsystem coverage and is not represented as passing ops tests.
- `CRAFTMAX_GATE_BASE=origin/main repopt doctor . --run-probes --quiz`: exit 0, 165 checks passed, using a locally installed repoptimizer CLI after the initial missing-command prerequisite was repaired. Existing warnings concern mutable source hashing and a worker-notes section token budget.

These offline results do not override failed live calibration. The full-set live acceptance remains unmet; see r75-outcome.md. No merge or further inference is justified by offline checks alone.
