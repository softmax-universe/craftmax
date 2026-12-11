# Gateway-episode integration: current-source D1b requalification

Main `b356ade9` (#337) changed `spec/v0.1/log/record.json`, which is in the D1b
source manifest. The current-source D1b evidence test correctly rejected the
previous recording's source identity (`evals-unit` failure on main).

Required invariant: canonical D1b rows must contain real successful public CLI
outputs bound to the complete current source manifest; never refresh hashes alone
or relabel historical executions.

On 2026-12-11 the adapter was built from `b356ade9` with Java 21 (`./gradlew jar`)
and the following public commands ran serially on an owned disposable loopback
Paper 1.21.8 server (ports 29665/29675/29680) with `CRAFTMAX_FILL_AREA=true`:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six exited 0 with empty stderr. Elapsed milliseconds in command order:
160815, 161895, 12115, 12319, 1807, 2305. All 714 source-manifest paths were
hashed before execution and verified unchanged after every invocation.
`d1b-product-stories.jsonl` retains the actual outputs; its previous bytes remain
unchanged in Git at `b356ade9:docs/evidence/reply-filter/d1b-product-stories.jsonl`.
The owned server was stopped afterward. No source behavior, assertion, RTT,
throughput threshold or safety gate changed. This is bounded scripted product-story
qualification on native Paper, not live-model accuracy or production acceptance.
