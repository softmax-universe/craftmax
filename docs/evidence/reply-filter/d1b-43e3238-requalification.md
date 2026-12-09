# D1b requalification after adapter integration

Required invariant: the current D1b records contain real public CLI executions for US-OWN-05/07/20 under both authenticated classes, with complete source hashes matching the assembled executable tree. Historical records must not be relabeled by changing hashes alone.

Main demo run `48216804873` failed `evals/test/d1b-product-evidence.test.mjs:67` because `TaskRunner.java` changed in #103 after the previous physical qualification. Later #106/#107 also changed `HelperBodies.java`. The previous six records remain unchanged in Git at `43e323806700fddbcd65b9736828efeb3017c478:docs/evidence/reply-filter/d1b-product-stories.jsonl`.

Suggested mechanism: build the unchanged `43e323806700fddbcd65b9736828efeb3017c478` adapter with Java 21, start an owned loopback Paper 1.21.8 fixture with `CRAFTMAX_FILL_AREA=true`, and run serially:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

Capture completed: all six invocations exited 0 with empty stderr and a complete 632-path source manifest. `node --test evals/test/d1b-product-evidence.test.mjs` passes all five tests, and `repopt doctor . --run-probes --quiz` passes 123 checks. The owned Paper fixture was stopped afterward. An earlier six-case capture against `1ea8f26` also passed, but was not promoted because main advanced during capture; the committed records are fresh executions against the assembled `43e3238` tree.

The replacement artifact retains actual stdout, stderr and exit status. Its manifest covers all tracked source paths used by the unchanged evidence test, not only the changed adapter files. The required/optional roof rate thresholds, 150 ms added RTT, exact cells, inventory conservation, private shown receipts and server audit checks remain unchanged. This is disposable reference Paper evidence, not production-host qualification.
