# Area snake qualification status

PR #196 remains unmerged. Required invariant: independent approval of final source, exact-head required CI green, and merged main. No historical recording or threshold has been refreshed.

At 50ee2d5f3884573812d8fa54f1c8cc2785a421bb:
- Full local adapter test/jar: BUILD SUCCESSFUL. Targeted traversal/receipt/creative/census Node run: 94 pass, zero failures.
- Independent reviewer executed driver tests (1883 pass, one skip), minds (1491 pass), villager (35 pass), and targeted AreaWork/BlockWork/TaskRunner tests. Review requested changes: dense wall with source aligned to its middle started inside rather than at a corner. Fix e2050300 limits nearest-gap fallback to sparse layers. Added regression; all nine build-traversal tests pass.
- Inline request_changes telemetry recorded for craftmax PR196.
- CI regression-gate, regression-gate-physical, adapter, driver, minds, Paper smoke, Fabric and other checks passed. Required demo failed because evals/test/d1b-product-evidence.test.mjs:82 compares the complete current source against the previously captured D1b manifest. This needs genuine new public story executions, not hash rewriting or a waiver.

At e2050300b60369f0aa6077ff5692dc5c15fe9d17, repopt doctor --run-probes --quiz passed 149 checks (evals dependencies installed). New exact-head CI and independent approval remain pending.

An attempted native D1b requalification failed before roof measurements: US-OWN-05/minor returned `roof requires advertised mc.fill_area`. The real output and source manifest are retained unchanged in e2050300-d1b-capture-failure.jsonl.gz. The disposable fixture had been used by an interrupted optional conformance run which toggles advertised capabilities; configure a fresh fixture correctly before retry. This failure is not evidence of successful requalification, and the canonical D1b JSONL is unchanged. Paper stopped during cleanup.

Fresh native requalification at d07b11af10cc2f1da06358bced917d737286796c completed all six public CLI executions (US-OWN-05/07/20, minor/adult). The new disposable Paper fixture explicitly enabled fill_area/clear_area/blueprint; no live model was used. `docs/evidence/reply-filter/d1b-product-stories.jsonl` contains the actual subprocess stdout, empty stderr, successful exit and complete source SHA-256 manifest. The capture verified that source did not change during execution. Previous canonical bytes are preserved in `pre-snake-d1b-product-stories.jsonl.gz`; the earlier failed capture remains unchanged.

US-OWN-05 placed and independently verified 200 cells in each mode at 150ms added RTT: minor required 83036.030ms / 144.516 blocks/min, optional 53570.155ms / 224.005 blocks/min; adult required 83196.403ms / 144.237 blocks/min, optional 53555.687ms / 224.066 blocks/min. All four exceed the unchanged required>=120 / optional>=150 gates. These are current measurements, not a controlled before/after throughput comparison.

A fresh targeted traversal/optional-receipt/reverse-receipt Node run passed all 33 tests; doctor passed 149 checks. Bounded physical optional/build qualification, independent exact-final-head review, exact-head required CI and merge remain landing gates. Do not run competing heavy tests during roof timing or manually dispatch full-soak PR workflows.
