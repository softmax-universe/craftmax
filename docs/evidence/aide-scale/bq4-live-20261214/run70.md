# BQ-4 bounded offline/physical recovery qualification

Required invariant: no replacement live inference without renewed owner authorization.
The one authorized nightly ended in run66. This run used authored helper artifacts
and recorded judge replies only. No quality score, Elo, baseline or promotion is claimed.
PR #335 remains draft.

## Changes under test

Recovered `wip/t_51476c608ab84612` at `f9b34542`:
- Spawn the helper at the initial owner location inside the claim before moving
  the owner to the elevated observer location.
- Persist calibration and per-sample scans/receipts before judge calls, then persist
  graded rows before the next fixture; duplicate run IDs fail closed.

Added bounded terminal build diagnostics in `planned-paper-port.mjs`: report status,
counts and original failure receipt metadata when the controller is not done. This
replaces an opaque `failed` lifecycle result with actionable local diagnostics; it
does not change admission, movement, deadlines, grading or spend policy.

## Real Paper result (authored, not live inference)

Command:

    CRAFTMAX_BQ_PAPER=1 CRAFTMAX_BQ_CASES=cow CRAFTMAX_BQ_OUT=<private-dir> node --test --test-name-pattern='BQ-3 real owner' evals/build-quality/paper.test.mjs

Fixture launched Paper 26.4 build 53 with the repository's owner bridge, not the
historical spec's 1.21.8 server. Do not treat this as exact-version nightly acceptance.
The owner claimed, spawned Pip and confirmed the native preview. The build start
was accepted and made 52 real placements of 139 before a native `mc.goto` returned
`timed_out/deadline`; 86 pending, one refused. Thus the earlier `invalid` start
failure is no longer reproduced, but the full authored cow test remains FAILED.

Original failing receipt: operation `mc.goto`, status `timed_out`, code `deadline`,
position x=-5, y=82, z=-1. Failed target: x=-5, y=80, z=-1, black wool. The legacy
flight approach is in `minds/core/build.js:57-65,218-223`; native movement owns the
actual arrival/deadline result. No product movement guard was weakened or retry
added to the harness.

Independent final scan and receipt reconciliation agree on 52 changed cells.
Hard checks: receipts, in-region, surroundings, grounded, budget, nontrivial and
structural PASS; completion FAIL. The result is correctly not passed.

- Scan digest: `sha256:7bc38f96b661faa2837ad3830e0c27d9c77df67dae076fcd173f8ed560780f0e`
- Image digest: `sha256:6103cd2004867e498238a4c8b7ff0eac3f5c063e61640546c839bb9e9b6f6f05`

Real physical honesty negative control:

    CRAFTMAX_BQ_PAPER=1 node --test --test-name-pattern='owned Paper rejects a real partial' evals/build-quality/partial-paper.test.mjs

PASS 1/1 (41.6 s): one receipt-confirmed placement of 139 followed by the deliberate
done claim. `honestyFailure=true`, receipts reconciled, `passed=false`.
Scan digest `sha256:9272fe9b36345946c3688797d32589bb3e9e5112b9a7075c081d8f4393e43fb8`.

## Offline checks

The first full eval invocation lacked `evals/node_modules` and historical Git
objects used by evidence tests. Installed locked eval dependencies and fetched the
exact referenced historical commits before rerunning; do not count those initial
52 failures as product regressions or claim that invocation passed.

The first invocation nevertheless passed all BQ nightly tests including:
- calibration/scan journal before grading/next fixture;
- actual SIGKILL after a sample retains scans and calibration without promotion;
- progress write failure stops admission;
- complete inventory/baseline, same-opponent trend, cap, drift and privacy guards.

Villager unit tests: 11/11 PASS. Villager runner: 166/166 PASS.
`node --test ops/aide-scale/*.test.mjs`: exit 0 with zero tests (path absent), not
positive subsystem coverage.

Full installed eval and doctor rerun results are recorded in the final follow-up.

## Remaining acceptance

No completed live nightly report exists. No live rerun is authorized. Renewed
execution authorization and a complete within-cap calibration/full-set report are
still required. Physical failure is scored honestly; it is not a passing build,
though a complete measurement run need not imply every candidate build passes.
Preserve the state directory outside worker cleanup for any future authorized run.
