# Recover dropped gear (standalone, opt-in)

This pure `(obs, mem) => decision` leaf implements only a bounded, already-nearby
whole-drop recovery goal. Import `policy` for a fail-closed unavailable policy,
or `createPolicy({ observe })` for an explicitly host-bound policy. Neither is
registered in the skill library, phrase index, capability registry or production
runner. Helpers are reused unchanged. No navigation, death-site search, retrieval,
loadout, crafting, gravel harvesting or return-route behavior is included.

## Required invariants

Canonical `mc.pickup` has empty args: it cannot select an entity, owner or count.
Its receipt reports material/count/held, not drop attribution or item components.
Canonical visible entities and an old death position cannot prove ownership.
Consequently the stock host cannot safely enable this leaf. Do not fabricate the
following fields from task params, nearby item types, memory or client assertions.
Missing evidence means unavailable, not permission to search or issue a pickup.

An embedding host must provide a synchronous read-only `observe(obs)` function
and enforce the same admission atomically at final dispatch, including every
candidate actually considered by native pickup. `atomicAdmission: true` is a host
contract assertion, not a lease, authorization token or implementation of that
fence. A host lacking that implementation must never assert it. This PR does not
add a producer or weaken native admission. Returned acts still require canonical
host validation/admission; this pure policy does not send effects itself.

The authoritative snapshot contract is:

- `task`, `sequence` match the observation; `now`, `at` are host milliseconds
  (maximum age 1000ms, never future). Time cannot go backwards.
- Nonempty stable scope IDs: `owner`, `ownerEpoch`, `world`, `worldEpoch`, `body`,
  `app`, `custodyEpoch`, `stopEpoch`, `presenceEpoch`, `claimEpoch`. Epochs must
  change on every intervening change, including ABA and offline/rejoin. Owner,
  app and body also match the observation. `online: true`, `stopped: false`.
- `pickupSupported: true`, `atomicAdmission: true`, current `position`, inclusive
  `claim: {min,max}`, `protected: false`. Claim/protection/reach must be current,
  authoritative and rechecked by the host at dispatch and native callbacks.
- `completeCandidates: true`, `drops` is the COMPLETE native pickup candidate
  set, not a visible subset. Exactly one candidate must exist. Each candidate has
  `id`, `revision`, `owner`, `ownerEpoch`, `world`, `worldEpoch`, `at`, `pos`,
  `item`, opaque exact `components` identity, `count`, `protected: false`,
  `reachable: true`. It must be within 8 blocks and inside the current claim.
- Exact inventory slots `{slot,item,components,count}` in `inventory`, including
  damage/name/enchantment identity, plus a proven `capacitySlot` and `stackLimit`.
  A single whole drop must fit one slot. No partial pickup or material-only
  capacity inference. Slots are bounded 0..63 and counts/stack limit 1..64.

Task params are `{drop, count, timeout?}`: a trusted attributed drop ID, exact
whole-drop count 1..64 and timeout 1..30 seconds (default 10). The goal and scope
freeze on first admission. At most ONE existing `pickup` act is returned. No
walking, polling action or uncertain retry is emitted.

After dispatch, `obs.act` must carry the matching tag and canonical terminal
`mc.pickup` receipt. The fresh host snapshot must also provide `receipt` with
`tag, at, scope, drop, revision, item, components, count, slot, before, after`.
`scope` contains precisely the scope fields above; inventory arrays use the slot
format above. This host receipt must bind the action to the exact drop revision
and inventory transaction, not infer it from material totals. The canonical
receipt item/count must agree; all unrelated slots must remain unchanged and the
proven destination slot must gain exactly the goal count with identical components.
Fresh inventory must equal the exact post-transaction snapshot.

Stop, owner-offline, scope/claim/custody loss, unsupported capability or timeout
retires the policy. If an act is pending, retirement is unknown and never replays.
The host must fence/cancel pending native effects independently of policy ticks;
returning a failure cannot undo an already dispatched act. Unmatched, malformed,
failed or unconfirmed receipts become terminal unknown, not a retry. Terminal
results are retained even if a duplicate/late result later arrives. Persist this
memory before dispatch and never reset/reuse it to reconcile uncertain effects;
restart and durable dispatch custody remain the embedding host's responsibility.

## Fixture evidence only

Run:

    node --test skills/cogent/tests/recover-dropped-gear.test.mjs
    npm --prefix skills/cogent test

The positive fixture supplies a synthetic authoritative host snapshot and exact
transaction receipt. Negatives cover foreign/unknown drops, stale observations,
capacity, protection, unsupported admission, pending Stop, duplicate/late results,
owner/world ABA and inventory contradictions. This is NOT Paper proof, live-model
proof, automatic retrieval or production enablement. Parent issue #144 stays open.
