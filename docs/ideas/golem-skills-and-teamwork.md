---
status: shipped
priority: low
issue: 63
source: docs/roadmap.md (M7); docs/launch.md
created: 2026-12-04
---

# Give the golem its skills, and let a golem and an allay share a job

- **Tracking issue:** [#63](https://github.com/softmax-universe/craftmax/issues/63)
- **Milestone:** M7, Silicon golem ([roadmap](../roadmap.md))
- **Subsystem:** minds
- **Depends on:** [golem-body](golem-body.md), [skill-build](skill-build.md), [skill-mine](skill-mine.md)
- **Stories:** US-GOL-01, US-GOL-02, US-GOL-03 ([stories](../stories.md))
- **Tests it must make pass:** `T-JOB-golem`, `T-JOB-team` ([tests](../tests.md))

## Problem / Motivation

The golem digs and hauls on the ground with a bigger inventory; the allay builds the high parts. Together they should finish faster than either, without both placing the same block. The golem also guards a plot, which so far means watching and reporting.

## Proposed Design

- The same mind core with a golem capability profile; skills read reach, inventory size and `moves` from capabilities, not from the body kind.
- A shared job is split into regions, each owned by one helper; ownership is recorded in the job and messages go through the hub, not through the game.
- Guard is passive: report to the owner when a non-owner player enters the claim or a block in it changes by another hand. No action against anyone.
- A helper that finishes its region takes the next unowned one.

## What Not to Take / Non-Goals

- Fighting, pushing or blocking players.
- More than two helpers per job in the first version.

## Acceptance Criteria

- [x] `T-JOB-golem`: the basement job from design.md's walkthrough completes with a golem.
- [x] `T-JOB-team`: a hut built by golem plus allay is correct, has zero `occupied` rejections caused by the other helper, and takes less time than the allay alone.
- [x] A stranger walking through the claim produces one report to the owner and no action.
## First slice: passive guard (Part of #63)

`node evals/jobs/run.mjs --only guard` against owned loopback Paper: **1 test,
1 pass, 0 fail/cancel/skip**, 9433.777648 ms (test body 8385.299256 ms). A real
Stranger walks across the claim edge using player movement input. Public core
`guardStep` emits **1** fixed private report; owner sees **1** line, Stranger sees
**0**. **0 physical actions**, unchanged helper position/inventory and visitor
health, and all **2048** copied claim cells unchanged. Operator audit has exactly
one report plus three read-only inventory queries; eight real observation steps
replay identically, including duplicate notifications. RCON only prepares/grades.

`node --test minds/test/guard.test.js`: **9/9 pass**, frozen deterministic steps,
owner/body/sequence gates, explicit departure/reentry, missing/truncated views,
offline owner, failed delivery, permanent stop and a non-evicting 256-identity cap.
The observer uses capabilities, not body kind, and never selects/calls a model.

See [host/visibility contract](../../minds/core/guard.README.md). Missing entities
never prove an exit; whole-claim unseen visits and other-hand block attribution
are not inferred. This is an opt-in fixture/host seam, not production guarding or
completed US-GOL owner stories. Heavy main/scheduled CI includes the guard gate;
fast PR smoke and the partner kit do not.

## Second slice: shared typed hut (Part of #63)

`node evals/jobs/run.mjs --only team` at runtime
`b96d979fdc68c5a1f9e557b6ea87a0c2769703eb`: **2 tests, 2 pass,
0 fail/cancel/skip**, 195121.481457 ms. This includes the real passive guard gate.
Three alternating solo/team pairs build the same 5x5x3 hollow hut:

| Pair | Allay alone ms | Golem + allay ms |
| --- | ---: | ---: |
| 1 | 33279.393163 | 16661.303026 |
| 2 | 32946.921044 | 16676.924134 |
| 3 | 33063.576654 | 16386.573051 |

Every run: **66 exact placements, 245 checked cells, zero refusals (including
mutual occupied), zero duplicate placements, all 66 source items conserved**, empty
complete helper inventories and source, no drops. Team: 258 actions/259 replay
steps; solo: 282/283. The golem owns both edge slices successively; the allay owns
the middle. Actual operator audit and byte-identical receipt replay are asserted.
Raw summary: [teamwork.json](../evidence/teamwork.json).

The bounded profile uses capabilities, not body kind: five-wide, at most three-high
shared designs, one walker plus one flyer, central flight corridor and outside
walking access. The solo comparator is the unrestricted monolithic allay build;
no model/provider or adapter speed/rule changes. See
[host/cancellation/visibility limits](../../minds/core/team.README.md).

`npm --prefix driver run conformance -- --suite bodies`: **4/4 pass**,
33934.81712 ms, including ordinary duplicate-spawn refusal and actual restart.
Independent cold runtime review approved b96d979; independently executed focused
54/54, minds398/398, driver750/750 and Java440/440, but did not rerun Paper.

Earlier local attempts failed on the owner occupying the first cell, historical
audit rows, a missed aerial support-frontier branch, diagonal container reach,
unknown support and physical allay/golem interference. Fixed rather than waived;
regressions cover ground fallback, close sensing/cardinal access, corridor safety,
cancellation and ownership. The final paired run above passed unchanged checks.

The unchecked basement box remains open: mine/haul walking capabilities, recorded
owner grounding/status/follow and actual cross-server basement/hub continuation
are not implemented here. Keep status in-progress and #63 open; do not claim
`T-JOB-golem` or completed US-GOL owner stories.

## Third slice: walking typed mine precursor (Part of #63)

`node evals/jobs/run.mjs --only walk-mine`: **1 test, 1 pass,
0 fail/cancel/skip**, 41586.060301 ms on owned loopback Paper. A walking body clears
an exposed 2x2x3 quarry with **12 exact digs, 12 drops stored, 61 actions,
129 real replay steps, zero refusals**, empty complete helper inventory, no drops,
and a **2304-cell** copied scene (floor, air, exterior and chest contents) matching
the independently arranged expected result. Owner packets agree on each mined
cell and the destination inventory; operator audit confirms all 12 digs.

`node evals/jobs/run.mjs --only mine`: **3/3 pass**, 126915.488877 ms,
preserving aerial 75-cell, lava and claim-clipping behavior. Offline mine checks:
**25/25 pass**. The host supplies strict movement/capacity/reach capabilities,
never body-kind dispatch. Ground waypoint attempts are bounded and a floored
arrival must put the whole cell within reach before digging; no aerial fallback.
All nine occupied slots are preserved, but this slice still uses one working
stack. See [scope and host contract](../../minds/core/mine.README.md).

Early live attempts exposed clipped support visibility, radius-one arrivals too
far from a high block, wide-body collision near remaining columns and adjacent
container goals. These failures were retained and fixed; the final CLI and aerial
regressions above passed without changing adapter speed, reach or rules.

The first acceptance box stays unchecked: underground 5x5 excavation/escape,
walking haul/nine-slot utilization, recorded owner grounding/status/follow and
real mesh/hub continuation still need implementation and integrated proof. This
precursor is not T-JOB-golem and does not complete US-GOL-01.

## Fourth slice: level-ground walking haul (Part of #63)

`node evals/jobs/run.mjs --only walk-haul`: **1 test, 1 pass,
0 fail/cancel/skip**, 28186.830086 ms on owned loopback Paper. The public core
moves **640 mixed items** in **two trips**, filling **all nine slots** together
on the first trip. **48 actions, 50 actual receipt replay steps, zero refusals**;
10 real takes and 10 real stores agree with the operator audit. Source and complete
helper inventory end empty, no ground drops; owner chest packets agree with RCON
and all **2304** copied scene cells (floor/air/chest contents) match the independent
expected result. Earlier local run also passed 1/1.

The opt-in strict host context supplies movement/capacity/reach and the claim;
no body-kind branch. Every transfer is reconciled against a fresh FULL inventory
query, not the selected hand. Mixed stacks, partial receipts, source shortfall,
preexisting reserve contents, receipt duplication, terminal departure and stop
fences are covered offline. The original aerial one-stack haul remains unchanged.
See [profile and host obligations](../../minds/core/walk-haul.README.md).

This closes the missing level-ground hauling mechanism, not the basement box.
Underground 5x5 excavation/escape and mine/haul integration, recorded owner
basement/status/return-follow interaction and actual mesh/hub continuation remain
open. No `T-JOB-golem`, US-GOL-01 or production-host completion claim.

## Fifth slice: underground basement execution (Part of #63, leaf A)

`node evals/jobs/run.mjs --only basement` on owned loopback Paper: **3 tests,
3 pass, 0 fail/cancel/skip**, 159955.554143 ms. The successful public mining
controller excavates a real **5x5x3 underground chamber (75 cells)** plus
**60 ramp cells and three explicit portal-headroom cells**, walks four blocks
back to the surface and stages all **138 dirt** before the landed walking haul
moves them to the destination. **456 actions, 922 actual replay steps, zero
refusals** on the success path; three occupied inventory stacks at rollover.

Every dig/store is reconciled against fresh FULL inventory before credit or
another physical action; the selected hand is not treated as cargo. Owner
block packets/chest views, complete empty final inventory, no drops, operator
audit (138 unique digs, including a duplicate-ID resend) and an independently
specified **3328-cell** copied scene agree. Chamber floor and 22 of 25 roof
cells remain; the three-cell entrance is an explicit authorized clearance mask.

The other two real cases revoke the claim before the first dig (**one actual
not_in_claim, zero confirmed digs, one stop**) and interrupt the second dig
(**one confirmed dirt retained, one cancelled dig, one stop**, unchanged cancelled
target after waiting). Both actual event tapes replay deterministically. Offline
basement tests additionally cover admission, reserved inventory, mismatched full
inventory, stale/duplicate receipts, hazards, disappearance/departure, delegated
haul stop barriers and competing controllers. No model requests.

See [bounded profile and host custody](../../minds/core/basement.README.md) and
[raw summary](../evidence/basement.json). Early physical attempts exposed narrow
pocket clearance, eye/feet reach and roof-sweep constraints; those failed rather
than relaxing adapter rules, and the planner was corrected. This is a reference
fixture, never a production deliverable. Heavy main/scheduled CI includes this gate;
fast PR smoke and the partner kit remain unchanged.

The original acceptance box stays unchecked and #63 stays open. Recorded owner
instruction/ack/status/return-follow and actual two-server hub continuation are
leaves B/C, not claims of this excavation leaf. Only the final integrated leaf
may implement `--only golem`, tick T-JOB-golem or close #63.

## Sixth slice: recorded owner basement lifecycle (Part of #63, leaf B)

`node evals/jobs/run.mjs --only basement-owner` on owned loopback Paper:
**3 tests, 3 pass, 0 fail/cancel/skip**, 171417.555622 ms. Actual addressed owner
`mc.heard` causes **one exact authored recorded model-port request**, selecting
the checked mining profile without model-supplied coordinates/actions or prose.
The owner sees exactly **three private replies**: acknowledgement, confirmed
progress and completion/return notice; a real stranger sees **zero**. Actual
stranger-addressed chat does not start work. The status question follows the
40th physical mutation but precedes its receipt, and correctly reports **39/138
reconciled blocks**, zero delivered; it makes no model request.

The integrated underground 5x5x3 plus access/escape/staging/haul job conserves
**138 dirt**, uses **three stacks**, ends with empty complete inventory/staging
and exact destination contents, no drops, and matches the independently defined
**3328-cell** copied scene. **462 actions, 958 actual event replay steps, zero
success refusals**; operator audit and owner block/chest views agree. Completion
sends owner-targeted return then a bounded four-second follow lease: the real
owner walks **3.4499906901427497 blocks** and the golem follows **2 blocks**.

The two negative Paper cases use actual owner stop chat: a pending second dig
is cancelled with **one confirmed dirt retained, one stop, no later follow**;
stopping before the queued recorded request is dispatched yields **zero model
requests and zero physical actions**, and a late model job is ignored. Both event
tapes replay exactly. Offline cases also cover non-owner/wrong-body/address,
duplicate instructions, stale/extra-field/model-action proposals, changed custody,
offline presence, reply policy/drop fences, failed stop and return/follow barriers.

See [host contract](../../minds/basement-owner/README.md) and
[actual summary](../evidence/basement-owner.json). Initial cold review found a
stale offline reply-presence path and the existing frozen-vocabulary guard failing
on the new templates. Both are fixed with regressions: observed offline state
revokes reply admission, and the original policy hash remains unchanged after
subtracting only the three exact new templates and bounded count pattern. No
model-answer privilege, diagnostics or existing vocabulary is widened.

Heavy main/scheduled CI includes the recorded owner gate, not fast PR smoke or
the partner kit. This remains an opt-in reference host seam, not production delivery or
continuous idle-follow. **Original T-JOB-golem stays unchecked and #63 open**:
actual two-server departure/arrival with hub-routed continuation and final
integrated walkthrough belong to leaf C. No mesh or live-inference claim.

## Final slice: integrated cross-server basement (leaf C, #63)

At runtime `a13074ba5077a812c34520d55792c68d2a7d2349`,
`node evals/jobs/run.mjs --only golem` passes **4/4**, zero failures,
cancellations or skips, **378582.626799 ms**. The full recorded-owner job
excavates **138 unique real blocks** (75 chamber + 63 access/headroom), escapes,
stages and hauls all **138 dirt**, using three stacks. Two actual loaded
`body.departed`/`body.arrived` handoffs carry **117 then 138 dirt**; the hub
requires cancelled-crossing movement, authenticated fresh destination presence
and exact FULL cargo before issuing a new movement ID. Old-source read/write
refusals, duplicate-ID terminal replay and every real dig's FULL inventory +1
are asserted. No uncertain mutation is retried.

One addressed owner instruction makes **one recorded model-port request**.
The owner receives three private ack/progress/completion lines; two real guests
see zero copies. Completion returns to the moving owner and follows. Both
independently translated **3328-cell** oracles, owner block/chest packets and
operator audits agree; final inventory/staging are empty, destination exact,
with no drops/duplicate bodies. **466 hub effects / 1460 actual replay steps**
replay identically. [Actual summary](../evidence/golem-candidate.json).

Native single-use disposable terrain continuity publishes **138 actual dig
rows** and applies exactly **138 peer shadows** without items, progress or dig
receipts. A deliberate wrong-preimage case permanently invalidates the fixture,
retains one real dirt, admits no arrival and kills subsequent digs. Separate
real movement success/cargo-mismatch cases pass. This is explicit reference
world continuity, not production replication, production delivery or crash recovery;
RCON prepares/grades but never excavates at runtime. See
[mesh custody](../../minds/basement-mesh/README.md) and
[native fixture limits](../../adapter/fixture-terrain.md).

Fresh A/B regressions on that same native tree also pass: `--only basement`
**3/3**, 160764.423567 ms; `--only basement-owner` **3/3**, 168755.182428 ms,
including claim revocation, in-flight stop and queued-model cancellation. Team
and guard evidence above is retained, not relabelled as new execution. Earlier
unchecked/open statements are historical slice limitations, superseded by this
final integrated reference proof. No live inference or provider/model selection.
