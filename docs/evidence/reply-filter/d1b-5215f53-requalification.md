# D1b current-source requalification after PR115

Required invariant: retain six real public CLI executions (US-OWN-05, US-OWN-07 and US-OWN-20, each for minor and adult authenticated owners) against the current executable source manifest. Never refresh hashes alone or relabel historical runs.

The previous records predate PR115's creative capability/oriented placement changes. The baseline failure was reproduced on main `5215f534b9b81e82d6c4d59ad49dcc4601ce58ef`: the current-source evidence test rejected `BlockWorld.java`. All previous records remain unchanged in Git at `56515e148631ce8616c5ed05b1bdebe98150a1b0:docs/evidence/reply-filter/d1b-product-stories.jsonl`; a historical-source test now verifies their full original source identity there.

Suggested mechanism used: build that current main adapter with Java 21 (`cd adapter && ./gradlew --no-daemon jar`), launch fresh owned loopback Paper 1.21.8 using `demo/server.sh up` with `CRAFTMAX_FILL_AREA=true` and isolated `CRAFTMAX_STATE`, load `demo/server.sh env`, and invoke serially:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six commands exited 0 with empty stderr. `d1b-product-stories.jsonl` contains their actual stdout/stderr/exit status and the complete 633-path current source manifest. Source bytes were checked again after capture. The six D1b evidence tests pass, including current manifest equality and the new historical-source check. Drift diagnostics now explicitly require real recapture rather than hash-only updates.

Roof200 at 150 ms added RTT, including shown completion receipts:

| Class | Required blocks/min (floor 120) | Optional blocks/min (floor 150) |
| --- | ---: | ---: |
| minor | 144.02096345697467 | 196.28705903105438 |
| adult | 141.92910752450922 | 196.53112738843868 |

The owned Paper fixture was stopped after capture. No runtime, adapter, protocol, PR110 logic, story thresholds or source-manifest scope changed. This is disposable reference-fixture evidence, not production qualification or a soak.
