# Fixed-fixture AIDE measurement: complete receipts, shared-slot backlog (Part of #43)

Measured 2026-12-05 from craftmax `dd3b0b4d0b494752aab73440a9c3e8f7f23e14dc`
(PR #190 fixed stationary owners), clean unmodified AIDE
`c0e0b2830e883209122df6639c81f1424459fea2`, Node22.23.5, real bubblewrap and
Paper1.21.8. Recorded grounding/replies only; no provider/model selected, runtime
tuning, adapter changes, rented machines or incremental rental spend.

## Scope and accounting

Separate fresh disposable Paper worlds, sequential100 then300; actual PlayerOwner
clients, unique claimed helpers, unchanged pure reducer, five real actions/job,
three rounds at60s offered period. Physics-off/view2 stationary fixture is exactly
PR190, not a fake adapter. Eight preparations and32 reservations retain original
due times. All original20min setup/verification,30s preparation and30s teardown
safety bounds remain unchanged. All stages completed; no operator stops.

This is a workload-isolated run on the existing pool-worker slot, NOT an isolated
physical host. No tests/builds or other card workloads ran inside this slot during
the measurement, but its counters also include the mostly idle agent/control
processes. Paper, clients, relay, backend and policy descendants share the slot's
four-CPU-time quota and15032385536-byte limit. Benchmark Node affinity0-3; Paper
retains normal host affinity. Ten active card slots shared the host at start
([host-start.json](host-start.json)); host load and cgroup ancestry remain in raw
files. Resource numbers are inclusive slot measurements, NOT intrinsic AIDE CPU
or memory. No hourly slot price is known: cost/helper-hour stays null, not zero.
No capacity extrapolation to16 physical cores is supported.

## Results (milliseconds unless labelled)

| Metric |100 helpers|300 helpers|
|---|---:|---:|
|Unique mappings / logons / logoffs|100 /100 /100|300 /300 /300|
|Instructions / completed jobs / zero exits|300 /300 /300|900 /900 /900|
|Real action receipts / reducer steps|1500 /1800|4500 /5400|
|Terminal client/server/inventory views|300|900|
|Setup|44059.539|391846.422|
|Workload wall (excludes setup/final verification/cleanup)|192721.698|855751.010|
|Final verification / cleanup|8665.206 /3127.157|167301.231 /22987.767|
|Scheduled step p50 /p99|357.516 /11579.486|1097.379 /625834.498|
|Whole job p50 /p99|13129.039 /14370.052|349385.631 /670209.572|
|Sandbox start p50 /p99|37.661 /75.948|39.353 /101.744|
|Runtime interval p50 /p99|8.796 /1326.727|80.700 /625834.498|
|Pure reducer p50 /p99|0.155 /0.979|0.143 /0.960|
|Inclusive slot CPU ms /average cores|358221.823 /1.859|2145486.742 /2.507|
|Inclusive slot CPU ms/helper|3582.218|7151.622|
|Sampled peak slot memory bytes|6026600448|9509224448|
|Sampled backend-policy-tree RSS bytes|1753096192|1786040320|
|Backend-policy-tree RSS bytes/logical helper|17530961.92|5953467.73|
|Paper cannot-keep-up warnings (whole run)|0|57|

Raw [100](100/result.json.gz) and [300](300/result.json.gz) retain every receipt,
original scheduled time, process sample, source hash and stage. Both unchanged
`verify-reference.mjs` audits PASS: identity/order/schema, actual outcomes,
three-view state, operator audit, zero child exits and recomputed metrics.
[summary.json](summary.json) contains exact numbers; [SHA256SUMS](SHA256SUMS)
covers the archived files. Paper/backend logs and explicit shutdown receipts are
alongside raw results. Owned Paper PIDs966133 and995485 were stopped; no server
was left running. No world/token/config files are committed.

## Interpretation and open acceptance

The fixed fixture removes the earlier setup blocker: both complete populations
now have real AIDE/reference receipt custody. At300 the offered three-minute
schedule drains over855.751s, so this whole shared-slot workload does NOT sustain
the offered rate. The first interval retains preparation/admission backlog;
`runtimeStepMs` does not isolate the backend. Bare-hand stone break wait remains
in physical end-to-end latency. Sandbox start and reducer timings are diagnostics,
not replacements for scheduled step latency. These observations neither prove an
intrinsic AIDE limit nor show that Wasm would fix Paper/fixture contention.

300 helpers /16 physical cores /step p99<250ms is an UNAPPROVED STAND-IN, never
a gate. These measured scheduled p99 values exceed250ms on this four-CPU-time
shared slot; that is NOT a16-physical-core verdict. The isolated-host100/300
capacity audit, design.md stated-bar/next-step verdict and launch.md row remain
OPEN. Status stays in-progress; this leaf does not close#43. Hardware beyond the
existing slot was not acquired or assumed available.

## Reproduce

Install/build dependencies and pinned clean sibling AIDE per
[ops README](../../../../ops/aide-scale/README.md); verify real bwrap first.
[reproduce.sh](reproduce.sh) preserves the actual invocation below, creates fresh
worlds and attempts cleanup of each owned server even on failure. After the recorded
runs, cold review hardened this wrapper to propagate benchmark/audit/cleanup failures
and refuse the next population after a shutdown failure; six stubbed shell-flow tests
cover this hardening, without relabelling the original successful measurement logs.
Supply unused external state:

```sh
bash docs/evidence/aide-scale/fixed-fixture-measurement/reproduce.sh "$PWD/../fresh-measurement"
# Per population, with owned Paper up and env loaded:
AIDE_SCALE_DISPOSABLE_WORLD=yes taskset -c 0-3 node --max-old-space-size=7168 \
  ops/aide-scale/run.mjs --adapter=reference --harness=../aide-harness \
  --populations=100 --rounds=3 --period-ms=60000 --setup-ms=1200000 \
  --preparation-ms=30000 --teardown-ms=30000 \
  --instance-type=existing-shared-pool-worker-slot-4cpu-quota \
  --work=/absolute/owned/100 --out=/absolute/owned/100/result.json
# Repeat with300 on a fresh world; no hourly price argument.
node ops/aide-scale/verify-reference.mjs /absolute/owned/100/result.json
node ops/aide-scale/verify-reference.mjs /absolute/owned/300/result.json
node --test ops/aide-scale/fixed-fixture-evidence.test.mjs
```

Required invariant: authentic clients/actions, bijective owner/body identities,
full receipt/exit/state custody, unchanged deadlines and honest accounting scope.
Suggested mechanism: fresh sequential worlds, stationary fixture and existing
slot. A dedicated physical host is required only for a physical-host capacity
claim; this report makes none.
