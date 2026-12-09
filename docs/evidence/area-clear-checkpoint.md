# Whole-area clear qualification checkpoint (incomplete)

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
