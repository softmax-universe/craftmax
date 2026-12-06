# Durable recovery evidence

## Latest current-runtime capture

[Current-runtime540/540 physical union and integration](recapture-final/README.md)
retains every successful zero-based trial, source/fixture hashes, raw TAP, command
outcomes, local gates, negative controls and previous-failure provenance. Verify
with `python3 docs/evidence/durable-recovery/recapture-final/verify.py --complete`.
This is scoped callback-host evidence, not production/scale acceptance; all three
original #56 boxes remain open. Final exact-head review/CI are separate gates.

Everything below is historical development evidence, not the latest status.

[Readiness repair and completed historical-source matrix](readiness-and-matrix.md)
records the later540/540 trial union with source/hash provenance and the subsequent
independent review's two fixes. That union is not a full new-source matrix after
the admission/cancellation repair, nor an exact-final-head approval.

## Source f24cac16 partial matrix (not acceptance)

[Source review and failures](source-review.md) records the successful-stop wake
repair and coverage-oriented cut sampler. Guarded minds980/980, driver958/958,
adapter454JUnit and doctor98 passed on that source; independent code correctness
approved exact f24cac1647d3476f2e292b5c099710f7a0c2869b. This is not final PR approval
after subsequent evidence changes or complete physical acceptance.

Raw per-family/fault TAP, source hashes and loop logs are retained in
[matrix-f24cac16](matrix-f24cac16/coverage.json). Programmatic aggregation found
373 successful fault-trial diagnostics of540 required, not a complete matrix.
The JSON explicitly lists every missing zero-based trial. Some batches were
terminated for worker budget and lack a complete TAP summary; they are not
whole-command passes. All nine drop batches completed twenty trials. Restart
build/move-block/collect/follow/wait completed twenty each. SIGKILL build/haul/mine
completed twenty each; move-block retained eighteen. Mine restart retained seven.

Haul restart failed at trial9 (zero-based8): `demo/server.sh up` reported that
Paper started but the adapter did not load. The retained startup log shows the
shutdown beginning during plugin enable and the adapter enabled line later;
the exact readiness race/root cause still requires diagnosis. Subsequent dead-port
failures are retained, not passes. Restart haul retains only its first eight
successful trials. Do not hide the failed batch with an aggregate positive count.

Commands: owned loopback Paper environment; set
`CRAFTMAX_DURABLE_RECOVERY_PAPER=1`, select each `CRAFTMAX_RECOVERY_FAMILY`, and
`CRAFTMAX_RECOVERY_FAULT=drop|sigkill|server-restart`, then run
`node --test evals/jobs/durable-resume-paper.test.mjs`. Default count20; the partial
mine restart invocation used count10 before termination. Five isolated disposable
servers were stopped and all fifteen ports39565/75/80 through39965/75/80 verified
closed. No process/server is intended to survive the worker run.

Original acceptance boxes remain unchecked. The separately assigned scale card
was archived by David during this run; that action is not a300-helper pass.

## Historical one-trial smoke

Part of #56. Source commit: `66ba67cfd6f805c4091fe9bb62175eb8521aafa9`.

Command (owned loopback Paper environment loaded):

    CRAFTMAX_DURABLE_RECOVERY_PAPER=1 CRAFTMAX_RECOVERY_COUNT=1 node --test evals/jobs/durable-resume-paper.test.mjs

Raw current-source output: [smoke.tap](smoke.tap), 45 Node tests passed, zero failed/skipped. Nine uninterrupted cases plus one actual interruption for each of three fault kinds per family. This is a ONE-TRIAL SMOKE, not twenty trials per fault and not full acceptance. Drop and server-restart cases also SIGKILL/replace the host process. Mine/collect use one positively visible cell; build eight cells; haul65 items with five preexisting destination items. No scale or production custody proof.

Other actual current-source gates: guarded minds979/979, driver958/958, adapter454 JUnit with zero failures/errors/skips (26 XML files; BUILD SUCCESSFUL2m18s), doctor --run-probes --quiz98. No independent exact-head cold approval or hosted-CI completion yet.

Preserved development failures: initial driver957/958 rejected the three new unreviewed census modules; explicitly inventoried only those modules and kept callback host product-unreachable. Initial minds975/977 exposed missing state-driven settled outcomes; fixed and reran979/979 after two additional async-stop negatives. Initial physical smoke15/45 exposed invalid fixture chest SNBT, occluded multi-cell initial mine basis, non-normalized owner coordinates and waiting for an unsolicited stationary state. Asserted actual fixture inventory seeding, used an explicitly single-visible-cell physical precursor (not a broad mine proof), floored authenticated owner coordinates and triggered a fresh ordinary query. Earlier one-trial smoke45/45 was development evidence; the retained smoke.tap is the final frozen-source rerun. An overlapping superseded minds run was terminated and not counted as a pass. No failing assertion or gate was waived.
