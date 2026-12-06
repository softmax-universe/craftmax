# Real-reference bridge smoke (Part of #43, not a capacity verdict)

2026-12-04. Actual pinned AIDE `surface.event`, canonical bubblewrap, the unchanged
pure reducer, two actual Minecraft PlayerOwner clients, two claimed Paper bodies,
and the existing driver Connector completed two rounds each: 4/4 durable jobs,
4 zero-exit policies, 20 actual actions, 24 reducer steps. No model/provider call;
constant authored grounding, not a language-understanding claim. Outcomes come
from the actual adapter, never the recording. A reversible logical/body/plot
translation is retained alongside the raw actual wire replies.

## Reproduce / audit

See the full [reference-mode command](../../../ops/aide-scale/README.md#reference-bridge-smoke-and-next-capacity-run).
This run used private state `.scale-paper`, ports 28665/28675/28680, and:

```sh
AIDE_SCALE_DISPOSABLE_WORLD=yes node ops/aide-scale/run.mjs \
  --adapter=reference --harness=../aide-harness --populations=2 \
  --rounds=2 --period-ms=20000 --out=reference-smoke.json
node ops/aide-scale/verify-reference.mjs docs/evidence/aide-scale/reference-smoke.json.gz a9a1f31bda61bcf9602aeae132365c38727b76b2
```

This preserved pre-#39 recording lacks pointing fields. The explicit revision selects
the original `mc.heard` schema snapshot and pins the recorded adapter jar hash; no
observations are added or rewritten. New recordings default to current-wire
validation and cannot silently fall back to this contract.

Audit output: `PASS (reference receipt audit; not capacity or launch approval)`,
`helpers=[2]`, `jobs=4`, `actions=20`, `steps=24`, `capacityVerdict=NOT ASSESSED`.
All six recorded source hashes match the source committed with this smoke.
The artifact includes the installed adapter jar hash, non-secret server settings,
body/player/entity mappings, real addressed owner chat, all action and result
receipt timestamps, terminal operator audit rows, independent client/server block
checks and empty-hand observations. No endpoint token/password is recorded.

Raw SHA-256: `5607a12826042dae93ba375c6a52e3d3e637e13c576ed931a12bf395afdc3c42`.
[Gzip](reference-smoke.json.gz), 13,063 bytes, SHA-256
`a7bfadbdd815627a71b01af024f17db7a6631d4a7a060ff712b2d46003c52f79`.

## Observations, not performance gates

- Scheduled end-to-end step p50/p99: 148.950439453125 / 11401.635986328125 ms.
- Whole-job p50/p99: 12670.8095703125 / 12720.825439453125 ms.
- Policy start p50/p99: 32.76904296875 / 36.6298828125 ms.
- Adapter-wait-subtracted runtime interval p50/p99: 5.620849609375 /
  635.528564453125 ms. First interval still includes scene reset and owner chat.
- Pure reducer p50/p99: 0.1412350000000231 / 0.6375279999999997 ms.
- 42.9953347167968765 s measured workload window; 17396.183 cgroup CPU ms,
  5292777472-byte peak cgroup memory charge; 333885440-byte peak backend-tree RSS.

These are a short shared-worker smoke, NOT an isolated 16-core measurement.
Node v22.23.5 reports 16 host CPUs but effective parallelism 4; card quota is
`400000 100000`. Contemporaneous loadavg was [10.83,9.8,11.15] before and
[10.28,9.78,11.08] after. Card cgroup accounting includes Paper and other card
work; backend-tree RSS excludes fixture/Paper. Instance shape/price is explicitly
unverified and cost is null. Do not divide these contaminated totals into a
production per-helper allocation or infer saturation.

Each helper has a separate 20-block-grid plot. Operator scaffolding restores
source/destination and sends a preparatory real goto before each instruction.
This happy-path scene deliberately aligns z and starts the body on the block's
left at working height; it neither tests arbitrary approach geometry nor fixes
general navigation/arrival interpretation. Early setup probes with diagonal
integer-rounded arrival or goto into a solid source did not complete, and no
successful capacity claim was made from them. Their failed local output is
retained for diagnosis. The repeatable scene and its limitations are documented
in the reproducer rather than silently rewriting adapter results or predictions.

Bare-hand stone breaking takes about 11.25 s by the reference adapter's rules;
that wait remains in `stepEndToEndMs`. A runtime-only interval is separately
reported, not silently substituted for the stated stand-in bar. There are only
24 step intervals in this smoke; nearest-rank p99 is the maximum, not a robust
population estimate. Neither apparent smoke failure against 250 ms nor a
backend-only pass settles the missing full 100/300 test.

## Remaining contract

Run 100/300 helpers on an isolated named/priced 16-physical-core instance at the
uncompressed 1-instruction/helper/minute workload, three rounds each; account for
all clients, Paper and policies. Preserve raw receipts, topology and unrelated
slot/load evidence. Then state the full pass/fail and next steps in design.md,
and update launch.md's measurement row. Both acceptance boxes stay unchecked
until then. All proposed numbers remain STAND-IN, never approved launch gates.
## Counter-audit rerun custody

This is a fresh real rerun after adding pre-reset overlap fencing, preparation timestamps, session/sequence bounds and the measured CLK_TCK value. The original 4-job smoke is preserved byte-for-byte in `reference-smoke-before-counter-audit.json.gz` (raw SHA256 `c71bd341e0d8c3269f845b8838f3bff0909d08b44b81220b548ba3c2a71e4dba`), audited by historical commit `2941dc84da9a699ec22837982e8fbf496b596b66`. No missing timestamps or tick rates were synthesized into that historical recording. Current audits require the newly collected fields. Java integer and Node fractional epoch timestamps allow 5 ms same-host clock-resolution slack, not a performance gate.
