# Area snake qualification status

PR #196 remains unmerged. Required invariant: independent approval of final source, exact-head required CI green, and merged main. No historical recording or threshold has been refreshed.

At 50ee2d5f3884573812d8fa54f1c8cc2785a421bb:
- Full local adapter test/jar: BUILD SUCCESSFUL. Targeted traversal/receipt/creative/census Node run: 94 pass, zero failures.
- Independent reviewer executed driver tests (1883 pass, one skip), minds (1491 pass), villager (35 pass), and targeted AreaWork/BlockWork/TaskRunner tests. Review requested changes: dense wall with source aligned to its middle started inside rather than at a corner. Fix e2050300 limits nearest-gap fallback to sparse layers. Added regression; all nine build-traversal tests pass.
- Inline request_changes telemetry recorded for craftmax PR196.
- CI regression-gate, regression-gate-physical, adapter, driver, minds, Paper smoke, Fabric and other checks passed. Required demo failed because evals/test/d1b-product-evidence.test.mjs:82 compares the complete current source against the previously captured D1b manifest. This needs genuine new public story executions, not hash rewriting or a waiver.

At e2050300b60369f0aa6077ff5692dc5c15fe9d17, repopt doctor --run-probes --quiz passed 149 checks (evals dependencies installed). New exact-head CI and independent approval remain pending.

An attempted native D1b requalification failed before roof measurements: US-OWN-05/minor returned `roof requires advertised mc.fill_area`. The real output and source manifest are retained unchanged in e2050300-d1b-capture-failure.jsonl.gz. The disposable fixture had been used by an interrupted optional conformance run which toggles advertised capabilities; configure a fresh fixture correctly before retry. This failure is not evidence of successful requalification, and the canonical D1b JSONL is unchanged. Paper stopped during cleanup.

Remaining: capture US-OWN-05/07/20 for minor and adult on correctly configured isolated Paper and preserve exact full source identity; rerun affected evals; finish bounded area/build physical tests; independent exact-final-head cold review with verdict telemetry; required CI and merge. Do not run competing heavy tests during roof timing. Do not manually dispatch full-soak PR workflows.
