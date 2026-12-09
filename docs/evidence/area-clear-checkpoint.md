# Historical whole-area clear checkpoint (incomplete at capture)

Superseded by [completed local qualification](area-clear/README.md). The failed
commands and unfinished notes below are retained as historical evidence, not the
current acceptance verdict.

## Second-run findings (not acceptance)

Current work retains PR #174 and integrates main through `5837c19c`.

- Bounded strips (at most eight contiguous same-layer cells) replace 4000 wire
  round trips; the new 4000-cell regression failed before batching (4000 calls).
- Found the prior 2300-cell stall: `filtered` was accepted by the operation
  schema but rejected by the generic result schema, causing protocol reconnect
  loops. `driver/test/clear-filter-wire.test.mjs` reproduced this failure and
  now passes; generic evidence accepts the clear-specific skipped alternative
  without widening fill/blueprint done evidence.
- A taller preserved column exposed native approach-radius/occlusion refusal.
  Added a failing-then-passing native side-approach regression and tightened
  arrival radius, but this is NOT a complete physical fix: the latest creative
  run still refused a later occluded air cell after filtering the column.
- The survival run reached the bottom layer and refused `inventory_full` (the
  fixture contains 66 dirt blocks; an Allay holds one 64-stack). This is honest
  enforcement, not completion. The physical fixture now explicitly opts into
  creative helpers; native break times/claim/reach/rate enforcement stay intact.
  Neither this fixture nor the controller claims automatic survival unloading.
- Raw unsuccessful commands are retained under `docs/evidence/area-clear/`.
  `survival-inventory-refusal.tap.gz` and `creative-occlusion-refusal.tap.gz`
  are failures, NOT passing or throughput evidence. No final scan/cancellation
  or comparative 100-block benchmark has completed.
- Independent cold review on `3f2daab4` returned REQUEST_CHANGES: unrelated
  owner-follow recording drift, reversed native partial-receipt validation,
  and later-layer nearest ordering. All three have edits/regressions now:
  capability-scoped clear guide preserves owner-follow prompts, driver planning
  matches native first-corner order, every layer recomputes nearest-first.
  These edits still require new exact-head independent review. Judge telemetry
  was submitted best-effort by the reviewer.
- `repopt doctor . --run-probes`: 149 checks passed, three pre-existing section
  warnings. Focused latest registration/controller/reverse-receipt: 29/29 pass.
  Adapter full suite passed after exporting JAVA_HOME; later targeted AreaWork
  suite passed. Guarded minds aggregate: 1468 tests, 1466 pass, one tool-docs
  failure and one build-recovery timeout/cancel. Generated tool docs refreshed;
  exact failed build/tool-doc cases reran successfully (see local TAP).
- Full connector before the last offline-guide assertion update: 341 discovered,
  334 pass, one stale guide equality assertion failed, six skipped. The stale
  assertion is now replaced by capability-aware checks and passes focused.
  Do not call this an all-green final aggregate. Final driver aggregate completed:
  1811 discovered, 1808 passed, two failed, one skipped. Failures are the old
  ascending-corner optional planner expectation and the AST send-site census.
  Update the former to the reviewed first-corner contract; review/refresh ONLY
  changed/new module census entries, preserving unrelated snapshot order.
  Raw driver TAP and successful two-case minds rerun are retained here.
- GitHub PR checks and branch run listing returned only GitGuardian / no Actions
  runs even after ready-for-review and push. Required protection still includes
  regression-gate, regression-gate-physical, demo, repopt-hygiene, villager-pack,
  require-job-timeouts; effective branch rules endpoint returned no extra rules.
  Investigate missing PR-triggered runs; never manually dispatch full-soak PR CI.

Required invariant: native authorized positive observations, honest progress,
no uncertain replay, confirmed Stop before reuse. Suggested mechanism: bounded
strip receipts/current-world reconciliation; improve native access planning
rather than weakening LOS or pretending sparse omissions are air.

Owned Paper stopped; MC/RCON/adapter ports verified closed before release.

## Earlier run (historical, incomplete)

Implementation source: `1526e7075129d5e4064c70fa12b1f3c04ec7080b`.
PR: https://github.com/softmax-universe/craftmax/pull/174 (draft).

## Verified

- Native `AreaWorkTest.filteredClearPreservesUnselectedStructuresAndReportsEveryCell`
  failed before the implementation (1 test, 1 failure), then passed with filtering.
- Full adapter `test jar` returned BUILD SUCCESSFUL before the claim-radius
  addition. Targeted `AreaWorkTest` and `HelperBodiesCommandTest` passed after it.
- Full Connector suite: 337 discovered, 332 passed, 0 failed, 5 explicitly skipped.
- `bash scripts/check.sh fast`: PASS, 135 metrics, jobs/stories explicitly not run.
- `PYTHONPATH=.tools/repoptimizer/src python3 -m repoptimizer doctor . --run-probes`:
  PASS, 148 checks. Existing project/judge section-budget warnings remain
  (1191/1112/1060 estimated tokens versus 1000 section guidance).

## Incomplete physical attempt — not a pass

Owned Paper 1.21.8, native default break-time multiplier, `CRAFTMAX_CLEAR_AREA=true`,
`CRAFTMAX_CLAIM_RADIUS=16`, `JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=2`:

    eval "$(demo/server.sh env)"
    node --test connector/paper/area-clear.test.mjs

The 4000-cell run produced monotone samples after a real socket reconnect.
Selected raw samples (milliseconds since job start, cells_done, removed):

    13783.582949, 100, 2
    54246.392763, 401, 3
    121638.032999, 901, 8
    199732.865123, 1501, 10
    267117.676026, 2001, 15
    305988.397352, 2301, 16

No subsequent 100-cell progress sample appeared before worker wrap-up. The command
was terminated incomplete; the owned Paper server was then stopped. Investigate
that stalled interval before rerunning. Neither final scan nor cancellation
acceptance nor sustained mutation throughput has been proven. Counts of empty
cells processed are NOT removed-block throughput.

Earlier attempts rejected a too-narrow guessed helper-ID regex (fixed to the
canonical 72-character body ID contract), stale file-installed SDK schemas
(reinstalled locked driver dependencies), and the unchanged default 16x16 claim
(the fixture now explicitly provisions a 32x32 claim without disabling enforcement).
The earlier radial-order attempt was terminated after replacing its excessive
cross-layer travel with the current deterministic neighbouring-column route.
None of those attempts is counted as a successful physical test.

## Remaining acceptance

- Diagnose and complete the owned 20x10x20 physical run including final independent
  scan, cancellation and honest throughput comparison under identical server rules.
- Finish/check the complete guarded minds and driver test aggregates; do not infer
  success from a passing prefix or the combined shell command's final exit alone.
- Wire heavy physical qualification into main/scheduled CI, not fast PR smoke.
- Independent exact-final-head review, effective required CI green, then
  `gh pr merge --squash --match-head-commit <sha>` and read back MERGED.
- No live models, harness Minecraft code, or manual full-soak PR dispatch.
