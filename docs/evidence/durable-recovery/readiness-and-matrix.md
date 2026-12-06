# Readiness repair and completed historical-source matrix

Part of #56; not final acceptance or final-head review approval.

Source ae2c2ccb6d09fb3517a6f056702fed4fd446f5ef changes only launcher readiness
and its regression tests relative to 063736d3; the durable runtime, worker,
endpoint and physical harness are byte-identical to f24cac16.

The historical failure log shows stopping during plugin enable before its enabled
line. A deterministic fake-JAVA test with actual loopback listeners reproduced the
premature adapter-load failure when MC/RCON precede the enabled log. The launcher
now waits for all three ports AND that log under one 240-second deadline and
checks child liveness every iteration. The reason the original historical port
condition preceded its logged RCON startup is NOT established; no false-positive
socket probe was reproduced. This repair does not pretend to establish it.

Original launcher: 2 pass / 2 fail in the initial four-case regression. Patched
launcher: five readiness cases pass; delayed log, delayed endpoint and early exit
with missing log/RCON/endpoint. Full driver suite then 963/963 pass. Adapter's
first run454 tests had one failure in unrelated TokenFileTest's live mesh expiry
assertion; an unmodified rerun passed454 with zero failures/errors/skips. Doctor
with probes/quiz passed98. No assertions were waived.

## Physical union

[matrix-ae2c2ccb/coverage-union.json](matrix-ae2c2ccb/coverage-union.json) enumerates
540/540 successful per-trial diagnostics: nine families x three faults x twenty.
It unions the prior f24 source capture (373) with all167 previously missing
trials, each on a fresh baseline using ae2's repaired launcher. SHA256 and TAP
command summaries are retained for every input, with precise source provenance.
All ten new bounded commands completed successfully. Old partial/failed commands
remain retained and are NOT retroactively relabelled whole-command passes.

New ranges (zero-based START,COUNT), command for each:

    CRAFTMAX_DURABLE_RECOVERY_PAPER=1 CRAFTMAX_RECOVERY_FAMILY=<family> CRAFTMAX_RECOVERY_FAULT=<fault> CRAFTMAX_RECOVERY_START=<start> CRAFTMAX_RECOVERY_COUNT=<count> node --test evals/jobs/durable-resume-paper.test.mjs

- haul restart8,12; mine restart7,13; come restart0,20; give restart0,20.
- move-block SIGKILL18,2; collect/come/follow/wait/give SIGKILL0,20 each.

Raw files and five batch logs live in matrix-ae2c2ccb. Each diagnostic is emitted
only after actual SIGKILL, fresh disk reopen, no uncertain-ID replay, equivalent
baseline world and independent owner/RCON stock/block/hand proof. Drop/restart
also kill the host (combined faults). Mine/collect use one positively visible
cell; give remains unsupported/no-effect. Follow proves bounded renewal, not a
finite task. No300-helper/production custody/live-inference claim is made.

## Subsequent independent review: REQUEST CHANGES on ae2c2ccb

Cold reviewer sa-0-5538658d independently reproduced two P2 findings: a terminal
remaining-family reconnect consumed the context's forced route session, blocking
fresh admission; and a checkpointed replacement awaiting its stop disappeared on
restart. Its actual child SIGKILL proved the latter. This review is NOT approval.

The repair gives each trusted haul/resume context its own host-generated admission
epoch. Queued replacement route loss now persists explicit cancelledIntent
(jobId/stopped/safety reason), keeps the ID consumed and requires a new instruction
rather than silently running an unstarted successor. New tests exercise terminal
reconnect/fresh admission plus actual SIGKILL at replacement publication and stop
delivery:3/3 pass. Full source gates and new exact-head cold review still required.
Census initially rejected the changed AST and new fixture as expected; only the
runtime identity and fixture-only module are updated, with the runtime remaining
product-unreachable legacy-callback. No production importer was added.

A post-review one-trial SIGKILL smoke completed all nine families:27/27 Node tests,
zero failures/cancels/skips, source ba3b9a1f. It is separate from the historical540-trial
union. Later drop/restart smoke batches were stopped for worker budget; their raw
partial TAP is retained but they are NOT whole-command passes. Its directory is
smoke-post-review; do not mistake a smoke for a full new-source matrix.
Full current-source gates: guarded minds983/983 (476730.686408ms), driver963/963
(166238.625216ms), adapter454JUnit/26XML zero failures/errors/skips, doctor98.
See source-ba3-gates.json. Final independent exact-head approval is still missing.
All five owned Paper states were stopped and all fifteen ports verified closed.
An early smoke wrapper was stopped before changing any prior
matrix input (all original SHA256 verified); it produced no retained trial capture
and contributes nothing to the union.
