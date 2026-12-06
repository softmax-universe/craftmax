# Recorded owner basement lifecycle (Part of #63, leaf B)

`minds/basement-owner/index.js` is an opt-in pure wrapper around the landed
underground basement executor and walking haul, not a production host. It does
not add authority to the reference adapter or choose/call a provider or model.

The hard part is keeping confirmed excavation/cargo progress separate from
concurrent owner chat, pending actions and late model/physical receipts.

Host contract

- Construct `initialMemory(body, owner, context, policy)` for ONE authenticated
  body/owner/session epoch and ONE basement instruction. `context` contains
  `{session,helper_name,ops,basement,params}`. `basement` and `params` are the exact
  trusted context/profile documented in `../core/basement.README.md`. They are
  prepared by the authenticated host from the owner's checked house/containers,
  never copied from chat, model output, or arbitrary caller tool arguments.
  The fixed profile is 5x5x3 underground dirt plus its authorized access mask.
- `policy` is the trusted reply context `{data_class,owner_online,reply_allowed,
  reply_chars}` from authenticated class/presence/settings and hello limits.
  The validated heard class refreshes it only for the bound owner's address.
- Normalize a schema-validated addressed `mc.heard` with `heard(message,id)`;
  `id` is the host's stable session+sequence receipt ID, not player text. The
  wrapper rechecks body, owner and its bound comma-addressed display name.
  Exact addressed `stop` is model-free even at the 128-ID non-evicting limit.
  Exact `status`/`how's it going?` is also model-free. Other lines may emit ONE
  outstanding grounding request; a successful instance never grounds again.
- Dispatch `llm.complete` through the existing model port in a later host turn.
  The checked authored recording admits only `{type:"job",kind:"mine",
  profile:"basement"}` or a decline. The profile selects the trusted parameters;
  the model supplies no coordinates, actions, reply prose or estimate. Unknown,
  extra-field, wrong-kind, stale and late replies cannot start work. Missing
  recordings are fatal; do not synthesize successful responses or use live I/O.
- Serialize body effects; call `dispatchable(action,memory)` immediately before
  every queued dispatch and discard stale unsent actions, including old replies.
  Keep real state/chat ingestion live during pending physical actions. Dispatch
  `mc.stop` out-of-band and await its successful barrier. Supply actual results
  with original correlation IDs. Never reconstruct/retry uncertain physical work.
- Send ALL owner text through `OwnerReplyGate` with one durable owner root,
  current trusted policy and template purpose only for these actual reducer
  outputs. Adapter moderation remains final. The wrapper independently filters
  exact fixed lines and bounded numeric progress; correlated drops ban repeats,
  no automatic retry/fallback. Reply receipts cannot advance the physical job.
- Confirmed progress means FULL-inventory-reconciled cleared blocks and haul's
  FULL-inventory-reconciled delivered dirt, not an action cursor or selected hand.
  A mutation awaiting its receipt/reconciliation may lag by one block. No ETA is
  invented. Completion is stated only after the admitted 138 items are delivered.
- Completion sends ordinary owner-targeted `mc.goto {player,r:2}` followed only
  after `arrived` by `mc.follow {player,dist:3,seconds:4}`. This is a bounded
  return-follow lease, not an eternal idle loop. A failed return/follow stops;
  there is no retry or model replan. Continuous idle-follow is outside this seam.
- Owner stop, offline presence, safety kill, body loss/departure, session closure
  or changed trusted context invalidates pending grounding/queued effects.
  Context changes quarantine the instance rather than auto-resume it. Create a
  fresh authenticated instance only after reconciliation and an explicit new job.
  Persist the entire memory with its sequence, seen IDs, reply bans and barriers;
  host session IDs must be unique per new instance and change on reconnect.
  Every model, reply, motion and wrapped executor correlation ID is namespaced
  by that authenticated epoch; old-epoch queued actions/results cannot match a
  fresh instance, even when body and instruction IDs recur. The length-delimited
  `bo:<body length>:<body>:<session length>:<session>:` prefix must fit 104
  characters (admission rejects larger bindings), reserving the wire ID suffix.
  Core IDs remain
  internal and are translated only at the wrapper boundary. This leaf does not
  resume over mesh.

Verification

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/basement-owner.test.js
    node evals/jobs/run.mjs --only basement-owner

The second command requires owned loopback Paper, explicit absolute CRAFTMAX_STATE
and installed driver/minds/evals dependencies. Actual owner chat drives one exact
recorded request; private ack/status/completion are checked on owner and stranger
clients and operator audit. The status turn is between a real mutation and its
receipt. The underground job retains the independent 3328-cell/world/chest/full
inventory conservation check; owner movement exercises the final follow lease.
Actual stop chat interrupts the second dig and separately fences a queued model
request. The complete observed event tapes replay deterministically offline.
Heavy main/scheduled `paper-team` includes the gate; PR smoke/partner kit stay
unchanged. This owner-only gate is not mesh acceptance on its own; final leaf C
composes it in the full `--only golem` reference exam (`../basement-mesh/README.md`).
