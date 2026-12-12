# Run83: PR86 merged with main 90a1e648

Required invariant: recorded/scripted only; no live inference, recording or provider
change, weakened safety/timeout or waiver. Full35 (70/70 ID/class pairs, serial public
CLIs, fill_area=true, helper cap 2) was captured in `../pr86-run82-checkpoint/` on
source 249c4811. Main 90a1e648 then changed only `adapter plugin.yml`
(api-version 26.4), `driver/src/owner.mjs` (tick_end default) and
`evals/stories/villager.mjs` relative to e289c710, so the D1b six-run
requalification was re-executed on the merged source against the Paper 26.4 fixture
(`d1b-pr86-merged-90a1e648-product-stories.jsonl`, 6/6, see
`../d1b-pr86-merged-90a1e648-requalification.md`). Earlier D1b captures remain
retained and source-pinned. Full35 was NOT re-run for the three-file main delta
(no real source/evidence mismatch outside D1b-pinned paths); exact-head hosted CI
(regression-gate, regression-gate-physical, repopt-hygiene, demo) is the remaining
proof and is required.

Local proofs at 2c1d4d3d: `driver npm test` 2056/0, `evals` test, adapter
`gradlew test`, `repopt doctor . --run-probes` 164 pass, file-size ratchet,
`scripts/check.sh fast` PASS, D1b evidence test 80/0.

Cold review 1 (pool-llm class:deep, `cold-review-1-*.txt`): request_changes. Triage:
- #1 PR smoke gate: pre-existing documented design (`evals/gate/run.mjs:22`,
  `evals/gate/README.md`); PR runs must use explicit pr-smoke, full35 acceptance is
  the local serial capture above. Unchanged by this merge.
- #2 `#stopBody` undefined generation: unauthenticated generation cannot Stop an
  unproven body; session `request('mc.stop')` rejects (`agent-session.mjs:79`,
  tested by `product-mesh-cancellation.test.mjs` "ABA replacement generation").
- #3 readiness test: membership is complete (no deferred stories remain), so the
  guard is exercised by injecting a deferred story; the inventory CLI is still tested.
- #4 timeout: `timeoutMs` is validated <=180000 per story (`catalog.mjs:53`).
- #5-#10: pre-existing design/hygiene notes, not regressions of this merge.
