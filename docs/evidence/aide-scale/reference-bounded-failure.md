# Bounded real-reference run: 100 completes, 300 preparation times out (Part of #43)

2026-12-04. This is retained failed evidence, not a complete 300-helper capacity
result, not an intrinsic AIDE-limit claim, and not launch clearance. Both remaining
idea acceptance boxes stay open. The original failure and all incomplete work are
preserved; no timings, stage budgets or outcomes were rewritten to obtain a pass.

## Host, source and reproduction

Measured Craftmax `6ede52fe7d3a35e5f8265b10ada7f7a130da6f23` (landed #158),
unmodified AIDE `c0e0b2830e883209122df6639c81f1424459fea2`, Node22.23.5,
Paper1.21.8, working bubblewrap, actual PlayerOwner clients and actual claimed
bodies. All seven raw source hashes independently match the measured Craftmax
revision, including its exact core reducer. Subsequent main added typed mine
routing to the core; this recording does not pretend to measure that later tree.
No provider/model, AIDE tuning, adapter or server-rule changes.

[Instance/pricing/cleanup receipt](reference-bounded-instance.json): isolated
EC2 c7i.8xlarge, 16 physical cores and SMT off (16 available logical CPUs), no
instance profile or other card slots. Paper, clients, fixture, backend and policy
children share one dedicated accounting service, with no CPU quota. Paper's
operator wrapper supplies `--max-players 400` and Xmx16G; a status ping read back
100 online/max400. The default generated properties still say max20.

After the dependency/install steps in [the runbook](../../../ops/aide-scale/README.md),
start Paper and the workload in the same isolated accounting service. The Java
wrapper must call the resolved real JDK binary, never recursively resolve JAVA:

```sh
# /absolute/real/jdk/bin/java is the value resolved by demo/jdk.sh before wrapping.
# Operator wrapper: exec /absolute/real/jdk/bin/java "$@" --max-players 400
export JAVA=/absolute/path/to/operator-java-wrapper PAPER_XMX=16G
export CRAFTMAX_STATE=/absolute/disposable/world
export AIDE_SCALE_DISPOSABLE_WORLD=yes
# demo/server.sh up; eval "$(demo/server.sh env)" inside the accounting service
node ops/aide-scale/run.mjs --adapter=reference --harness=../aide-harness \
  --populations=100,300 --rounds=3 --period-ms=60000 \
  --instance-type=c7i.8xlarge-SMT-off --hourly-usd=1.428 \
  --out=reference-bounded-result.json
node ops/aide-scale/verify-reference.mjs reference-bounded-result.json
```

Default fixture safety bounds were retained: preparation width8, total
reservations32, setup/verification1200000ms, preparation30000ms, teardown30000ms.
These are execution safety bounds, not owner-approved performance gates.
The $1.428/hour rate is the existing same-day public-list assumption, not a new
invoice or Pricing API response. Per-helper cost is provisioned compute only;
model, storage, network and operational overhead are excluded.

## Exact outcome

[Original raw JSON gzip](reference-bounded-failure.json.gz), uncompressed SHA256
`97ca7f788eb7ff74ed95678f2754864c68558cacb81e00b95863d127f7faab41`.
[Service journal](reference-bounded-service.log.gz) and
[Paper log](reference-bounded-paper.log.gz) retain the observed execution.

The service exited1. Original error:
`Error: prepare-r1-58-0 exceeded 30000ms fixture deadline`.
That stage lasted30084.071ms. There is no operatorStop field: this was the
fixture's own preparation deadline, not an operator SIGTERM or spontaneous
backend-death proof. Failure teardown reports `Error: reference fixture stopped`;
all400 player joins across both populations subsequently logged out, and the
owned Paper process was stopped before instance teardown. No workload survived.

| Case | Completed job envelopes | Actual receipts | Reducer steps in completed case | Setup / verify / teardown ms |
| --- | --- | --- | --- | --- |
|100|300 / expected300; collector verified300 zero exits|1500|1800|46067.289 / 7475.900 / 1454.909|
|300|54 / expected900; no completed population summary|281;59 owner instructions|not a complete sample|1194862.339 / not reached / failure teardown585.080|

All300 owners/bodies were mapped before the second workload began. The raw file
contains354 completion envelopes overall and four unfinished admitted jobs
(`r1:h_54` through `r1:h_57`). Its300-case views/audit arrays are empty because
terminal verification was never reached. Do not silently exclude the missing
846 planned completions or convert this into a successful two-population run.

The100-case collector reports wall192604.228ms, scheduled step p50/p99373.426 /
11523.864ms, full-job p50/p9913003.948 / 13607.636ms and sandbox-start
p50/p9927.508 / 32.328ms. Its adapter-wait-subtracted runtime-step p99 is1123.518ms;
this still includes admission/preparation/start costs and is not a replacement
for the stated step metric. The first-case1500 receipt/operator result pairs
match exactly. Those checks are not a whole-file success-auditor PASS.

The100 workload window charged371052.825ms cgroup CPU (1.9265 average cores),
6095523840bytes sampled peak cgroup memory and1706057728bytes peak policy-tree
RSS. The latter excludes Paper/owner clients and sums shared pages; it is not
intrinsic per-mind memory. Whole-service MemoryPeak was13213073408bytes and
CPUUsageNSec4577684595000, including setup and failure/cleanup. None supplies a
300-helper steady-state CPU, memory or cost verdict. The100 provisioned-compute
assumption is0.01428USD/helper-hour, not achieved production cost.

The preparation timeout is consistent with a loaded reference fixture, but its
root cause is not established. Live setup observations showed the fixture Node
process at95.7%CPU versus0.3% for the backend and139% for Paper, before the300
policy workload; these are one live observation, not a causal CPU profile.
Paper eventually logged tick-lag warnings. Do not claim Wasm would remove
client/state/scene-preparation overhead.

## Auditing and next step

```sh
node ops/aide-scale/verify-reference.mjs \
  docs/evidence/aide-scale/reference-bounded-failure.json.gz
# Expected nonzero: actual status 'failed', expected 'complete'.
AIDE_SCALE_HARNESS=../aide-harness node --test ops/aide-scale/*.test.mjs
```

The new regression pins the failed state, counts, deadline and refusal by the
success auditor. A complete audited100/300 run is still required before writing
the final design PASS/FAIL/disposition and checking launch's measurement row.
The300-helper/16-physical-core/step-p99<250ms bar remains an unapproved STAND-IN.
Profile the300-owner fixture's state/scene-preparation path before another
rental; preserve original due times and actual three-view evidence. Do not just
raise the performance bar, choose a model, tune AIDE or relabel reducer CPU.

After verified raw transfer, the instance read back terminated; its root volume
and temporary security group both read back NotFound at22:44:39.958602Z. No
resources remain from this rental. The conservative launch-to-verified-cleanup
compute estimate is$0.7481 at the assumed rate, excluding storage/network and not
an invoice.
