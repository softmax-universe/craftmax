---
status: shipped
priority: high
issue: 43
source: docs/roadmap.md (M2); docs/launch.md
created: 2026-12-04
---

# Measure the AIDE backend with a few hundred simulated helpers on one instance

- **Tracking issue:** [#43](https://github.com/softmax-universe/craftmax/issues/43)
- **Milestone:** M2, Connector and runtime ([roadmap](../roadmap.md))
- **Subsystem:** ops
- **Depends on:** [simulated-owner](simulated-owner.md)
- **Stories:** US-OPS-07, US-OPS-10 ([stories](../stories.md))
- **Tests it must make pass:** `T-LOAD-aide-scale` ([tests](../tests.md))

## Problem / Motivation

The runtime decision (AIDE at launch) rests on an unmeasured assumption. AIDE sandboxes each agent run with bubblewrap, and nobody has run it with thousands of helpers. This is step 0 of the build plan: if it fails, the Wasm transition moves ahead of launch.

## Proposed Design

- Run 100, 300 and 1,000 helper minds on one instance, each driven by a simulated owner against the reference adapter (or a wire-level fake of it for the largest size).
- Use a fixed fake model reply so only the runtime is measured.
- Report helpers per instance at steady state, CPU and memory per helper, step latency p50 and p99, start time per helper, and cost per helper-hour on a named instance type.

## What Not to Take / Non-Goals

- Tuning AIDE; record what it does today first.
- Choosing a model.

## Acceptance Criteria

- [x] Results committed under `docs/evidence/aide-scale/` with the command to reproduce (recorded-adapter evidence plus complete isolated real-reference100/300 confirmation).
- [x] design.md states pass or fail against a stated bar (proposed: 300 helpers per 16-core instance with step p99 under 250 ms), and what happens next in each case: measured whole-fixture FAIL against the UNAPPROVED STAND-IN; not a launch-gate approval.
- [x] launch.md's AIDE scale row links the completed measurement and records the measured-vs-stand-in verdict. Measurement completion does not require launch clearance: the row stays unchecked pending David's approved bar and runtime/fixture-plan disposition. A measured FAIL against the UNAPPROVED STAND-IN is a valid measurement result, not a waiver.

## Evidence & Outcome (#43 measurement complete)

The [isolated EC2 confirmation](../evidence/aide-scale/isolated-confirmation/README.md)
now completes100 then300 with the same seven fixture/reducer source hashes as
PR198, pinned AIDE and actual reference Paper. One c7i.8xlarge with16 physical
cores/SMT-off, no finite service/ancestor CPU quota and no sibling card workload.
Both full receipt audits PASS:300/900 zero-exit jobs,1500/4500 real actions,
1800/5400 reducer steps; all100/300 owner mappings/logons/logoffs and terminal views.
Scheduled-step p99=11478.994/388195.042ms. At300, drain606235.593ms versus180000ms
offered,40 Paper overload warnings,2025581.912ms workload CPU/3.341 average cores,
sampled whole-service peak memory6205775872bytes. The measured whole fixture FAILS
the proposed300 helpers/16 cores/p99<250ms UNAPPROVED STAND-IN. No intrinsic
AIDE/Wasm conclusion, launch clearance or capacity/cost model is inferred.
The instance and root disk are destroyed and the owned SG removed, with read-back;
accounted observed-lifetime public-rate spend upper bound$0.666246, not a settled
invoice (see spend.json exclusions). No provider/model selected. Design now states
the measured verdict and next routes. All three measurement acceptance boxes hold;
#43 is complete for measurement scope. Launch's clearance row remains OPEN for
David's approved bar/runtime/fixture-plan disposition; shipping this measurement
does not approve a gate, change the runtime decision or unblock the shim.

### Earlier measurements (historical scope)

The [fixed-fixture real AIDE/reference measurement](../evidence/aide-scale/fixed-fixture-measurement/README.md)
now completes100 then300 on the existing shared four-CPU-time/14GiB pool slot:
300/900 zero-exit jobs,1500/4500 authentic action receipts,1800/5400 reducer steps,
and all100/300 unique owners mapped, logged on and logged off. Both full receipt
audits PASS. Scheduled step p99 is11579.486/625834.498ms; sandbox-start p99 is
75.948/101.744ms. At300 the workload drains over855.751s, not the offered180s,
with57 Paper overload warnings. These are inclusive shared-slot numbers, NOT an
isolated16-physical-core capacity verdict or an intrinsic AIDE limit. No rental,
model/provider selection or invented hourly cost. Both owned Paper servers stopped.
At that point the isolated-host capacity audit and both completion boxes remained OPEN. Proposed
300 helpers/16 physical cores/p99<250ms remains an UNAPPROVED STAND-IN, never a gate.

The subsequent [bounded isolated run](../evidence/aide-scale/reference-bounded-failure.md)
completed100 (300jobs/1500actions/1800steps) and mapped all300 owners/bodies,
but failed its own30s scene-preparation deadline with54/900 second-case jobs
complete. Raw failed evidence and resource cleanup are retained; neither remaining
acceptance box is ticked from this incomplete run.

[Bounded fixture admission](../evidence/aide-scale/bounded-admission.md) now
pipelines scene preparation without erasing original due times or body ownership.
Current-wire shared-worker smokes audit 8 jobs/40 actions/48 steps and repeated
2-helper rounds (4 jobs/20 actions/24 steps); deliberate timeout evidence is
preserved. These are plumbing checks, not the missing isolated100/300 verdict;
both boxes remain open and status stays in-progress.

A subsequent [isolated real-reference attempt](../evidence/aide-scale/reference-budget-stop.md)
completed the 100-helper workload but was stopped by the operator during the
300-helper case after slow fixture setup/admission. Its raw failed output is
preserved. This is inconclusive at300, not launch clearance; both remaining
completion boxes stay open.

The [backend fixture report](../evidence/aide-scale/README.md) and
[reproducer](../../ops/aide-scale/README.md) run 100/300/1,000 logical helper
minds through pinned, unmodified AIDE, real bubblewrap and the actual pure reducer.
All three populations currently use a recorded wire-level adapter and constant
grounding, with no provider/model selected. This is not the parent fake-owner
microbenchmark and not a production/real-world capacity claim.

The proposed 300 helpers / 16 physical cores / step p99 <250 ms remains an
unapproved STAND-IN. The fixture can judge only its stated backend workload.
At that backend-only stage the100/300 reference-adapter confirmation was still
needed; the complete isolated measurement above now supplies it, without closing
launch's clearance box. #43 closes the measurement scope only. Follow-on slices
and failure handling: [active scale spec](../specs/active/2026-12-04-aide-scale-check.md).

The benchmark-only reference bridge now has a [real AIDE + Paper smoke](../evidence/aide-scale/reference-smoke.md): 2 actual owner clients/claimed bodies, 4 zero-exit jobs, 20 real actions and 24 reducer steps. This is plumbing proof only; it does not tick either remaining box or replace the 100/300 confirmation.
