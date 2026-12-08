# D1b requalification after gate/portal integration

Required invariant: the six current D1b product story records must contain real public CLI executions for US-OWN-05/07/20 under both authenticated classes, with the complete source manifest and hashes matching the assembled checkout. Historical results must never be relabeled by replacing only their hashes.

The `evals-unit` failure on main at `2143a713bae111b3bfd975d50d1b447096a1ace3` and `f132a147b322cc4efaf21d4b6844d15a686b094e` was the `complete reviewed source manifest` assertion in `evals/test/d1b-product-evidence.test.mjs`. The gate/portal integration added schema files inside the pinned manifest. The prior six records are retained unchanged in Git at `08aad7d71c5b2f94092dbac9c4cc5611c6a3a4f4:docs/evidence/reply-filter/d1b-product-stories.jsonl`.

Suggested mechanism: build the unmodified main Paper adapter with Java 21, start a fresh owned loopback Paper 1.21.8 fixture with `CRAFTMAX_FILL_AREA=true`, then invoke serially:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

The replacement `d1b-product-stories.jsonl` retains each subprocess's actual stdout, stderr, exit status and complete 631-path source SHA-256 map from main `f132a147b322cc4efaf21d4b6844d15a686b094e`. No executable source or test expectations are changed. The roof checks retain required >=120 and optional >=150 blocks/min with 150 ms added RTT, exact cells, inventory conservation, private shown receipts and matching server audit rows. This is disposable reference Paper evidence, not a production-host qualification.

An initial local attempt failed because the background shell did not inherit the isolated fixture environment. Its failed/prefix records were not promoted as passing evidence. The successful capture explicitly supplies the owned state directory and ports and reads its connection configuration from `demo/server.sh env`.
