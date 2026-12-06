# Bounded reference-fixture admission (Part of #43)

This is shared-worker plumbing evidence, NOT capacity, cost, or launch clearance.
The complete isolated 100/300 confirmation remains outstanding. The proposed
300 helpers / 16 physical cores / step p99 <250 ms remains an unapproved STAND-IN.
No AIDE, adapter, reducer, server rule, model or provider was changed.

## Why this slice

The retained [fixture-only profile](fixture-diagnostic/README.md) measured serial
physical reset movement without AIDE: 18 instructions took 8,506.93 ms and reset
movement median was 394.67 ms, already above the 200 ms offered spacing at300/min.
The [prior isolated failed run](reference-budget-stop.md) remains unchanged;
its operator-induced RPC timeout is not spontaneous AIDE failure.

`ops/aide-scale/admission.mjs` pipelines preparation with an independent bounded
width (default8). A reservation covers preparation through final job completion,
with the existing overall cap32. Same-body overlap is rejected before any reset
or owner chat. The original scheduled due timestamp survives both queues; neither
reset nor physical adapter wait is removed from scheduled step latency. Recorded
owner events are selected by identity and unique instruction, not a shared
last-event pointer. AIDE, actual owner chat, wire receipts, world/client views and
operator audit remain on the path.

Setup, each preparation, final verification and teardown retain named stage
start/end/duration/status/deadline rows. Defaults are20min setup/verification,
30s per preparation and30s teardown: fixture safety budgets, NOT performance gates.
They are configurable in the command, recorded in raw output, and must fit inside
an operator's guest/service deadline. Setup stays serial to preserve the existing
unambiguous spawn/body mapping. Timers cannot preempt synchronous Node work;
late-return checks also reject work that finishes after its deadline. On abort,
mutation boundaries check the signal, policy actions are latched off and the
connector disconnected before asynchronous owner cleanup, sockets are closed
without waiting for unbounded cleanup, and partial raw evidence is written. SIGTERM/SIGINT are retained
as operator stops rather than silently attributed to backend failure.

## Commands and actual output

On shared hermes-worker-a4, Node22.23.5, actual pinned AIDE/bwrap and Paper1.21.8,
with an owned `.bounded-paper` world on loopback28665/28675/28680:

```sh
npm --prefix driver ci && npm --prefix evals ci
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon test jar)
export CRAFTMAX_STATE="$PWD/.bounded-paper" MC_PORT=28665 RCON_PORT=28675 ADAPTER_PORT=28680 BIND=127.0.0.1 WHITELIST=false
demo/server.sh up
eval "$(demo/server.sh env)"
AIDE_SCALE_DISPOSABLE_WORLD=yes node ops/aide-scale/run.mjs \
  --harness=../aide-harness --adapter=reference --populations=8 --rounds=1 \
  --period-ms=1000 --preparations=3 --concurrency=6 --out=bounded-smoke.json
node ops/aide-scale/verify-reference.mjs bounded-smoke.json
AIDE_SCALE_DISPOSABLE_WORLD=yes node ops/aide-scale/run.mjs \
  --harness=../aide-harness --adapter=reference --populations=2 --rounds=2 \
  --period-ms=20000 --preparations=2 --out=bounded-rounds.json
node ops/aide-scale/verify-reference.mjs bounded-rounds.json
demo/server.sh down
```

Both current-wire audits PASS with capacity NOT ASSESSED:

| Recording | Completed / zero exits | Actual actions / steps | Peak preparing / active jobs | Setup / verify / teardown ms |
| --- | --- | --- | --- | --- |
| [8-helper burst](bounded-admission-smoke.json.gz) | 8 / 8 | 40 / 48 | 3 / 6 | 3318.822 / 388.512 / 46.257 |
| [2-helper, 2-round persistence](bounded-admission-rounds.json.gz) | 4 / 4 | 20 / 24 | 1 / 2 | 949.563 / 85.276 / 6.478 |

The burst deliberately offers faster than physical stone breaking can complete;
its scheduled step p99 is12423.825ms, not a new runtime verdict. The cgroup is
shared, instance type UNVERIFIED and hourly price null; no cost/capacity inference
may be drawn. Raw commands, topology, source hashes, stage/receipt timestamps and
inclusive process/cgroup samples are retained. Seven source hashes include the
new admission module; older evidence still audits with its original six hashes.

Failure custody was also exercised with the same reference command using
`--populations=2 --rounds=1 --setup-ms=1 --teardown-ms=100`:
exit1, `setup-0 exceeded 1ms fixture deadline`; [raw failed evidence](bounded-admission-timeout.json.gz)
retains setup status failed (128.204ms including synchronous first import) and
failure-teardown complete (0.184ms). This intentional fixture timeout is not an
AIDE capacity failure, and the success auditor rejects it.

Deterministic tests cover bounded preparation/reservations, preserved due times,
same-body exclusion, early failure, abort, late-mutation fences, teardown and
recorded-owner isolation. Current-wire raw audits additionally reject erased
queues, missing admission hash/stages, overbooking and forged timings/status,
including terminal observations outside their verification-stage interval.
Use `AIDE_SCALE_HARNESS=../aide-harness node --test ops/aide-scale/*.test.mjs`.

## Still required

Run the audited100/300 workload on an isolated named/priced16-physical-core host,
with Paper and fixture/backend in a dedicated accounting cgroup. Then record the
design pass/fail and disposition against the explicit stand-in, update launch,
and close #43 only when both remaining acceptance boxes hold. This slice does
not authorize a real gate number or clear either box. No AWS resources were
created for these diagnostics; the owned Paper server was stopped.
