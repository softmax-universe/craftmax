# Haul reducer

`initialHaulMemory(body)` and `haulStep(event, memory) -> {actions, memory}`
are synchronous, JSON-only exports from `haul.js`. They clone memory and do not
mutate either input. No host capabilities, optional acts, or live model backend
are used. The public `initialMemory` / `step` in `index.js` also route `haul` jobs.

## Host contract

Use the same normalized envelopes as the move-block core README, not wire RPC:

```js
{kind: 'job.start', body, payload: {id, kind: 'haul', params: {
  from: {x: 0, y: 64, z: 0}, to: {x: 12, y: 64, z: 0},
  // Optional: item: 'minecraft:stone', count: 73
}}}
{kind: 'mc.result', body, correlation_id, payload: {status, code, evidence}}
```

Every action is `{kind, body, correlation_id: body + ':' + sequence, payload}`.
The host persists returned memory before executing actions, serializes events,
and maps body/ID/deadline into wire parameters. Only one ordinary task is in
flight. Queries are exempt on the wire but serialized here as well. Stop and
owner reply are exempt. Duplicate/stale/wrong-body results do not advance work.

The first action is always `mc.query {what:'inventory'}`. Its result must be
`done/queried` with `evidence: {what:'inventory', inventory: [] | [{item,count}]}`.
This is the actual adapter/schema shape, **not** an inventory `held` field.
`mc.state.payload` is retained as diagnostic observation, including any inventory,
but never substitutes for the fresh query or changes an in-flight prediction.

Then: goto the air cell one block above source (radius 1), view source, take up to
one stack, goto the air above destination, store, return and repeat. This avoids
asking navigation to enter a chest's solid collision box. Required receipt shapes:

- Goto: `done/arrived`, `evidence.pos` within the requested radius (fractional
  finite observed coordinates are allowed); a code without position is insufficient.
- View: `done/container_viewed`, `evidence.items: [{slot,item,count}]`, with unique
  container slots 0..53 and stack counts 1..64.
- Take/store: `done/taken` or `done/stored`, `evidence: {item,count,held}`. Count
  is the positive actual transfer, no larger than requested. Item and resulting
  held count must agree with the prediction. `held` is null for an emptied hand.

Partial takes and stores use actual counts, never requested counts. Store partials
are completed at the destination before returning. No retry occurs after a
rejection or contradictory receipt. The initial source view is the finite job
snapshot: additions later are not included; disappearing items/containers stop
safely instead of silently reducing the target.

## Progress and held-item semantics

`memory.job.moved` counts only validated destination store receipts;
`memory.job.total` is the initial eligible source quantity capped by optional
`count` (or all eligible items when count is omitted). An unfiltered count selects
items by ascending source slot, combining quantities of the same material. Empty
source or absent filter completes `0 / 0`; count beyond available completes the
available quantity. Both progress values appear in the completion/help owner reply.
Before the source view, total is null/unknown.

**All preexisting hand contents are preserved in place, even matching items.** A
nonempty initial inventory stops for help before navigation or transfers; it is
never deposited or counted as delivery. This conservative policy avoids treating
owner possessions as source goods and avoids item-component ambiguity. The owner
must clear the hand before a new job can haul. This successful inventory query is
not banned: an occupied hand is a policy refusal, not a contradicted read prediction.
Nothing in this skill drops items, replaces held items, gives them to players,
or uses an optional act.

On a contradictory receipt, `job.held` and `moved` remain last *confirmed* values;
the adapter may already have committed a transfer. Failure records retain the
receipt, and the owner must reconcile actual inventory before recovery. No guessed
counts or automatic corrective transfers are permitted.

## Stop, bans, and recorded reply

A failed prediction/matching stuck event bans the exact canonical `{kind,payload}`
and emits `mc.stop {}` plus exactly one `llm.complete` for that job. The slot remains
occupied until `done/stopped`; a failed stop retains the barrier. Ban keys, consumed
job IDs, predictions and action/result history survive in JSON memory.

The model envelope is compatible with the existing host model port:

```js
{kind:'llm.complete', body, correlation_id, payload:{
  purpose:'haul-needs-help', prompt:'...canonical JSON context...',
  schema:{type:'object',additionalProperties:false,required:['plan'],
    properties:{plan:{type:'array',maxItems:0}}}
}}
```

The host dispatches through the recorded-reply port and supplies
`{kind:'llm.reply',body,correlation_id,payload:{reply:{plan:[]}}}` (or port error).
**There is no supported automatic haul replan.** Any reply leads to needs-help,
never physical actions; unsupported nonempty plans are not interpreted. Missing
recordings are host errors, not fabricated replies. Tests exercise the real
recorded backend using a temporary authored recording; no live provider is used.
A failed stop or model reply produces at most one fixed owner help line per job.
`body.gone` fences all pending work/replies permanently, matching the core's
lifecycle contract; reconnect reconciliation is outside this reducer.

## Offline verification

`npm --prefix minds ci --ignore-scripts` then `npm --prefix minds test` discovers
`test/haul.test.js` with the existing Node test conventions. Test artifacts use the
configured `TMPDIR` scratch directory and are removed. The offline simulator:

- Moves ten mixed 64-item stacks between chests 12 blocks apart: 640/640,
  empty source and hand, exact per-material conservation, no reach/claim rejects.
- Runs 50 seeded randomized fault jobs with claim-independent travel failures,
  false arrivals, disappearing containers, take/store rejections, invalid receipts
  and post-commit stuck notifications; conservation is checked after every act.
- Checks empty/filter/count, partial transfers, full destination, preexisting hand,
  malformed receipts, stale/duplicate events, both model/stop orderings, bans,
  failed stop, body loss, and recorded-port compatibility.
- Executes every event twice on deeply frozen inputs and replays every simulator
  event tape twice, comparing complete returned actions and memories byte-for-byte.

These are deterministic offline tests, not Paper execution evidence. Live Paper
conformance, claim enforcement and placement/visibility geometry are host/adapter
acceptance work; goto success alone cannot prove a chest is unobstructed.
