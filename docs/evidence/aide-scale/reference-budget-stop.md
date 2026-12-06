# Isolated real-reference attempt: incomplete at 300 (Part of #43)

2026-12-04. This is failed/incomplete evidence, NOT a completed capacity check,
NOT launch clearance, and NOT proof of an intrinsic AIDE limit. The two remaining
idea acceptance boxes remain open. Do not substitute this attempt for the
complete 100/300 confirmation.

## Actual execution

Source craftmax `4ddc829`, unchanged pinned AIDE
`c0e0b2830e883209122df6639c81f1424459fea2`; Node22.23.5, real bubblewrap,
Paper1.21.8, actual PlayerOwner clients and claimed bodies, recorded grounding only.
No provider/model, upstream backend tuning or adapter/core changes.

Isolated c7i.8xlarge, 16 physical cores, SMT off, no instance profile. Instance
`i-0de883e513c8dc9af`, launch20:25:52Z, root volume
`vol-04253a1cd05aa6128` delete-on-termination, temporary security group
`sg-087306771513fdebb`. A dedicated system service accounts for Paper, clients,
fixture, backend and policy descendants, without a CPU quota. No unrelated card
slots. Operator wrapper supplies Paper `--max-players 400`, Xmx16G; a Minecraft
status ping confirmed effective max400 (generated properties still say20).

Reproduce after the README's dependency/install steps, with Paper and benchmark
in the same accounting service and an explicitly disposable world:

```sh
AIDE_SCALE_DISPOSABLE_WORLD=yes node ops/aide-scale/run.mjs \
  --adapter=reference --harness=../aide-harness --populations=100,300 \
  --rounds=3 --period-ms=60000 --instance-type=c7i.8xlarge-SMT-off \
  --hourly-usd=1.428 --out=reference-result.json
```

The price is the same-day public-list assumption documented in `instance.json`,
not a new invoice or a complete model/storage/network cost. No pricing-derived
300-helper capacity claim is made.

## Collected output

Raw: [reference-budget-stop.json.gz](reference-budget-stop.json.gz).
Operator intervention: [stop record](reference-budget-stop-operator.json).
The original raw `status=failed` and `Error: RPC timeout surface.event` are
preserved, not normalized to success. At20:58:42Z the operator sent SIGTERM to
the backend because the 300-owner fixture was far behind the offered schedule
and the working-run budget was ending. The ensuing RPC timeout is therefore
operator-induced, not evidence of spontaneous backend failure.

The raw collector reports:

| Helpers | Completed jobs / zero exits | Actions | Steps | Wall | Scheduled step p50 / p99 | Sandbox start p50 / p99 |
| --- | --- | --- | --- | --- | --- | --- |
|100|300 / 300|1500|1800|240953.624ms|394.219 / 45537.691ms|29.294 / 33.478ms|
|300|incomplete; no completed population result|107 recorded receipts|not a complete sample|not assessed|not assessed|not assessed|

The raw file contains 320 completed job envelopes overall. The 300-helper
reference mapping contains all300 owners/bodies,24 offered instructions and107
receipts; it does not contain the expected900 completed jobs. The 100-helper
record has300 instructions and1500 receipts. The full receipt auditor must
reject this incomplete file; these are collector/receipt counts, not an auditor
PASS for the whole attempt.

At100, whole-cgroup CPU424796.779ms (1.763 cores averaged over its workload
window), sampled peak cgroup memory6183464960bytes; backend policy-tree RSS
peak1590312960bytes is a different, inclusive/shared-page metric and excludes
Paper/client processes. Provisioned compute assumption0.01428USD/helper-hour
is not achieved production cost. Scheduled latency includes serialized scene
resets/owner chat, admission and physical block wait; even adapter-wait-subtracted
runtime step p99 remains45537.691ms because its first interval retains admission.
Do not silently replace the proposed250ms STAND-IN with reducer or sandbox time.

Paper emitted tick-lag warnings. The 300-owner setup ran from approximately20:34
until20:56, and subsequent serialized instruction admission was roughly one per
several seconds, not five per second. Attribution between server, clients and
fixture queue is not established. This is not proof that moving to Wasm removes
that bottleneck. An operator-only Java wrapper recursion was fixed before the
measured run; its load-average history remains visible, while workload CPU
counters use their later explicit baselines.

## Remaining work

Retain this failure. Diagnose/bound the benchmark fixture's setup, admission and
teardown before another rental; do not tune AIDE or alter server rules to pass.
Obtain a complete audited100/300 run, then write design's pass/fail against the
explicit unapproved STAND-IN and its next-step disposition, and complete the
launch measurement row without implying launch approval. The current100 result
misses the stated latency number, but it does not close the required300 case.

Fresh source checks before this evidence-only change: driver469/469 on rebased
main3682b4a; adapter302tests/0failures/0errors/0skips (adapter unchanged since
measured4ddc829); pinned AIDE suite16pass/2explicit live-Paper skips; doctor93.
A separate fresh2-helper/2-round Paper smoke passed the current receipt auditor:
4jobs/20actions/24steps. None replaces the missing300 confirmation.
