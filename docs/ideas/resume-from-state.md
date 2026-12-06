---
status: shipped
priority: high
issue: 56
source: docs/roadmap.md (M3); docs/launch.md
created: 2026-12-04
---

# Resume every job from what the helper sees, not from what it remembers

- **Tracking issue:** [#56](https://github.com/softmax-universe/craftmax/issues/56)
- **Milestone:** M3, Allay mind ([roadmap](../roadmap.md))
- **Subsystem:** minds
- **Depends on:** [skill-build](skill-build.md), [skill-mine](skill-mine.md), [fault-injection](fault-injection.md)
- **Stories:** US-OWN-16, US-OWN-18 ([stories](../stories.md))
- **Tests it must make pass:** `T-MIND-resume` ([tests](../tests.md)); `T-LOAD-recovery` is descoped by owner (removed load-soak cards).

## Problem / Motivation

After a reconnect, a runtime restart, a server restart or an owner's return, the world may not match the job's cursor: a block was placed but the result was lost, or someone removed a wall. interface.md says Softmax picks up from what it sees.

## Proposed Design

- On `body.appeared` with a job in memory, the skill re-derives its cursor: build compares placements with the world, mine checks the box, haul re-reads both containers.
- In-flight actions reported `cancelled` / `disconnected` are never assumed done or not done.
- A job older than a configurable age, or whose owner's claim changed, asks the owner before continuing.

## What Not to Take / Non-Goals

- Replaying missed events; none are queued.

## Acceptance Criteria

- [x] `T-MIND-resume`: each supported typed family, interrupted at 20 seeded points by a dropped connection, a runtime kill and a server restart, matches its uninterrupted baseline with conserved items. Proved on the reference-adapter fixture host + recorded-reply port; production exclusive-custody delivery is a host dependency tracked in [production-exclusive-custody-delivery](production-exclusive-custody-delivery.md) (#296).
- `T-LOAD-recovery`: **descoped by owner (removed load-soak cards)** — David's decision, event74796. Not ticked, not a scale pass; no recovery threshold selected.
- [x] No duplicate block and no double-counted item in any retained matrix run. Proved on the reference-adapter fixture host + recorded-reply port; production exclusive-custody delivery is a host dependency tracked in [production-exclusive-custody-delivery](production-exclusive-custody-delivery.md) (#296).

## Current acceptance reconciliation

PR255 merged as `289a53597dc7d66bf0b3c8d5dafeb471466d8831`; PR264 merged as
`200de86a4af2ad5a97feb7a0f3893ae4b5dc956b`. Both are ancestors of the audited
`origin/main` at `200de86a4af2ad5a97feb7a0f3893ae4b5dc956b`.

| Original criterion | Merged evidence | Current disposition |
| --- | --- | --- |
| `T-MIND-resume`, every job / twenty cuts / three faults / baseline world and conserved items | PR255 remaining-family reducers; PR264 durable runtime and retained540/540 diagnostics across nine observed families, three faults and twenty trials | Proved for the nine supported typed families on the reference-adapter fixture host + recorded-reply port. Production custody delivery is separately tracked in #296; broader controllers are outside this acceptance scope. |
| `T-LOAD-recovery`, 300 helpers | Owner removed load-soak cards (event74796) | Descoped by owner, not ticked or blocked on a numeric gate. |
| No duplicate block / double-counted item in any run | PR264 matrix owner/RCON oracle and mutation/ID checks; PR255 fixed baselines and stop fences | Proved within all retained fixture matrix runs. Product-path custody and integration are not claimed; #296 and #71 track those separate dependencies. |

Reproduce the evidence without rerunning any load work:

    git merge-base --is-ancestor 289a53597dc7d66bf0b3c8d5dafeb471466d8831 origin/main
    git merge-base --is-ancestor 200de86a4af2ad5a97feb7a0f3893ae4b5dc956b origin/main
    python3 docs/evidence/durable-recovery/recapture-final/verify.py --complete
    node --test driver/test/send-site-census.test.mjs

The ancestry commands exit0. The verifier reports `required:540`,
`successful_fault_diagnostics:540`, `complete:true`. This is verification of retained
historical diagnostics and hashes, NOT a new physical execution. The census test
explicitly requires `minds/memory/recovery.js` to be product-unreachable.

### Scope decision and production dependency

Binding engineering scope ruling (card t_56b985f6f7d24277, vetter pass 1): #56
acceptance covers the reference-adapter fixture host + recorded-reply port and
the nine typed families supported by `recovery.js`: build, haul, mine, move-block,
collect, come, follow, wait and unsupported give (no-effect). Follow is renewed
bounded work, not finite completion. Walking haul/build and other broader
controllers remain fenced; give stays unsupported pending #180. No product/census
reachability or permissive fixture authorization is relaxed by this closeout.

Production dependency #296 ([idea](production-exclusive-custody-delivery.md)):
a real production authority must enforce continuous exclusive
custody of the original goal cells, helper inventory and distinct containers,
including disconnects and external player/hopper/plugin writes. Claim/custody
replacement must invalidate the immutable original admission. Fresh observations
or matching totals cannot detect coordinated external writes preserving totals.

The current callback accepts a host authorization function, but the physical worker
supplies `authorize:()=>true` (`minds/test-support/recovery-worker.js:5`) and literal
fixture revisions (`minds/test-support/recovery-endpoint.js:8`). These are not a
production authority implementation. Connector incarnation/grant/route fences
(`connector/runtime/endpoint.mjs:122-138`) protect sends, not world resources.
`driver/src/text-authority.mjs` supplies text session/body custody, not exclusive
world/container ownership. The current wire supplies no claim/custody revision feed.

Suggested mechanism (not itself acceptance): compose a private durable product host
with authenticated route events, the existing mandatory text gate, and a real
server-owned custody source. A local process/file lock cannot exclude game-world
writers; merely changing census classification cannot supply authority. Product host,
recorded-port handling and broader-controller fault tests are internal engineering
work, not external blockers. Production authority delivery/qualification requires
an authoritative upstream source; no fixture string or permissive callback can
stand in for it. That separate dependency does not prevent this reference-only
non-load closeout; no production deployment is claimed.

## Partial implementation — build reconciliation

The [slice spec](../specs/active/2026-12-05-resume-from-state.md) and
[build host contract](../../minds/core/build-resume.README.md) describe the first
slice. The historical slices below culminate in the scoped leaf B acceptance
evidence. The load criterion is owner-descoped; see the current reconciliation above.

Typed builds can bind original admission age/claim metadata and resume only after
a fresh-session stop barrier, current inventory query and complete world
reinspection. Matching hand stock returns to the source; correct cells skip and
removed cells rebuild. Semantic bans and terminal body events remain fenced.
Stale/changed/missing admission asks for a fresh owner instruction, never silently
continues. No durable runtime/production claim-context/away wiring is claimed.

Verification commands:

- `node --test minds/test/build-resume.test.js`: seeded twenty action boundaries
  with committed/uncommitted outcomes, frozen replay and safety negative controls.
  This is an offline reducer/checkpoint simulation, not actual runtime kills.
- With owned disposable Paper running and `demo/server.sh env` loaded:
  `CRAFTMAX_BUILD_RESUME_PAPER=1 node --test evals/jobs/build-resume-paper.test.mjs`.
  Four narrow cases: uninterrupted, actual proxy-dropped committed take/place
  results, and owned server restart after lost place. Each requires eight unique
  placements and independent owner/RCON conservation: 12 = 8 world + 4 source,
  empty hand/no drops. This reconstructs pre-result JSON, not a SIGKILL host.

The second partial slice adds [observed haul reconciliation](../../minds/core/haul-resume.README.md).
It fixes the original transfer goal and baseline before any take, then derives
progress from current source, destination and hand totals. It requires host-owned
distinct exclusive container custody; the current wire/production host does not
supply that authority. Lost take/store results cannot enlarge the goal.

- `node --test minds/test/haul-resume.test.js`: twenty seeded boundaries, both
  committed/uncommitted outcomes and frozen replay/safety cases (offline only).
- `CRAFTMAX_HAUL_RESUME_PAPER=1 node --test evals/jobs/haul-resume-paper.test.mjs`:
  uninterrupted, actual dropped committed take/store results and owned restart
  after lost store. Fixed65-dirt goal; final source dirt1/stone3, destination
  dirt70/glass7, empty hand/no drops; all81 original items conserved in owner/RCON.
  Restores JSON, not an actual durable SIGKILL host.

At this historical slice, physical remaining-family proof and durable host integration
were still open. Leaf B subsequently delivered the scoped matrix below. Production
custody and broader controllers remain outside #56 acceptance; load recovery is owner-descoped.

## Partial implementation — remaining families (leaf A)

- [x] Offline opt-in mine, move-block, collect, come/follow and wait reconciliation,
  with explicit unsupported/no-effect give preservation (pending #180). See the
  [required invariant and host contract](../../minds/core/remaining-resume.README.md).
  `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/remaining-resume.test.js`
  exercises twenty seeded committed/uncommitted active-boundary trials per running
  family plus terminal reconnects and authority/stop/conservation negatives.
  Short jobs sample with replacement; no real fault or scale claim. Original
  non-load acceptance is not inferred from this offline proof.

`docs/launch.md` still says recovery gate “To set”; no numeric launch threshold,
provider or model is chosen by this implementation.

## Durable host and physical harness — leaf B (merged PR264)

The [durable observed-job host](../../minds/memory/recovery.README.md) atomically
persists reducer state and outbox before dispatch, abandons every old action after
route loss/process death, and requires the landed fresh-session stop/observation
barrier. Safety observations and owner wait can dispatch an out-of-band stop while
the original task is unresolved. A settled outcome survives later route lifecycle
changes. The legacy replaying memory API remains unchanged; this callback seam is
product-unreachable until an actual product host supplies authority/text/route
custody. No production lease/away integration is claimed.

- `node --test minds/test/recovery-runtime.test.js`: real child SIGKILL at unsent,
  committed-before-receipt and checkpoint-publication boundaries, independent
  deterministic endpoint without receipt dedup. This is not physical Paper.
- `CRAFTMAX_DURABLE_RECOVERY_PAPER=1 node --test evals/jobs/durable-resume-paper.test.mjs`:
  opt-in actual Paper/proxy/SIGKILL/restart harness, independently checking owner
  and RCON views. Its default is twenty seeded trials per family/fault; bounded
  batches and a one-trial smoke do NOT prove the complete matrix. Drop and server
  restart also replace the host, explicitly exercising combined faults.

- [x] Leaf B's scoped real-interruption capture:540/540 unique successful diagnostics
  across nine observed families, three fault kinds and twenty trials. Verify with
  `python3 docs/evidence/durable-recovery/recapture-final/verify.py --complete`;
  new bounded commands436/436Node tests, zero fail/cancel/skip. See the
  [source provenance and limits](../evidence/durable-recovery/recapture-final/README.md).

Both non-load acceptance boxes are proved within the explicit reference-fixture
scope above. Production custody delivery is tracked in #296, and product-host
engineering remains separate (#71). Give stays unsupported/no-effect (#180). The
load criterion is descoped by owner, not an outstanding engineering or human gate.
