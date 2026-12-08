# Idle consolidation and demonstration learning

These are opt-in reference host seams. They do not enable passive recording,
change the wire contract, schedule a background job, or add a synthesis runtime.

## Required invariants

- Maintenance may change hints and explicitly expiring low-value notes only.
  Controller bans, consumed instruction/job IDs, stop barriers and outboxes must
  remain intact. Busy helpers are never consolidated, even in away mode.
- An authenticated owner has one consolidation budget shared across helpers.
  Legacy untagged rows are private and authorless rows unreadable. Reflections
  merge only within identical author/visibility/plot-or-village tags; private
  rows never become shared. Tags do not authorize publishing or migration.
- Demonstration capture is deliberate, bounded, owner-only and structural.
  The host must verify actual block deltas, current claim membership and line of
  sight; client predictions, raw chat, model output and bystanders are not proof.
- A draft is inert. Explicit authenticated owner confirmation of its exact ID is
  required before exporting a savable program or replaying it. New observations
  invalidate that confirmation. Current claim/capabilities/materials are checked
  again on export/replay and before receipt-driven continuation.
- Kill, body loss and owner Stop erase the demo/confirmation and close the session.
  Stop is independent of confirmation, fuel, and even a malformed current kit.

## Suggested host integration

`minds/memory/consolidation.js` exports `consolidateMemory(snapshot, options)` and
`OwnerConsolidator`. The pure pass is bounded to 16 reflections and 128 notes,
with an optional smaller `maxRows` (1..144). It either processes the entire
bounded input or does nothing; it never performs an unaccounted partial scan.
Reflection occurrence counts saturate at 255. Only notes with `lowValue: true`
and an elapsed nonnegative `expiresAt` are pruned; legacy/pinned preferences are
not inferred stale. The runtime's trusted `rememberPreference` accepts optional
`{authorId, visibility, plotId, villageId, expiresAt}` and projects only typed
privacy/expiry fields, never arbitrary prose. Missing/malformed visibility or
incomplete sharing metadata defaults to private; old `scope` labels grant no
sharing authority. Expiry metadata survives save/load but not reader projection.

Create one `new OwnerConsolidator(owner, {rowsPerDay: 160})` per authenticated
owner, shared across their helpers; call
`runtime.consolidate(budget, {owner, enabled:true, now, ownerOnline, awayMode})`.
Time is host-supplied epoch milliseconds. A backwards clock never refills the
budget. Daily caps are 0..4096 inspected rows; default 160. Reservation occurs
synchronously before the ordinary atomic helper-memory commit, so a failed
commit does not refund work. `HelperRuntime`'s existing single-writer/drain
exclusion still applies. This in-process reference budget must not be recreated
per pass/helper; production restart/multi-process budget custody is host-owned,
like the existing owner limiter. There is no production idle scheduler here.

`minds/programs/demonstration.js` exports `DemonstrationLearning` and the pure
`compileDemonstration` helper. Construct a deliberately enabled session with
`{enabled:true, owner, body, context, maxActions:16, maxFuel:32}`. Context uses the
existing program kit's `{claim, capabilities, allowed_blocks}`. Each trusted
observation has:

- `owner`: authenticated actor ID, not a player display name;
- `sequence`: strictly increasing nonnegative host sequence;
- `kind`: `position`, `place`, or `break`;
- `pos`: integer cell inside the claim;
- `verified:true`, `visible:true`: host attestations of actual state and LOS;
- block changes only: `from`/`to` material IDs from the authorized catalog.

Only air-to-block placements and block-to-air breaks are accepted. Other player
activity, block replacement and uncertain/missing evidence are refused. The
observer positively projects coordinates and known material identities; it
never retains input events, text, signs, books, custom components, or actor names.
There is no adapter owner-edit attribution event in this slice. A host must
supply genuine attribution/LOS/delta proof; it must not manufacture attestations
from the helper's `mc.result` or optimistic client caches.

`observe(event)` records without emitting effects. `draft()` returns a detached
`{id, program}` candidate, bound to a fresh private session nonce and owner/body.
Delayed confirmations from another body or an old/recreated session cannot
confirm an identical new program. `confirm({owner, draftId})` authenticates the owner's
explicit decision through the host; a draft's caller-set `confirmed` property
has no effect. `save(currentContext)` returns checked JSON only after confirmation
for the host to persist. `replay(currentContext)` offers that exact program to
an encapsulated ordinary program machine; `accept(event, currentContext)` handles
receipts/current state and lifecycle controls. Raw `program.offer` events are
ignored. Capture closes after replay starts. Receipt/state projection strips
world prose before it reaches the machine. Completion still requires a fresh
observed goal; a place receipt alone is not completion.

The pure compiler returns an inert JSON plan, not an authorization token. Do not
feed it or `draft().program` into a separate unguarded program machine: only the
confirmation wrapper is a demo admission route. Its 1..16 input actions form a
balanced `&&` tree, never loops; execution fuel is 1..32 leaves and is checked
before a draft is exposed. The existing parser, claim/kit checker, receipt checks,
stop barriers, 4096-step ceiling, bans and consumed-ID ledger remain authoritative.
Loaded saved programs require the host's existing authenticated owner-admission
path; this module does not auto-discover files or auto-replay after restart.

These are offline unit-tested seams, not live Paper attribution, model synthesis,
restart recovery or production scheduling proof. Run:

    node --test minds/test/consolidation.test.js minds/test/demonstration.test.js minds/test/failure-reflections.test.js
    npm --prefix minds test
    bash scripts/check.sh fast
