# Load evidence — partial #80, not launch clearance

Command: `node ops/load/capture.mjs` (Node22.23.5; effective parallelism4).
Reads the landed #100/#218 fixtures and #245 shim scope. No model/provider was
selected or invoked. No AIDE/Paper runtime capacity is measured here.

[Raw manifest](wire-baseline/manifest.json) retains exact per-size commands,
exit codes, capture time, dirty source disclosure, source hashes and JSON hashes.
All three are fresh subprocesses, five rounds on three loopback fake adapters.
The primary original acceptance boxes remain UNCHECKED.

| Synthetic helpers | Completed/expected stop-probe receipts | Owner events received | Failed probes | Wall ms | CPU user/system ms | FDs before/during/after |
| --- | --- | --- | --- | --- | --- | --- |
| [300](wire-baseline/fleet-300.json) |1500/1500 |1500 |0 |10346.400425 |1015.923/86.222 |22/31/22 |
| [1000](wire-baseline/fleet-1000.json) |5000/5000 |5000 |0 |24034.397674 |2321.407/225.588 |22/31/22 |
| [3000](wire-baseline/fleet-3000.json) |15000/15000 |15000 |0 |63315.70218 |4952.383/606.236 |22/31/22 |

These are wire receipts, NOT completed menu/chat jobs or physically halted bodies.
The count equals the identity-checked routed population at final verification;
ready routes alone do not qualify. The negative controls fail on a rejected
population or one failed helper. Eight harness tests pass, including bounded
retention, socket cleanup, argument validation and unsupported-soak rejection.
The initial test run was6pass/1fail: a privacy regex incorrectly matched `p_a`
in `stop_ack`; the corrected full8-hex identity pattern passes7/7. The eighth test verifies
raw capture hashes/counts and overwrite refusal. The first combined `npm --prefix
ops test` run was141pass/2fail/4skip: two CLI tests used repo-relative subprocess
paths under npm's ops cwd. Import-relative paths fix both; final147tests,143pass,
0fail,4existing gated backend/Paper skips. The fixture
itself had already completed45/45 in that failed assertion run.

Memory DOES increase over these short samples. At3000, RSS goes from96886784
before setup to117530624 after setup and139096064 after cleanup. At1000 the
respective values are96313344/98467840/120197120; at300 they are
96329728/98095104/98533376. These are point samples, NOT measured peaks or a
no-growth conclusion. No GC/warmup trend analysis,24-hour run or wire-log growth
measurement is supplied. Constant sampled FDs only establish bounded descriptors
for these short runs. All source hashes in the manifest can be rechecked against
the retained input revisions; source edits require a new capture, not a relabel.

## Gate coverage (unavailable is not passing)

| Gate | What this capture establishes |
| --- | --- |
| Jobs finish | Unknown: fixed transport probes, no menu/chat job execution |
| Helpers don't get stuck | Unknown: no physical tasks or mind escalations |
| Stop is fast | Scripted receipt latency exported; no owner-to-body-halt measure |
| Replies are fast | Unknown: heard events received but no replies sent |
| Villagers answer | Unknown: no villager/click/fallback workload |
| Work rate | Unknown: no block mutations or physical work cohort |
| Lines are safe | Unknown: no output lines; separate red-team suite not rerun here |
| Cost | Unknown: no billing or active-owner-day producer; never infer zero cost |
| Scale |300/1000/3000 fake helper routes and all fixed probe receipts, not AIDE/Paper capacity |
| Recovery | Not run; no approved recovery gate is supplied |

The idea's300/1000/3000 sizes are STAND-IN profiles; no new gate number is set.
`T-LOAD-fleet` remains not-proven, `T-SOAK-24h` and `T-LOAD-recovery` not-run in
EVERY JSON report. No box may be ticked from these short captures.

[Reproduction, invariants and remaining campaign](../../../ops/load/README.md).
