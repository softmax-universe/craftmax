# PR268 current-source D1b requalification

Required invariant: six actual public product-story executions, stable complete
source manifests, original stdout, empty stderr and successful exits. No old
execution is relabelled and no hash-only refresh is permitted.

Source 67dc9081accd9ce741266a18da5e347cf17513e2 built the adapter and protection
fixture jars using Java21/Gradle. A fresh owned loopback Paper1.21.8 fixture on
29665/29675/29680 enabled CRAFTMAX_FILL_AREA=true. Serial public commands:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six exited0 with empty stderr, passed checkStoryExecution and retained the
same complete703-file SHA256 manifest before/after execution. Actual outputs
replace d1b-product-stories.jsonl; previous records remain unchanged in Git at
67dc9081:docs/evidence/reply-filter/d1b-product-stories.jsonl.

Elapsed milliseconds in command order:165949,163899,12981,12521,2269,2278.
OWN05 at150ms added RTT: minor required144.0737/optional224.2314 blocks/min;
adult required144.4991/optional224.2313. Existing120/150 floors unchanged.

Capture-wrapper failures retained: initial wrapper rejected URL-valued chdir
before executing a CLI. The first minor CLI then completed successfully, but
wrapper validation rejected an omitted error:null field. Its original stdout,
exit0 and source manifest were retained and independently validated; only the
absent successful-subprocess error field was normalized to null. No CLI output
or source hash was reconstructed. Remaining five invocations used corrected
capture code. The canonical current-source test now passes. Full historical
D1b tests initially failed because this single-branch clone lacked historical
commit objects, not because of product outputs.

Fast synthesis/verification/store, ticket/Face and retry-bound tests:31/31 in
1271.889974ms. Doctor151 passes after moving downloaded JDK cache outside the
source tree (its vendor headers caused an initial local size-ratchet failure).
Scope is real scripted product/Paper qualification, not live-model synthesis
accuracy or clearance of the separately failing regression-gate-physical check.
Exact-head independent review and all genuine required CI remain mandatory.
