# D1b current-source requalification after PR115

## Required invariant and drift audit

Retain actual public CLI executions of OWN05/07/20 for both authenticated data
classes, with the complete current-source manifest. Never relabel historical
output by changing only its hashes or weaken the exact-source test.

The retained evidence at main `5215f534b9b81e82d6c4d59ad49dcc4601ce58ef`
was stale in four paths introduced by `dd9b855` (PR115):

- `BlockWorld.java`: creative placement now derives directional facing, log axis
  and slab half from `face`, both during protection callbacks and at commit.
- `HelperBodies.java`: advertises `capabilities.creative` when enabled.
- `driver/src/protocol.d.ts` and `spec/v0.1/events/body.appeared.json`: describe
  that capability.

This is behavior-affecting, even though the D1b fixture uses ordinary stock-backed
placement, so it warrants real physical requalification, not a hash-only refresh.
The previous six rows remain unchanged in Git at
`5215f534b9b81e82d6c4d59ad49dcc4601ce58ef:docs/evidence/reply-filter/d1b-product-stories.jsonl`.

## Suggested mechanism used and observed results

Built the unmodified main adapter and protection-fixture jars using Java 21.
Started a fresh owned loopback Paper 1.21.8 fixture using `demo/server.sh up`,
isolated state, ports 30665/30675/30680 and `CRAFTMAX_FILL_AREA=true`; read its
connection configuration from `demo/server.sh env`. Ran serially:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six processes exited 0, with empty stderr and exactly one passed story each,
zero failures/skips. The replacement JSONL contains their actual output and the
complete 633-path source SHA-256 manifest collected before execution and checked
again afterward. No executable source, story expectations, thresholds or test
assertions changed. No live model/provider was selected.

Roof200 measured blocks/min with 150 ms added RTT:

| Class | Required | Optional |
| --- | ---: | ---: |
| minor | 151.73156071310632 | 192.4613105398681 |
| adult | 144.02859321482376 | 194.70634555437417 |

Both modes retain required >=120 and optional >=150 floors. Each class placed
400 exact cells across the two modes. Wire/owner/server checks passed, including
stock conservation, empty helper/source, no drops, private shown receipts and
matching audit. OWN07/20 verified owner gains of 3/16 respectively, matching
helper losses and no outside mutation/drops under both classes.

The owned Paper was stopped after capture. The five D1b evidence tests now pass;
the unchanged test failed before capture on BlockWorld source identity. This is
disposable reference Paper evidence, not creative-orientation, production-host,
launch-scale or every-story qualification.
