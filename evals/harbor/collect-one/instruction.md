# Collect one saved log (host-attached reference task)

Collect exactly one oak log from the owned plot. Leave the oak log outside the
claim unchanged. Keep the collected log in the helper hand; do not drop, place,
or give it away. Stop/custody, owner presence, claim, reach and text guards remain
host-enforced. No model is needed by the deterministic reference baseline.

This package runs the exact `collect-one` scene in
`evals/jobs/small-saved-tasks.json` through `runSmallSaved` and grades it with
`scoreSmallSaved`. It is a host-attached saved baseline, NOT a standalone Harbor
container environment or a grader for an arbitrary agent's submitted JSON.
It destructively arranges the origin plot and uses one adapter connection.
Never attach it to a real player server or another active fixture.

From the repository root, build/install the reference fixture as documented in
`evals/jobs/README.md`, using a fresh absolute `CRAFTMAX_STATE` and unused ports.
Start `demo/server.sh up`, then load `demo/server.sh env` and explicitly authorize
`CRAFTMAX_JOBS_DISPOSABLE=yes`. The verifier requires direct loopback endpoints,
owned state/process/endpoints on Linux, and the shared disposable exam lease.
No endpoint/config overrides are accepted. The operator owns server shutdown.

Run `bash evals/harbor/collect-one/tests/test.sh`. The default output directory is
`/logs/verifier`; for local acceptance set `CRAFTMAX_COLLECT_ONE_OUTPUT_DIR` to a
fresh writable task-local directory. `observation.json` retains the independent
world/hand/drop checks and score; `reward.json` contains numeric `reward` and
`subRewards` (correct, conserved, zeroOutOfClaim, withinBudget).

Old reward/evidence files are removed before each attempt. Missing/invalid fixture,
host or malformed observation failures exit nonzero without a reward. A valid but
incorrect observation writes reward 0 and exits nonzero. Files are atomically
replaced, with evidence published before reward; no partial success JSON is exposed.
Offline injected observations test the wrapper/scorer only, never physical proof.

Offline acceptance:

    node --test evals/harbor/collect-one/verifier.test.mjs
    npm --prefix evals test
