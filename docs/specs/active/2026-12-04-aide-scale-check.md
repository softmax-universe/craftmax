# AIDE scale check: backend evidence, then reference-adapter confirmation

Dec 4, 2026 · Retired by native-only runtime decision · Part of #43.

Historical specification, not current acceptance or dispatch authority. The AIDE
backend and `ops/aide-scale/` harness are retired. Original commands below are
retained only to explain the [archived measurements](../../evidence/aide-scale/README.md).
Current runtime verification is `.github/workflows/smoke-coglet.yml`; no archived
AIDE throughput measurement establishes native runtime capacity.

## 1. Problem & Measurable Target

Measure the actual sandboxed AIDE path, rather than re-labeling the simulated-owner
fake's throughput. The idea's three acceptance boxes remain the completion
contract. The proposed 300 helpers on 16 physical cores with step p99 <250 ms is
an explicitly unapproved STAND-IN. Do not tune upstream AIDE to make it pass.

## 2. Black-Box Behavioral Contract & Edge Cases

Run 100/300/1,000 logical helper memories through pinned, unmodified AIDE routing,
bubblewrap, the actual pure reducer and fixed authored responses. Preserve queue
and launch overhead, CPU/memory for the full process tree, all requested counts,
raw timestamps and exact provenance. Backend death, incomplete child exits,
missing identities or corrupted percentile evidence must fail closed. No Softmax
code enters the host server's server; no partner-facing contracts change.

The recorded adapter permits an early independent backend measurement. It cannot
replace the 100/300 reference-adapter confirmation, certify world behavior, or
mark the launch gate done. The largest case may remain wire-level fake as the
idea allows. Reference runs must use landed reference-adapter capabilities and
the existing driver client, not invent new action names or bypass claims. This
does not depend on aide-shim: #42 itself depends on this measurement.

## 3. Executable Acceptance / Blind-Check Command

`node --test ops/aide-scale/*.test.mjs` audits fixtures and committed evidence.
`AIDE_SCALE_HARNESS=../aide-harness node --test ops/aide-scale/backend.test.mjs`
exercises real sandbox startup, durable helper memories and death-after-drain
failure. The nine-minute load command and metric definitions are in
`ops/aide-scale/README.md`. Required repo checks remain driver test, adapter test,
repopt doctor probes and green exact-head demo CI.

## 4. Subsystem Touch-Set

`ops/aide-scale/`, `docs/evidence/aide-scale/`; small test-path additions to demo
CI and the ops subsystem manifest. Internal idea/index/roadmap/design/launch
status notes only; do not edit partner-facing interface or integration docs.

## 5. Decomposition Slices

1. Backend rig + recorded wire-level results on an isolated named/priced 16-core
   instance, raw evidence auditor and failure regressions. Part of #43; idea stays
   in-progress, full launch gate stays open.
2. Benchmark-only reference bridge: real 2-helper/2-round AIDE + Paper smoke now committed; 4 jobs, 20 actions, 24 steps. This is not scale or launch clearance.
3. Reference-adapter confirmation for 100/300 helpers with recorded model replies,
   using landed capabilities and a benchmark-only bridge. Re-measure relevant latency,
   then state pass/fail against the explicit stand-in in design.md and link the
   full evidence from launch.md. Only then tick all idea boxes and close #43.

A pass permits proceeding with AIDE shim/packaging subject to the remaining launch
gates. A failure requires surfacing the evidence to David/Repo Manager; the design
calls for moving the Wasm transition ahead of launch, not quietly raising the bar.
