# Flightdeck retirement: D1b source requalification

Required invariant: retain actual public CLI execution output with the complete
unchanged source manifest; never refresh hashes alone or relabel old captures.

At integrated source `9b049890` on 2026-12-15, the adapter jar was built and the
following commands ran serially against an owned disposable loopback Paper
26.4-53 + ViaProxy 3.5.0 fixture, with `CRAFTMAX_FILL_AREA=true` and ports
29665/29666/29675/29680:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six exited 0 with empty stderr. Elapsed seconds, in command order:
167.248, 164.184, 13.563, 12.968, 2.911, 2.653. The 794-file SHA256 manifest
was recorded before execution and verified unchanged after every invocation.
The canonical JSONL contains actual stdout; the preceding capture is retained
unchanged in Git at `cd72173b:docs/evidence/reply-filter/d1b-product-stories.jsonl`
and independently checked against that historical source in the test suite.

Targeted current-source and historical-retention evidence tests pass 2/2,
including `checkStoryExecution` for all six current rows. The full local
historical suite could not pass because this single-branch clone lacks some
old unmerged commit objects (70 pass, 36 missing-object failures); CI fetches
all refs for historical validation. No throughput or safety threshold changed.
The owned server and bridge were stopped after capture.

This is scripted Paper product-path evidence, not live inference, autonomous
Coglet scheduling, acoustic quality, or downstream train readiness.
