# Final preflight integration: current-source D1b requalification

Required invariant: retain successful public CLI outputs and complete matching
source manifests; never refresh hashes alone or relabel historical executions.

On 2026-12-11, source `797cb0056bc819c161420b3325584ca542deadd1`
(including main `7b03e88967006cb95dff7ef35bb46db0381dc730`) was built and
run on an owned disposable loopback Paper 1.21.8 server with
`CRAFTMAX_FILL_AREA=true`. The following public commands ran serially:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six exited 0 with empty stderr and passed `checkStoryExecution`. Elapsed
milliseconds in command order: 164755, 165040, 12238, 12550, 2160, 2144.
All 714 source-manifest paths were hashed before execution and verified
unchanged after every invocation. Canonical `d1b-product-stories.jsonl` contains
the actual outputs; its previous bytes remain unchanged in Git at
`797cb0056bc819c161420b3325584ca542deadd1:docs/evidence/reply-filter/d1b-product-stories.jsonl`.
The previous preflight requalification document describes historical executions,
not the current canonical rows. No failed prefix was promoted.

`node --test evals/test/d1b-product-evidence.test.mjs` passed all 23 tests after
promotion. The owned server was stopped. No source behavior, assertions, RTT,
throughput threshold, conservation requirement or reply safety gate changed.
This is bounded scripted/recorded product-story qualification on native Paper,
not live-model accuracy, deployment or launch acceptance.
