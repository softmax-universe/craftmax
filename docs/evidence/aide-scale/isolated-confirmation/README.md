# Isolated EC2 AIDE/reference confirmation (Part of #43)

Measured 2026-12-05 from craftmax `1523d338a508fe119c0d3dbcf7660906e469af76`
and clean pinned AIDE `c0e0b2830e883209122df6639c81f1424459fea2`, Node22.23.5,
real bubblewrap and Paper1.21.8. Both complete unchanged receipt audits PASS.
This is a historical measurement at that source commit, not a claim that every
later main commit was capacity-tested. All seven fixture/reducer source hashes
match the prior [PR198 fixed-fixture measurement](../fixed-fixture-measurement/README.md).
No runtime/adapter tuning, model calls or provider/model selection.

## Host and workload

One new non-enrolled EC2 c7i.8xlarge in us-west-2, dedicated to this audit:
`CoreCount=16,ThreadsPerCore=1`; guest lscpu confirms16 cores/16 logical CPUs.
No shared pool slots or unrelated card workloads. This is an isolated EC2 guest,
not a dedicated-tenancy/bare-metal claim. Paper, clients, relay, backend and
policies share one CPU/memory-accounted systemd service with no finite ancestor
CPU/memory quota. Guest has64GiB nominal RAM. OS/SSH and periodic read-only
log/result synchronization run outside the measured service; no builds/tests
ran concurrently with measurement. Per-population workload counters exclude
setup/final verification/cleanup and include Paper and fixture overhead.
Sampled memory includes cached files; later300 includes retained earlier files.
Backend-policy-tree RSS is not total host RSS or intrinsic per-mind allocation.

Fresh disposable worlds run sequential100 then300, three rounds each,60s period
(180000ms offered),32 reservations/eight preparations, real unique stationary
owners/claimed bodies, five real actions and six reducer events/job. Physics-off/
view2 client fixture, Paper view8/simulation6, max-players400,5G Paper heap and7G
Node old-space match the fixed fixture. Original20min setup/verification,30s
preparation and30s teardown bounds remain. No failed work, exits or timestamps
are discarded. All mappings/logons/logoffs are100/300, and every stage completed.

## Results

| Metric |100 helpers|300 helpers|
|---|---:|---:|
|Completed /zero exits|300|900|
|Authentic actions /reducer steps|1500 /1800|4500 /5400|
|Terminal three-view checks|300|900|
|Workload wall /drain ms|192815.372|606235.593|
|Whole-service workload CPU ms|321120.075|2025581.912|
|Average workload CPU cores|1.665|3.341|
|Sampled whole-service peak memory bytes|3520974848|6205775872|
|Sampled backend-policy-tree peak RSS bytes|1588723712|2232123392|
|Scheduled step p50 /p99 ms|358.632 /11478.994|1025.994 /388195.042|
|Whole job p50 /p99 ms|12908.298 /13361.957|213829.346 /422927.176|
|Sandbox start p50 /p99 ms|30.630 /34.352|30.984 /35.348|
|Runtime interval p50 /p99 ms|5.456 /873.775|46.209 /388195.042|
|Pure reducer p50 /p99 ms|0.121 /0.588|0.125 /0.587|
|Setup ms|39220.151|290634.769|
|Final verification ms|7022.922|112388.052|
|Cleanup ms|1482.748|20707.073|
|Paper overload warnings (whole population run)|0|40|

`stepEndToEndMs` is the scheduled-step metric, not pure reducer time: its first
interval retains admission, reset, owner chat, routing and startup; physical
adapter work, including bare-hand stone breaking, stays in end-to-end latency.
`runtimeStepMs` subtracts recorded adapter wait but still includes first-interval
fixture queues. Neither diagnostic substitutes for scheduled-step p99.

## Measured verdict, not an approved gate

The proposed300 helpers /16 physical cores /scheduled-step p99<250ms remains an
UNAPPROVED STAND-IN. Against that stand-in the measured whole fixture FAILS:
300 scheduled-step p99 is388195.042ms, and900 jobs drain over606235.593ms rather
than180000ms offered, with40 Paper overload warnings. Even100's scheduled p99
is11478.994ms. Receipt correctness passes; sustaining the offered300-helper
schedule and the stand-in latency do not. This is not an intrinsic AIDE limit,
proof that Wasm fixes the observed Paper/fixture backlog, a fleet capacity/cost
model, a production soak, production acceptance, or launch clearance.

The missing isolated confirmation is now measured. Design records the negative
stand-in verdict and both pass/fail routes; launch's clearance box remains open.
Surface these measurements to the rollup/owner for the launch bar and runtime-plan
decision; do not silently raise the bar or change the launch runtime from this
stand-in failure. A future approved-bar pass can allow the shim subject to other
gates; a miss requires explicit runtime/fixture-plan review before clearance.
This leaf is Part of #43, never issue closure.

## Reproduce and audit

Use the dependencies and pinned clean sibling AIDE in
[ops README](../../../../ops/aide-scale/README.md). On a fresh disposable guest
with checkout `/home/ubuntu/craftmax`, sibling `/home/ubuntu/aide-harness`, working
bwrap, Node22.23.5 and the pinned JDK:

```sh
# Dependency/build + accounted system service: exact executed wrapper.
bash docs/evidence/aide-scale/isolated-confirmation/workload.sh
# Its exact fresh-world population loop (requires dependencies/build first):
bash docs/evidence/aide-scale/isolated-confirmation/reproduce-isolated.sh /home/ubuntu/measurement
# Historical retained evidence, no rental/server/model needed:
node ops/aide-scale/verify-reference.mjs docs/evidence/aide-scale/isolated-confirmation/100/result.json.gz
node ops/aide-scale/verify-reference.mjs docs/evidence/aide-scale/isolated-confirmation/300/result.json.gz
node --test ops/aide-scale/isolated-evidence.test.mjs
(cd docs/evidence/aide-scale/isolated-confirmation && sha256sum -c SHA256SUMS)
```

`workload.sh` expects its loop at `/home/ubuntu/reproduce-isolated.sh`; copy the
retained loop there before invoking it. Do not run both commands against an
existing work directory. The wrapper starts the service only after dependency
installation and440 passing adapter tests. The loop differs from PR198 only in
checkout path, CPU affinity0-15 and named/priced instance metadata. The fixture,
reducer, queue limits and stage safety deadlines are unchanged. Raw compressed
JSON retains all receipts, outcomes, child exits, samples, source hashes, jar hash,
and operator/three-view audits. Logs, explicit status files and summary.json are
retained; no world, token/config file or credentials are committed.

## Rental custody and spend

[launch.json](launch.json), [host-preflight.txt](host-preflight.txt) and
[teardown.json](teardown.json) identify instance`i-093e1589863e3b074`, region,
physical topology and cleanup. No key pair/instance profile; IMDSv2 required;
SSH ingress only from worker/hub SGs. First userdata command scheduled120min
shutdown with EC2 shutdown behavior`terminate`, verified before deployment.
Driver and measurement services also had100min/80min limits. An EXIT trap
uploaded boot/workload logs and exit status through a tested reverse-SSH upload
channel; periodic read-only rsync retained partial evidence. Guest exit upload
was received at10:19:42Z with exit0. Both owned Paper servers stopped.

The compute-rentals deferred source was absent; the binding card vetter ruling
explicitly substituted Name/owner-card tags plus immediate launch/destroy card
receipts. No registry attachment is claimed.

EC2 read-back confirms terminated, nonterminal inventory empty, root volume
`InvalidVolume.NotFound`, and owned security group deleted/read-back empty.
Launch09:54:13Z through terminated observation10:21:58.261773Z is conservatively
rounded up to1666seconds, including boot/setup/idle/shutdown.
[spend.json](spend.json) records accounted public-rate charges: compute$0.660847
at the full c7i.8xlarge Oregon Linux$1.428/hour despite SMT-off,60GiB baseline
gp3$0.003085 at$0.08/GB-month with30-day proration, and one public IPv4$0.002314
at$0.005/hour: $0.666246 total accounted rental charge upper bound, below$20.
[Compute](pricing-compute.json) and [gp3](pricing-ebs.json) public AWS rate
receipts are retained; [IPv4 source](https://aws.amazon.com/vpc/pricing/).
This is observed-usage pricing, NOT a settled AWS invoice; tax/credits/discounts
and unmetered transfer are excluded, not invented as zero. No model spend or
second rental. No per-helper-hour/fleet economic extrapolation is made.
