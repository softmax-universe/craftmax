# Bounded underground basement executor (Part of #63)

The public core accepts an opt-in `basement.context` followed by a typed
`job.start {id,kind:"basement",params:{origin,staging,drops_to}}`. Context has
`{claim:{min,max},pos,capabilities:{moves:"walk",inventory_stacks:3..36,reach:4}}`.
All points are integer `{x,y,z}`. `origin` is the surface datum, not a mined cell.
The authenticated host owns this context, body, current world/session and owner
binding. Never accept context or an action plan from chat/model output. No model
or provider is selected or called.

This is a deliberately bounded dirt-only reference mining profile, not a general
underground pathfinder. It shares mining's exact changed-cell receipt and hazard
checks; its advancing-face planner replaces the exposed mine's global top-down
routing, which cannot enter an occluded basement. Every movement and dig is an
ordinary protected required act. `mc.goto` does not excavate implicitly. The
adapter remains support, collision, visibility, reach, claim and rules authority.
No adapter/core or production host modification is required.

## Geometry and accounting

Relative to `origin = (0,78,0)`, the authorized mask is:

- Chamber: x=-5..-1, y=74..76, z=-2..2: 75 cells, 5x5x3.
- Three-wide access: x=0..7, z=-1..1; remove from y=74+floor(x/2)
  through 77 inclusive: 60 cells. Two-long treads climb four blocks.
- Entrance headroom: x=-1, y=77, z=-1..1: three more cells. This portal
  permits the wide body's swept descent/ascent under the chamber roof.

Total 138 dirt blocks. All chamber floor cells remain intact. 22 of 25 chamber
roof cells remain intact; the three-cell portal is explicitly authorized, not
silently described as an unchanged whole roof. Two surface containers must be
inside the claim, at origin.y, z=origin.z+5..6, neither identical nor cardinally
adjacent. Adjacent chest halves may alias one combined inventory; the bounded
profile conservatively rejects them before any action. Their contents are
not excavated. All excavation cells and bounded movement goals must fit the
admitted claim; no clipping or widening is invented.

Open a three-cell pocket before descending: a 1.4-wide body cannot occupy the
grid centres of a two-cell pocket enclosed at both ends. Approach each lower
cut before digging to retain actual eye/feet reach. Within a cut, select the
nearest observed dirt cell first (ties x/y/z), not authored row order: seeing a
farther top surface does not prove its centre ray clears the nearer tread. The
adapter still authorizes every dig; a refusal stops without retry. Clear the central passage
from the exposed face, then widen from inside. The established treads remain
available for escape. A failed route stops; no flight, teleport, failed-action
retry, operator terrain changes during execution or inferred air from a scan
omission is allowed. Unknown/changed cells require help.

The initial FULL inventory must be empty. All preexisting items are preserved
and refused, including reserve slots. A fresh complete inventory query after
EVERY dig/store must show exactly the actual per-item delta before progress or
another physical action. Only dirt is admitted, so full per-item totals reduce
to dirt count; mismatched materials, counts, capacity or incomplete evidence
stop. Do not interpret the selected `held` stack as cargo. Stack rollover uses
three slots (64+64+10). The excavation controller has a 700-action ceiling.

After walking out, unload all mined cargo into `staging`, reconciling every
actual store count. At empty-inventory handoff, the landed `walkingHaulStep`
loads the admitted 138 items, reconciles its own complete inventories and moves
them to `drops_to`. Its 600-action bound remains unchanged. Shortfall, changed
containers, capacity, route or transfer failures stop with cargo preserved.
This staging hop exercises real take/store hauling rather than counting mining's
store receipt as haul completion.

## Host cancellation and custody

One host serializes IDs and dispatch for this body. Ingest real states while an
ordinary action is unresolved, discard unsent ordinary actions as soon as status
ceases to be running, prioritize `mc.stop` out-of-band, and await its successful
barrier. Late/duplicate/wrong-body/uncorrelated receipts cannot credit progress.
Positive state and query hazards remain retained by coordinate despite later sparse omissions
or nonhazard views; exceeding 4096 retained hazard cells fails closed. This may
conservatively require a fresh reducer instance after terrain repair. A terminal
basement releases a fresh `resume.context` only after stop/task barriers clear.
The Paper fixture reuses `awaitMineAction` for this live pump. `job.stop` stops
mining or hauling; `body.gone` and `body.departed` permanently fence this instance.
On disconnect, uncertain result, claim/world/session change or stop failure,
retain unknown progress for owner reconciliation. Never replay uncertain physical
actions. Any new explicit job needs fresh trusted context and inventory/world
reconciliation, not a model-authorized automatic retry. Replies from the landed
haul still require the authenticated owner text/moderation gate.

## Verification

    node --test minds/test/basement.test.js
    node evals/jobs/run.mjs --only basement

Run Paper only on owned loopback with an explicit absolute `CRAFTMAX_STATE`.
The fixture supplies untouched solid terrain, never a predug pit or access. It
grades an independently specified excavation mask against a copied 3328-cell
scene, including floor, remaining roof, exterior and chest block entities. Owner
block packets and final chest views, complete inventory queries, no ground drops,
operator audit, duplicate wire ID and deterministic replay of the actual event
tape must agree. Additional real claim-revocation and mid-dig stop cases exercise
fail-stop and retained confirmed cargo.

The heavy main/scheduled `paper-team` job includes this gate; fast PR smoke and
partner conformance kits do not acquire a multi-minute job. This is disposable
reference proof, not production delivery. Recorded owner instruction/ack/status/follow
and actual cross-server hub continuation are composed separately in
`minds/basement-{owner,mesh}/`; the integrated `--only golem` exam proves the
whole reference walkthrough. This executor-only gate does not establish that
integrated acceptance on its own.
