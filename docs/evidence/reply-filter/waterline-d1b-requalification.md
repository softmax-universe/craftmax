# Waterline protocol D1b requalification

The water-surface protocol extension changes selected D1b source bytes, so the
active exact-source acceptance required real new executions. Previous captures
remain unchanged in Git at base `196fa3f5f62942906d5b3e4386d99c2ad0201010`.

Production sources were frozen at `ec98bd4c7d5d583703e9a7e27a851815924be7b7`.
The Paper adapter jar was rebuilt with the pinned Java 25 toolchain. Six actual
Node 22 CLI subprocesses ran serially on a fresh owned loopback Paper 26.4-53
fixture, with fill_area enabled and ports 28665/28666/28675/28680:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six exited zero with empty stderr. The complete 790-path manifest selected
by the acceptance test was checked unchanged before and after each execution.
Only those six actual rows replace the active canonical capture; no hash-only
refresh or synthetic output was used. The focused D1b current-source acceptance
passed. The owned fixture was stopped after capture.

These are reference Paper product-story executions, not live-model waterline
behavior proof. Separate offline regressions passed: 10 WaterSurfaceFabricTest
cases, 27 OwnerSnapshotLoadedOnlyTest cases, both Rust water_grounding tests,
the complete Minecraft product Rust suite, and the planner prompt-budget test.
The fast regression gate passed all 135 measured metrics.
