# BQ-4 run71 bounded live acceptance

Required invariant: one bounded replacement live nightly, $15 cap, frozen scoring
and privacy policy, no restart-until-lucky calibration. David's 2026-12-15 00:40Z
instruction to finish the single bounded nightly is the execution authorization
for this replacement after run66 was lost. Historical run66 remains interrupted.

Source: PR #335 at 8f15b031ae3fba2cdec0a603bf323d33eaf58b25.
Run ID: bq4-subscription-r71. Sonnet5 / GPT6-astra panel; GPT6-luna helper.

Actual executable launched once in user systemd scope bq4-r71.scope with a five-hour
outer runtime limit. The Node PID's cgroup readback confirms membership in
/user.slice/user-1000.slice/user@1000.service/app.slice/bq4-r71.scope,
not the worker run's cgroup. Persistent checkout, private state, usage and temporary
worlds live under /home/ubuntu/bq4-r71, outside worker workspace cleanup. No key is
written into the checkout, invocation arguments or report. Incremental private
journals are diagnostic only until final completion; they are not published.

## Completed live result: invalid calibration, not acceptance

The one invocation exited 3 and published report.html, summary.json,
calibration.json and alert.json alongside this note. Calibration completed with
all replies schema-graded: judgeDrift=true, hardDrift=false, ungraded=false.
The sole violating control is reference-arch: panel median materials=2.5, below
the frozen visual cutoff. Sonnet scored materials 2 and GPT scored 3. Recognition
passed for both. All other control expectations passed. This is an observed
frozen-control violation, not a transport/schema failure.

67 calls; $0 incremental subscription spend; $15 cap; zero unknown-cost calls.
No candidate world was admitted. Inventory: 90 scheduled, 90 ungraded, zero
missing, zero graded/passed/failed/errored; coverage 0. Quality, Elo and pass rate
are null; no baseline seeded; regression not evaluated. Do not rerun calibration
until lucky or adjust reference/cutoffs retrospectively. The completed diagnostic
report does NOT satisfy the required calibration + full-set nightly acceptance.

## Verification and remaining boundary

Adapter jar build: PASS. `repopt doctor . --run-probes --quiz`: PASS 165 checks.
Villager unit tests: 11/11 PASS; villager eval: 166/166 PASS. Ops aide-scale path
contains no matching tests: command exits 0 with 0 tests, not positive coverage.
Full eval suite PASS: 1444 passed, 0 failed, 2 skipped (1446 reported tests),
exit 0 in 704.1 seconds.

Driver suite reproduced one failure: 2062 passed, 1 failed, 1 skipped. Sole failure
is stale census executable/call identities for paper-runner.mjs, nightly.mjs and
planned-paper-port.mjs, changed by incremental artifact persistence, spawn ordering
and terminal diagnostics. Reviewed delta preserves all send sites, imports and
classifications. Updated only those three snapshot records; targeted census suite
PASS 51/51, zero skips (38.3 seconds). Full driver rerun is in progress.
GitHub CI log API returned quota HTTP 403, independently of local reproduction.

PR remains draft. No retry, threshold edit, qualification claim or merge is
justified by this diagnostic run. Owner/Repo Manager direction is required for the
frozen calibration incompatibility before another live attempt.
