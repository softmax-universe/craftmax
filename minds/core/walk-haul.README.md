# Level-ground walking haul (Part of #63)

`core.step` opts a haul into `walkingHaulStep` after a trusted `haul.context`:

    {kind: "haul.context", body, payload: {
      claim: {min: {x,y,z}, max: {x,y,z}}, pos: {x,y,z},
      capabilities: {moves: "walk", inventory_stacks: 9, reach: 4}
    }}

Use the existing typed `haul {from,to,item?,count?}` job. No body-kind dispatch,
model/provider choice, optional acts or server rule changes. Without this context,
the original aerial one-stack haul is unchanged. The directly exported walking
reducer also accepts `core.initialMemory(body)`.

The authenticated host binds the claim, fresh position, capabilities and body to
its current adapter session and owner. Never construct context from model or chat
data. Admit only bodies supporting query/goto/view_container/take/store/stop/reply.
Context cannot change while a controller is busy, or before its stop barrier is
acknowledged. One host owns each body and serializes wire IDs/receipts; do not mix
this with another controller, reconnect with stale context, or replay uncertain
actions. On transport loss or permanent departure, terminate this controller and
stop its dispatch queue; `body.gone` is terminal, not mesh-resume authorization.
Replies still require the real owner's authenticated text/moderation gate.

## Bounded profile and accounting

This version requires both containers on the admitted ground plane and inside the
claim. Supported level-ground cardinal approaches use the same bounded helper as
walking mining. Pathfinding/collision/support and all protection remain server
owned: a rejected/stuck/timed-out route stops, with no flight/terraform/retry. A
floored goto receipt must intersect the arrival sphere, and its entire cell must
be within the declared reach before any container operation. Unusable successful
waypoints are excluded boundedly; a failed physical action is never retried.
This does not prove an arbitrary route safe in advance or authorize sloped routes.

A fresh full inventory query must be empty at admission, including every reserve
slot. Otherwise preserve all contents and stop for help. Plan at most 54 container
stacks / 3456 items, in stable source slot order. Fill advertised inventory capacity
(up to 36 slots, not a hard-coded golem count) with required take acts of at most
64 items, then deliver the cargo. Mixed materials and partial stacks count against
actual occupied slots. Partial positive receipts use their actual counts.

After EVERY take/store, obtain a new complete inventory query before any next
physical action. Its aggregate per-item delta must equal the receipt exactly;
reordered identical stacks are allowed, over-capacity or incomplete views are not.
Do not use the wire's single selected `held` stack as the full cargo. Credit
`moved` only after the full inventory confirms a store. Re-view the source on each
return, never silently shrink the admitted remainder after a shortfall. Empty
sources finish explicitly. A 600-action cap bounds partial-receipt loops; capacity,
container, visibility or receipt failures stop once, latch the exact failed action,
and preserve uncertain cargo for owner help. No automatic model replanning.

## Verification and remaining scope

    node --test minds/test/walk-haul.test.js
    node evals/jobs/run.mjs --only walk-haul

The real-Paper fixture independently arranges ten 64-item mixed stacks, asserts
nine simultaneously occupied helper slots, two ground trips, all 640 delivered,
empty source/full helper inventory, no dropped items, operator take/store audit,
owner-observed chest packets, a complete 2304-cell copied scene and deterministic
replay of the actual receipt tape. RCON arranges/grades only; the public reducer
chooses every helper action. This is a disposable reference gate, not delivery.

Underground excavation/escape, integrating the haul with mining, recorded owner
basement/status/follow interaction, and actual mesh/hub continuation remain open.
`--only golem` and US-GOL-01 are NOT claimed by this gate. Existing team and guard
acceptance remain separate. Do not tick the basement box or close #63 for hauling.
