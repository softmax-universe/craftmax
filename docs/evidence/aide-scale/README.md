# AIDE backend scale — recorded-adapter evidence (Part of #43)

Historical archive: CraftMax now uses the native Coglet runtime exclusively.
The legacy `ops/aide-scale/` harness and relay gateway have been removed.
Commands and source links below describe the original captures, not runnable
current-source checks or native runtime launch gates. Retained because design,
launch and idea records cite these measurements.

2026-12-04 · Backend-only result: PASS against the proposed STAND-IN workload;
full AIDE scale/launch gate: NOT YET VALIDATED. The 100/300 real-reference-adapter
confirmation remains. A [two-helper real AIDE + Paper bridge smoke](reference-smoke.md) now proves the benchmark plumbing only. No provider/model was selected or called.

## Measured result

| Helpers | Jobs / zero exits | Step p50 / p99 ms | Job p50 / p99 ms | Start p50 / p99 ms | CPU cores (whole cgroup) | Peak tree RSS MiB | Peak cgroup charge MiB | Compute $/helper-hour |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | 300 / 300 | 1.82 / 56.54 | 66.57 / 70.29 | 26.26 / 30.04 | 0.207 | 230.58 | 138.33 | 0.014280 |
| 300 | 900 / 900 | 1.72 / 54.35 | 64.10 / 68.18 | 24.73 / 28.83 | 0.579 | 254.78 | 160.70 | 0.004760 |
| 1,000 | 3,000 / 3,000 | 1.88 / 53.95 | 65.34 / 69.17 | 24.76 / 28.88 | 1.913 | 335.13 | 229.95 | 0.001428 |

Each population ran three uncompressed minutes, one staggered instruction/helper/
minute: 4,200/4,200 jobs and zero-exit policy runs, 21,000 actions and 25,200 reducer
events in total. The 300-helper step p99 was 54.35 ms versus the
STAND-IN 250 ms limit on 16 physical cores. Even its entire six-event job p99 was
68.18 ms. These are real AIDE routes, bubblewrap children and the actual pure
mind, not the parent owner-only fake's timing. The largest tested logical
population is 1,000; this is not a measured saturation limit.

Backend startup to relay binding: 701.41 ms, excluding fixture preparation,
package download and host boot. Peak admitted jobs across the run: 2 (cap 32).
Files/caches were warm from smoke and an earlier instrumentation run. The first
sweep creates helper memory; subsequent sweeps reuse it. Raw data keeps all
samples, including cold helper startup and queue delay.

## Machine, accounting and cost

Isolated EC2 c7i.8xlarge, us-west-2, Xeon Platinum 8488C, 64 GiB nominal memory;
`CoreCount=16,ThreadsPerCore=1` explicitly disables SMT. Actual topology and Node
available parallelism both report 16. This is not a normal 16-vCPU/8-core host.
Dedicated system service, no CPU quota at any ancestor, no other active card
slots, no IAM instance profile. [Instance/pricing/teardown receipt](instance.json).
The initial 1-minute load average includes the previous sequential benchmark's
history; the previous service was inactive before this one started. Every
process sample preserves contemporaneous load averages.

CPU includes the full fixture/backend/bwrap/policy cgroup; helper CPU is its total
CPU divided by logical population over each approximately three-minute window,
not CPU for a resident Pi agent. Per-helper RSS is inclusive sampled tree RSS /
population, not intrinsic per-mind allocation. RSS sums double-count shared pages;
cgroup charges follow kernel ownership and may exclude shared pages already
charged outside this service. 200 ms sampling can miss short memory/process
peaks. `backendWaitedCpuMs` is diagnostic only and undercounts bwrap descendants.
The raw per-process resource usage and total cgroup samples are retained.

Compute rate: $1.428/hour for the full c7i.8xlarge even with SMT disabled. The
$/helper-hour column excludes model inference, Paper, storage, networking,
discounts and operating overhead. Three public price-list sources are recorded
in instance.json; the readonly AWS Pricing API denied GetProducts, so no wider
permission was requested. This is not an invoice or launch cost model.

The host was terminated after verified evidence transfer; its root volume and
disposable security group both read back NotFound at 12:11:00Z. Conservative
launch-to-verified-cleanup compute estimate: $0.5994; estimated total
under $2, within the existing $20 envelope. No continuing rental.

## Reproduce and audit

Full host/setup/workload command and metric definitions:
[ops/aide-scale/README.md](../../../ops/aide-scale/README.md). Pinned upstream
AIDE: `c0e0b2830e883209122df6639c81f1424459fea2`. Measured Craftmax reducer SHA-256:
`eacc8525c10433d11a26596cca302966bed583ffbaa4e7ede6276ce27e895467`. All measured source hashes
match the historical source in PR #110 (reviewed head `438cb7c57f228ca6862674e8631e2fb8ac4bee86`); the backend and sandbox themselves are unmodified.
Only fixture agent configuration and preprovisioned policy state differ from
stock setup. Policy registration/publishing are not timed.

```sh
node ops/aide-scale/verify.mjs docs/evidence/aide-scale/recorded-16core.json.gz
AIDE_SCALE_HARNESS=../aide-harness node --test ops/aide-scale/*.test.mjs
```

Actual output: `PASS (wire-level fixture only; not the full launch gate)`;
`jobs=4200`, `actions=21000`, `steps=25200`, `backendOnlyPass=true`.
Tests: 10 passed, 0 failed, 0 skipped with the pinned real backend present; this
includes SIGKILL after successful jobs, which must invalidate the whole run.
Without that opt-in backend, CI explicitly skips those two integration tests and
runs eight contract/evidence tests. Truncated jobs and forged percentiles are
negative regression cases.

The audit derives job/queue/start latency from the retained timestamps and CPU /
memory totals from the 2,707 resource samples. This recording did not retain
separate action-receipt timestamps: its six step intervals are collector-attested,
not independently reconstructible. The stand-in pass therefore uses the stronger,
timestamp-derived whole-job p99 (68.18 ms), an upper bound for each nonnegative
step interval, rather than trusting a potentially forged step split. A future
recording should retain each action timestamp explicitly. Tests reject coherent
duration/aggregate forgery, fake CPU/memory totals, and missing/non-monotonic
counters. No raw measurements were changed to repair the auditor.
CPU-rate wall time must also match the observed sample window, allowing at most
one second for post-sample memory validation/summary bookkeeping (observed 4–31
ms). A paired inflated-wall/deflated-CPU-rate regression prevents understating
utilization while preserving the original counters. This is an evidence-integrity
allowance, not a new launch-performance gate.

[Raw gzip](recorded-16core.json.gz) contains every action/result receipt, timestamp,
step sample, source hash, topology and process/cgroup sample. [Summary](summary.json)
is a projection for reading, not a second measurement.

Raw SHA-256: `910ee25b2e584e25210e61ee2736f8907bc34eb5585b5e9e63dac610f4032c13`.
Gzip SHA-256: `062e294d548bbc78880d5c54b91094045b2558915fe9fb91d146f29cd1ee0897`.

## Limits and remaining acceptance

All three sizes use a recorded AIDE surface adapter carrying normalized `mc.*`
actions; no Minecraft clients, real physics, claims, moderation, break time,
network faults or model time. The real shared scripted owners emit `mc.heard`,
then constant authored grounding starts a move-block job. The relay checks the
five recorded actions/results; it is not the stock Docker hosting relay or the host server
wire conformance. Logical memories are files; a fresh sandbox process runs each
instruction, not one resident Pi per helper. The benchmark host is not the
production bounded-memory/outbox implementation or connector/shim.

Results under this scope are committed and reproducible. The idea remains
in-progress, design's full pass/fail box and launch's done box remain unchecked.
Next: 100/300 confirmation against the actual reference adapter using landed
capabilities, then the full stated-bar verdict. Keep stand-in numbers until David
sets real gates. A confirmed pass permits AIDE shim work subject to other gates;
a confirmed failure goes to David/Repo Manager and moves the Wasm transition
ahead of launch instead of raising the threshold. See the
[active two-slice spec](../../specs/active/2026-12-04-aide-scale-check.md).
