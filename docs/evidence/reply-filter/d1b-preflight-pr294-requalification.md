# Preflight + PR294 native requalification

Required invariant: canonical D1b rows must contain real successful public CLI
outputs bound to the complete current source manifest; never refresh hashes alone.

On 2026-12-11, integrated source cbeb9374a18e9a32660679dda084c4464f1ad17b
(includes main 954bcd370e6c48f04403b526169515e2daa5f866) was built with
`(cd adapter && ./gradlew --no-daemon test jar)` (PASS), then run on an owned
isolated loopback Paper 1.21.8 server with `CRAFTMAX_FILL_AREA=true`.

All six public commands ran serially, exited 0, and had empty stderr:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

Elapsed milliseconds in order: 163787, 178629, 12742, 12208, 2502, 1648.
The complete tracked source manifest was hashed before execution and verified
unchanged after each command. Actual stdout/stderr and hashes are canonical
`d1b-product-stories.jsonl`; prior main rows remain unchanged in Git at
954bcd370e6c48f04403b526169515e2daa5f866. No historical hashes were relabeled.
`node --test --test-name-pattern='exact-source' evals/test/d1b-product-evidence.test.mjs`
passed 1/1 after promotion. The owned Paper was stopped.

This is recorded/scripted native product-story evidence, not live-model,
deployment, launch, or production scale acceptance. No thresholds or gates changed.
