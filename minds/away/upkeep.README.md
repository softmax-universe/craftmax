# Deterministic homestead upkeep (reference seam)

`away/upkeep.js` exports `initialUpkeepScheduler(context)` and
`upkeepSchedulerStep(event, memory)`. `core/upkeep.js` exports the pure selector
and executor: `initialUpkeepMemory`, `selectUpkeep`, `upkeepStep`, and
`UPKEEP_CEILINGS`. This is an opt-in reference scheduler, not a production send
path or a durable away-build host. It does not modify the legacy `step` reducer.
No model port is imported, requested or selected.

## Required invariant

Only idle, explicitly opted-in helpers may start one bounded plot chore per
observation cycle. Every possible effect stays inside the current claim and fits
both inventory room and modest physical-stock ceilings. An owner command, pause,
stop, busy owner job, disabled setting or `owner_away=off` immediately discards the
upkeep queue and fences continuation behind the standard Stop acknowledgement.
Never discard or synthesize carried items. Never retry an uncertain action or
fall back to a model. The adapter's protection, away, capability, kill and custody
gates remain authoritative; an emitted action is intent, not permission.

## Suggested mechanism: trusted host contract

Construct once per authenticated body + unique route session + claim revision:

    {body, session, claimRevision, claim:{min:{x,y,z},max:{x,y,z}},
     ops:['mc.stop','mc.dig','mc.pickup','mc.harvest'], ceilings:{...}}

Only advertise capabilities actually provided by the endpoint. A new session
must never reuse a prior session identifier or pending outbox. Initialization
starts disabled with away off. Send a full `upkeep.policy` payload:

    {enabled:true, owner_away:'on', online:true, busy:false}

`owner_away` is a host-normalized form of the authenticated owner's setting, not
a new wire field. Missing/malformed policy fails closed. The standing upkeep
opt-in is distinct from away-build policy: away-on alone does not enable chores.
This scheduler conservatively requires away-on even for online upkeep. Online
presence alone grants no permission. The adapter may refuse optional harvesting
while offline; it then parks, rather than overriding the away/protection policy.

All events carry `{body,session,kind,payload}`. Never forward raw chat/model
objects as policy/context. The host supplies `upkeep.cycle` with a strictly
increasing nonnegative `seq` and one coherent, current payload:

    {claimRevision, profile:'vanilla-bare-hand', pos:{x,y,z},
     stock:[{item,count}], inventory:[{item,count}], room:{'minecraft:wheat':64},
     blocks:[{pos,block,ripe,managed}], drops:[{id,pos,item,count}],
     complete:true, after:null}

The producer, not this reducer, owns scan/index freshness and exclusive custody:

- `stock` is ALL physical items in the owner's admitted observed storage index;
  `inventory` is the helper's FULL inventory, not only its selected hand. Do not
  double-count either or subtract reservations to manufacture shortages. Existing
  storage reservation/custody gates still apply. No take/store or reservation
  consumption is implemented here. Other writers require host serialization and
  renewed coherent observations; concurrent owner inventory changes may park.
- `room` is actual per-item gross free capacity derived from slot/stack/component
  compatibility; admission must also ensure simultaneous multi-item crop loot
  fits. A space estimate is not a storage or inventory grant.
- `pos` is the current floored helper cell. `complete:true` attests a complete
  local candidate scan including the conservative +/-9-cell pickup cube and
  +/-8-cell crop cube, not a truncated `mc.state.near` or a plain `mc.scan` count.
  Duplicate IDs/cells, incomplete snapshots or changed claims fail closed.
  `drops` includes every potentially eligible stack, even unknown item types;
  do not filter inconvenient drops out before passing it to the selector.
- `blocks` covers candidate crops and managed logs. `managed:true` is authenticated
  owner plot designation, not a guessed label or a model inference. For logs it
  certifies loose harvestable stock, excluding buildings, supports, roots and
  unmanaged whole trees. `ripe:true` comes from actual age/max-age state; crop
  admission also requires valid farmland. Unknown/hidden cells grant no work.
- `vanilla-bare-hand` is a qualified Minecraft 1.21.8 vanilla loot/no-Fortune
  profile. Mods, loot-table changes or custom item components need separate
  qualification, not this profile name applied blindly. Stock limits cover gross
  worst-case drops before replant; a seed must already be carried by the helper
  (chest stock is not available to replant). Crop inventory
  admission must include simultaneous seed/produce loot. Conservative headroom
  may idle a few items short of a ceiling.

The selector is stationary: no navigation or new exploration. Priority is one
ripe crop (wheat, carrots, potatoes or beetroots), then one nearby managed log,
then one stray-drop pickup. `mc.harvest {crop,count:1,replant:true}` uses the
optional existing composite, and requires both changed=1 and replanted=1.
`mc.dig` is exact-position/expected-block; `mc.pickup {}` is untargeted. For the
untargeted acts the whole conservative swept cube must lie inside the claim and
ALL possible candidates must fit ceilings. Pickup admits all nearby stacks as
its worst case, since its wire arguments cannot choose an item or count. Native
claim, visibility, protection and actual inventory checks are still mandatory.

Per-item ceilings default to 64 produce/seeds/logs and 2 tools. Aggregate logs
are also capped at 64 across species, and aggregate tools at 2 across materials
and kinds. Config may only lower known limits (including zero to disable), not
introduce unknown items or increase defaults. Unknown pickups idle. No crafting,
expansion, whole-tree removal or automated chest filling is included.

## Dispatch and preemption

Commit returned memory/outbox together before dispatch. Recheck route identity,
current body custody, claim revision, capabilities, stock envelope and owner
policy immediately before EVERY actual send; observations are not perpetual
leases. The host must process owner policy/control updates before pending sends.
Supply normal `{kind:'mc.result',correlation_id,payload:result}` only for a
correlated dispatch, and correlated `mc.stuck`. Bound task waits with a host
watchdog sending `upkeep.timeout`; no wall clock lives in the pure reducer.

On successful receipt there is no automatic continuation. Read current FULL
holdings/world AFTER that receipt, and send a new cycle with `after` set to that
receipt's correlation ID. Old/null `after` snapshots cannot advance. The reducer
reconciles stock deltas, including unrelated losses; receipts alone never invent
inventory. Refusal, partial harvest/replant, stuck, uncertain result or mismatch
parks without model escalation or retry. Preserve uncertain world/item state and
reinspect on explicit owner resolution, never replay the original action.

Forward `owner.command`, `owner.pause`, `owner.stop` or `job.start` before trying
to run the owner's foreground job. The first preemption returns `discard:true`
and, if needed, one `mc.stop`. Replace the ENTIRE old upkeep outbox; deliver Stop
out-of-band even if an older task promise is unresolved, and ignore obsolete
receipts. Further controls while Stop is pending return `discard:false` without
another Stop: retain the queued Stop, or await its receipt if already dispatched;
never delete or retry it. Terminal `body.gone` always discards the outbox.
A failed/missing Stop acknowledgement never releases the slot. The
host retains the owner command separately and starts it only when `ownerReady`
is true. This module neither executes nor stores owner command text.

To enable future upkeep after foreground completion: send a current policy with
`busy:false`, then `upkeep.resume {claimRevision}`, then a NEW coherent cycle.
Resume is refused while Stop is outstanding. Pause/stop/setting-off never
implicitly replays a chore. `body.gone` is terminal; `transport.closed` latches
route loss independently of parking reasons. Neither can resume in that session.
A new route requires fresh exclusive admission and new scheduler state, not
restoring an old outbox. There is no durable restart/production custody claim.

## Verification

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs \
      node --test minds/test/upkeep.test.js
    npm --prefix minds test
    bash scripts/check.sh fast

Unit tests cover all three chore kinds, zero calls to an instrumented real model
port (with positive control), bounded stock idling, gross loot/capacity, aggregate
logs/tools, claim edges and untargeted candidate sets, Stop handoff, all owner
preemptions, late receipts, reinspection, loss/mismatch, route loss and terminal
removal. These are deterministic offline reference tests, not Paper or production
execution evidence. Existing adapter physical CI remains independent.
