# D1b current-source requalification during Pip benchmark integration

Required invariant: retain actual US-OWN-05/07/20 CLI executions for both authenticated data classes against the integrated executable source; do not refresh hashes without execution or relabel historical records.

The Pip branch integrated main `73433c2` at `2cf275c55d456f5722e63fab5be1e3851cf7207f`. The previous records, retained unchanged in Git at `56515e148631ce8616c5ed05b1bdebe98150a1b0:docs/evidence/reply-filter/d1b-product-stories.jsonl`, no longer matched adapter sources (first mismatch: BlockWorld.java). No adapter behavior, assertion, threshold or historical evidence was changed to mask this drift.

Suggested mechanism used: build this integrated source with Java 21 and `./gradlew --no-daemon jar`, start a fresh owned loopback Paper 1.21.8 fixture with independently allocated ports and `CRAFTMAX_FILL_AREA=true`, then run serially:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six actual invocations exited 0 with empty stderr, one passed story and no failures/skips. The replacement JSONL retains their actual stdout/stderr/exit status and all 633 source hashes. Source bytes were checked again after all executions. Replacement occurred only after every invocation passed. The owned Paper fixture was stopped afterward.

Roof200 rates at 150 ms added RTT:

| Class | Required blocks/min | Optional blocks/min |
| --- | ---: | ---: |
| minor | 142.36912069563724 | 194.19040640768208 |
| adult | 134.81707409575355 | 194.62886056463196 |

Unchanged thresholds remain required >=120 and optional >=150. Exact-cell, inventory conservation, private shown receipt and independent server assertions remain intact. This is disposable scripted/recorded product-story evidence, NOT a live natural-language Pip/AIDE benchmark or production-host qualification. The six-scenario Pip live-host baseline remains tracked separately in issue #117.
