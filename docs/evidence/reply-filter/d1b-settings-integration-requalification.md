# D1b source requalification for Settings integration

Required invariant: six actual public CLI executions (US-OWN-05/07/20 × minor/adult), complete unchanged source manifests, original assertions and roof throughput floors. No hash-only refresh.

The Settings branch integrated main d0226d0c, whose AreaWork.java changed the watched source. Inherited recordings remain unchanged in Git at 0f026c5d78d2c90bb0c92575c71cfc587f1a8f56:docs/evidence/reply-filter/d1b-product-stories.jsonl.

Executed mechanism: Java21 Gradle jar build; fresh owned loopback Paper1.21.8 with fill_area enabled; serial `node evals/stories/run.mjs --id <ID> --data-class <class>` on MC/RCON/adapter ports 39695/39509/59079. All six subprocesses exited zero with empty stderr, passed checkStoryExecution, and retained 703 source SHA-256 entries verified unchanged after every invocation. Only after all six passed was d1b-product-stories.jsonl replaced with the captured actual output.

Elapsed seconds in ID/class order: 165.679, 167.485, 12.764, 12.641, 2.598, 2.442. The unchanged roof120/150 blocks-per-minute, exact cells, inventory, receipts and independent world assertions passed. `node --test evals/test/d1b-product-evidence.test.mjs`: 10 passed, zero skipped.

Cleanup: owned Paper PID4120070 stopped; server status independently reported all three ports closed. This is deterministic reference Paper proof, not live-model or natural-language qualification. Settings code does not change the watched source manifest.
