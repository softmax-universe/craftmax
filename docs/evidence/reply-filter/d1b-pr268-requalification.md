# PR268 current-source D1b requalification

## Scan-support repair requalification (a35a87fa)

After the BlockWorld scan-support correction, six new real public CLI runs
replaced the canonical captures; no source hash was relabelled. Same commands,
fresh owned loopback Paper1.21.8 fixture, newly built adapter/protection jars,
and CRAFTMAX_FILL_AREA=true. All six exited0 with empty stderr, passed
checkStoryExecution, and retained identical complete709-file manifests before
and after execution. Serial elapsed milliseconds:165821,163333,13034,12716,
2435,2601. OWN05 at150ms added RTT measured minor required145.2686 and
optional223.6849 blocks/min; adult required144.8230 and optional222.4200.
Original120/150 floors remain unchanged. The prior captures remain in Git at
a35a87fa:docs/evidence/reply-filter/d1b-product-stories.jsonl.

Initial capture attempt failed before story execution because minds lacked
ajv; original failed output retained in the worker checkpoint, not substituted
for successful evidence. Installed the locked minds dependencies, restarted
the owned fixture and ran all six again. The fixture was stopped afterward.
The exact-source D1b regression fails on the old canonical records and passes
on these new executions. Full historical D1b attempt exceeded45s; not a pass.
Focused synthesis/Factory acceptance:32/32 in1630.91577ms; doctor153PASS.
No physical384-score CI or merge acceptance is claimed by these six stories.

## Earlier requalification (67dc9081)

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
