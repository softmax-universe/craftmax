---
status: shipped
priority: high
issue: 50
source: docs/roadmap.md (M3); docs/launch.md
created: 2026-12-04
---

# Write the haul skill on required acts

- **Tracking issue:** [#50](https://github.com/softmax-universe/craftmax/issues/50)
- **Milestone:** M3, Allay mind ([roadmap](../roadmap.md))
- **Subsystem:** minds
- **Depends on:** [mind-pure-step-loop](mind-pure-step-loop.md), [container-ops](container-ops.md)
- **Stories:** US-OWN-03, US-OWN-24 ([stories](../stories.md))
- **Tests it must make pass:** `T-JOB-haul`, `T-JOB-conservation` ([tests](../tests.md))

## Problem / Motivation

Hauling is the simplest real job and the base of building: move items between containers one stack at a time, without losing any.

## Proposed Design

- Job `haul {from, to, item?, count?}`. Loop: `mc.goto` source, `mc.take`, `mc.goto` destination, `mc.store`; plan trips from `mc.view_container`.
- Handles a full destination, an empty source, a container that disappears and an item the hand already holds.
- Uses `mc.give` or other optional acts only when reported.
- Progress is `moved / total`, available to the reply skill.

## What Not to Take / Non-Goals

- Sorting systems, hoppers or cross-plot delivery.

## Acceptance Criteria

- [x] `T-JOB-haul`: 10 stacks of mixed items between two chests 12 blocks apart finish with every item accounted for.
- [x] `T-JOB-conservation`: across 50 randomised haul jobs with injected faults, items in the world before and after are equal.
- [x] Zero actions rejected with `not_in_claim` or `out_of_reach` in a clean run.

## Evidence & Outcome

With the reference Paper server running (`demo/server.sh up`; load `demo/server.sh env`):

- `node evals/jobs/run.mjs --only haul`: **1 test / 1 pass / 0 fail**; the public pure `step` delivers **640/640** items (ten mixed stacks), source empty, destination exact, hand empty, **0 claim/reach refusals**. This command proves acceptance boxes 1 and 3.
- `node evals/jobs/run.mjs --only conservation`: **1 test / 1 pass / 0 fail**, containing **50/50 actual Paper jobs**, seed `0x50c0ffee`. Five cases each: clean, protection denial, destination disappearance, full destination, partial capacity, occupied hand, empty source, kill, identical-container replacement and requested count. **30 single recorded-model escalations**, no live model. Every job independently compares per-item totals in server slots/hand, owner container/equipment packets and real wire receipts; dropped items cannot hide outside the accounting. This proves box 2, not just an offline simulator result.
- `npm --prefix minds test` additionally runs frozen double-step/replay, malformed/duplicate receipts, stop fencing, bans, filters, partial transfers and 50 synthetic fault jobs. The core remains synchronous and pure; no provider/model was chosen.

`minds/core/haul.README.md` fixes job/progress semantics. Preexisting hand contents are preserved and request owner help; full/disappearing containers stop rather than retry a banned mutation. Approaches target the air above a chest, not its solid collision cell. Pure module imports remain fenced within the recursively linted core.

The default Paper suite and `demo/run.sh` include both job checks, and `demo` CI executes them. This ships the typed haul skill, not natural-language grounding, saved-storage chat, production connector integration or a claim that their separately deferred stories now pass.
