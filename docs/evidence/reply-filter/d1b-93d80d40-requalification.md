# D1b current-source requalification after AreaWork integration

Required invariant: all six retained US-OWN-05/07/20 executions (minor/adult) must match the complete current source manifest and retain actual CLI output. No hash-only refresh or relaxed assertions.

At integrated source `93d80d40`, the inherited main recording failed its source check: AreaWork.java had changed in main #166. Previous recordings remain unchanged in Git at `44ce5a83:docs/evidence/reply-filter/d1b-product-stories.jsonl`.

Suggested mechanism executed: build the adapter and separate protection fixture using Java21 (`./gradlew --no-daemon jar`), start fresh owned loopback Paper1.21.8 with fill_area enabled, then serially run `node evals/stories/run.mjs --id <ID> --data-class <class>` for OWN05/07/20 × minor/adult. MC/RCON/adapter ports were independently allocated as 38045/58771/58345. All six subprocesses exited0 with empty stderr; `checkStoryExecution` accepted every result. All 638 source hashes were checked unchanged after each invocation. Only then was the current JSONL replaced with the actual captured outputs and manifests.

Elapsed seconds in that order: 177.32, 173.86, 14.98, 13.95, 4.03, 3.66. Roof200 at150ms added RTT measured required/optional blocks/min: minor 140.6800/193.5409; adult 142.8449/192.4715. Unchanged required120/optional150 floors, exact-cell, inventory, shown-receipt and independent server assertions all passed.

Cleanup: owned Paper PID4047913 stopped; server status and independent socket probes confirmed all three ports closed. This is scripted/recorded reference Paper proof, not a live natural-language Pip/AIDE run. Full Pip qualification remains separately tracked in issue #117.

Subsequent integration: main `f2a9c37f` added the shared palette and newer actual recordings while this branch's CI ran. The current JSONL now retains main's recordings verbatim; the six executions above remain unchanged in Git at `43a6cd5f:docs/evidence/reply-filter/d1b-product-stories.jsonl`. The current-source six-row test passes against the integrated palette source. No old execution was relabeled or hash-only refreshed.
