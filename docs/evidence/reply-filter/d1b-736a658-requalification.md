# D1b current-main requalification after PR119

## Required invariant and source-history audit

Retain actual public OWN05/07/20 executions for both authenticated data classes,
with the complete current-source manifest. Do not relabel historical executions,
rewrite hashes alone, or weaken the exact-source test.

The original BlockWorld drift was intentional: `dd9b8551` (PR115) added creative
placement orientation and capability advertisement. PR138 (`eddd1b39`) already
requalified that source with six physical runs; reverting it would remove an
intended feature. Its original six records remain unchanged at
`eddd1b391700c1aeb9d994d2c399122602c1e277:docs/evidence/reply-filter/d1b-product-stories.jsonl`.

Current main `736a6588` then incorporated PR119's opt-in recipe implementation.
The unchanged D1b test failed at line 66: its complete manifest lacked RecipeWork,
RecipePlan, RecipeWorld and the craft-no-workstation example. Seven existing
paths also changed: BodyPort, TaskRunner, HelperBodies, config.yml, protocol.d.ts,
codes.json and result.schema.json. BlockWorld retains SHA-256
`dcd9aa35c7b00d4eeae971fcbc8eed04357a26ac6c7009e5b06bf193eeadf4fb`.

## Suggested mechanism used

Built current-main adapter and separate protection fixture with Java 21:

    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon test jar protectionFixtureJar)

Started a fresh owned loopback Paper 1.21.8 fixture with isolated state, ports
31665/31675/31680 and CRAFTMAX_FILL_AREA=true. Recipe capabilities retained their
default disabled setting. Read connection configuration from demo/server.sh env.
Ran these commands serially, with no live model/provider:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

Captured actual stdout, stderr and process status. All six exited 0 with empty
stderr and one passed story each, zero failures/skips. Each record contains the
same complete 637-path manifest, frozen before execution and byte-checked before
and after every command. No executable source, expectations, thresholds or test
assertions changed. Prior records remain at the original Git identity above.

## Observed results and limits

Roof200 blocks/min with 150 ms added RTT:

| Class | Required | Optional |
| --- | ---: | ---: |
| minor | 144.10380256763 | 196.10332375756315 |
| adult | 148.54882863771192 | 196.76086906757067 |

All exceed unchanged required >=120 and optional >=150 floors. Each class
placed 400 exact cells across both modes; wire/owner/server assertions verified
stock conservation, empty source/helper, no drops, and private shown receipts.
OWN07/20 passed their unchanged wire/owner/server transfer assertions under both
classes. The owned server was stopped after capture.

This is disposable reference Paper evidence, not creative orientation, enabled
recipe behavior, production-host, launch-scale or every-story qualification.
