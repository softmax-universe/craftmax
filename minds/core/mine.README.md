# Typed mine reducer

Public `initialMemory` / `step` routes a trusted `job.start` with
`{id,kind:'mine',params:{box:{min:{x,y,z},max:{x,y,z}},drops_to?:{x,y,z}}}`.
This is a typed skill, not natural-language grounding or production host wiring.
The authenticated host first supplies `mine.context {claim:{min,max},pos}` for
this helper/world. Claim bounds must come from authoritative admission, never a
model or owner text. The current wire has no claim geometry field: the disposable
Paper host explicitly pins and checks the fixture's actual claim implementation.
Do not reuse this context after claim/world/session changes; discard the reducer
and reconcile actual inventory/world state. `body.gone` permanently fences it.

The inclusive box is intersected with the claim before any read or mutation.
Empty intersections, malformed coordinates, destinations outside the claim or
inside the excavation, and clipped volumes over 96 cells are refused. A clipping
reply precedes the first query. No action ever digs outside the intersection.

The first inventory query must prove an empty hand. Existing contents are
preserved for owner help. In each top-down layer, select the nearest visible
remaining cell (squared distance from the latest observed integer position, ties
x then z). Lock that selection while approaching overhead, then query
`nearest_blocks` again before digging with `expectedBlock`. Selecting from the
post-approach position instead can alternate between floored cells forever.
The overhead waypoint is target Y+3, radius 1, and must remain inside the claim;
when overhead inspection is impossible the skill asks rather than attempting
out-of-claim navigation. Receipt arrival checks use the same half-open-cell /
sphere compatibility rule as the original core.

`mc.state.scan` and fresh query blocks are checked for observed face-adjacent
water, lava and containers (including ender chests, crafters and decorated pots).
A hazard produces `mc.stop` followed by a fixed owner question; no automatic
continuation or model-authorized override exists. A newly observed hazard during
a pending dig also stops. Hosts must discard unsent ordinary actions when the
job stops, prioritize the stop, and retain its barrier until `done/stopped`.
`pruneMineQueue` and the pending-dig regression demonstrate this in the Paper
host. While an ordinary receipt is unresolved, the host polls incoming states
and dispatches stop out-of-band; it awaits successful stop before replies/new
work and ignores late ordinary receipts for progress. A stop cannot undo a dig
already committed before the hazard was observed.

Only explicit observed air or validated own dig receipts resolve cells. Scan
omission is unknown, not air: an occluded/empty-unobservable cell asks for help
instead of fabricating successful clearance. This is conservative with the
reference adapter, which omits air. Breakable blocks use the reference's plain
block palette; arbitrary containers/stateful blocks are not mined.

Dig receipts must match the exact single changed cell, material, air result and
new hand count. Store only to `drops_to`, before the hand fills, on material
switch, and at completion; partial stores use actual count and held evidence.
No destination means ask with held items intact. Progress (`cleared`, `stored`)
counts only validated dig/store receipts. Failed/contradictory receipts ban the
semantic action and stop for reconciliation, never retry or guess committed
items. Stale, duplicate and wrong-body receipts cannot advance work. There is a
600 ordinary-action ceiling per job. Query evidence is not duplicated into
history; the host owns raw traces. Core remains synchronous JSON-only.

Only required `mc.*` actions are used. `mc.clear_area` is not advertised by the
current reference adapter (#26 owns optional acts), so no optional path is
invented here. No provider/model is selected or called; recovery asks the owner.

Verification:
- `node --test minds/test/mine.test.js`: frozen twice-execution, receipts,
  hazards, claims, unknown visibility, stop fencing and occupied-hand policy.
- `node --test driver/test/mine-host.test.mjs`: cancel a queued dig after a new
  hazard observation, before sending any mutation.
- With disposable Paper running and its environment loaded:
  `node evals/jobs/run.mjs --only mine`. Three independent wire/owner/RCON tests
  check 75 cells and a complete surrounding shell, lava-before-adjacent-dig, and
  actual claim-edge clipping. Every event tape is replayed deterministically.
## Walking capability precursor (Part of #63)

`mine.context` optionally adds strict
`capabilities:{moves:"walk"|"fly",inventory_stacks:1..36,reach:3..4}` from the
current authenticated body/adapter configuration. Omission preserves the shipped
single-stack aerial behavior; production walking hosts must supply capabilities.
Movement is never selected by body kind/name. Context cannot change during work.
Discard it across session/world/claim changes; this is not mesh continuation.

Walking approaches stay on/below the admitted starting ground plane. The server
owns support/pathfinding/collision on that plane; a lower waypoint additionally
requires observed plain-block support. No scan omission proves air/support or job
completion. If only lower box solids are visible, a walker may inspect from a
bounded sequence of distinct supported ground goals, rescanning after each
arrival. No unseen top cell is dug or credited; exhausted views ask for help.
Remaining box columns and visible solids reserve wide-body clearance;
cardinal container access is two blocks away. A successful radius-one arrival can
still be too far to dig: the entire returned floored position cell must fit in
reach of the target centre. Otherwise exclude that waypoint and try another
bounded ground approach, obtaining a fresh scan before any mutation. Failed
navigation stops; it never retries a failed action or switches to flight. Server
visibility/eye reach remains authoritative.

All advertised occupied inventory slots are recognized and preserved at admission.
The executor deliberately still carries one material stack and stores by 64 items;
it does not yet exploit nine slots or implement a general walking haul. The
`--only walk-mine` gate proves a typed exposed 2x2x3 quarry (12 digs), not an
underground 5x5 basement, terraform/ramp planning, recorded owner chat/status/follow
or mesh/hub handoff. The separate `--only golem` reference exam composes
`basement.README.md` with `../basement-{owner,mesh}/` for that integrated proof.

Owned loopback Paper: `node evals/jobs/run.mjs --only walk-mine`.
Offline: `node --test minds/test/mine*.test.js` (including arrival, strict context,
occupied nine slots, unknown lower support, stale receipts and stop barriers).
