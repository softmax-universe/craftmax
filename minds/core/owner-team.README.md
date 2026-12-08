# Owner collective reference seam (#90)

The hard part is sharing one grounding request without sharing physical authority:
one failed/stale member must never let another queued mutation escape its custody
or make unconfirmed excavation/placement look complete.

`owner-team.js` is a pure opt-in owner/hub composition of the landed basement
and build reducers. `initialMemory({session,owner,name,members})`, `step(event,memory)`
and `dispatchable(action,memory)` use JSON only. No provider, clock, I/O, generic
code interpreter or production coglet host is added. Body executors retain
separate memories, pending receipts, negotiated acts and inventory accounting.
The owner slow path chooses typed programs, not physical actions. The in-process
reference harness routes the resulting body effects to the endpoint; this does
not merge production body coglets or grant the owner coglet `mc.*` privileges.

Required invariants

- The host authenticates one owner, session and body-custody/endpoint epochs.
  Supply a fresh, non-reused session (at most48 characters) for every instance,
  reconnect or custody change. Model/job/world text must never supply bindings,
  claims, capabilities, source containers or job parameters. Each member carries
  `{body,owner,slot,kind,ops,context,params}`. Only `dig`/`basement` (walk, nine-slot
  reference body) and `wall`/`build` (fly) are currently admitted. Each underlying
  reducer validates its own context/job before the owner request is admitted.
- The bounded two-body composition reserves the existing underground 5x5x3 dirt
  chamber/access profile and a surface wall above the western chamber, at most
  seven cells tall. The wall cannot occupy the eastern ramp, excavated cells or
  staging/delivery containers; its distinct source is beyond the positive-z edge
  of the chamber. Walking physics/support/visibility remain server decisions.
  This is a surface/high wall over the basement, not underground wall lining.
- A schema-validated actual addressed owner receipt becomes `owner.instruction`
  with `{player,line}`. The bound comma-addressed name is rechecked. For a shared
  mind, feed it once, not once per member. The one-shot request projects only
  slots, movement capability, program kinds and read-only virtual idle program
  filenames. No body ID, owner ID, coordinates or raw world evidence enters the
  prompt. Schema allows the whole checked assignment or a decline, never partial
  plans or additional actions/prose. Missing exact recordings are fatal.
- Dispatch `llm.complete` through the recorded-reply model port in a later host
  turn. The host enforces existing owner-wide model/admission budgets once, not
  once per body. No automatic replan/retry occurs; working members cannot be
  overwritten. Collective-of-one uses the identical API and schema contract.
- Stamp EVERY normalized event with the trusted session. Serialize reductions;
  use `dispatchable` immediately before every queued effect. Bind each actual
  receipt to its original body/correlation ID; never translate arbitrary/foreign
  wire results into this session. Namespace IDs include length-delimited session
  and monotonic sequence. Queue fencing compares the entire action, not only ID.
  Hosts must keep state/offline/kill/stop ingestion live during pending actions.
- Owner stop/offline, member loss/kill, context/session change or a member failure
  fences the WHOLE collective and emits independent per-body `mc.stop` barriers.
  Send those out of band, not behind an outstanding task. A failed stop remains
  latched; only its exact successful receipt clears that barrier. Never reassign
  stopped/uncertain work or reuse this instance. On transport loss fence/disconnect;
  inability to send stop is not a successful barrier. Expire a hung model request
  by closing the host session. No local timer transfers authority.
- The seam sends NO owner text. Underlying executor prose is suppressed, including
  completion and material help; a production text host must use the existing
  durable owner reply gate with semantic evidence. `done` requires BOTH landed
  executors' confirmed completion, including basement FULL-inventory haul and
  build receipt verification. It is not inferred from model output or a cursor.
- Host persistence, if supplied, must retain the entire owner reservation and
  per-body journals/uncertainties, never replay physical effects on restart. This
  seam supplies no restart reconciler, mesh migration, production packaging,
  dynamic roster, town movement, ongoing replanning or live-model quality claim.
  The full distributed hub envelope in design.md remains the production design.

Suggested mechanism / verification

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/owner-team.test.js
    node evals/jobs/run.mjs --only owner-team

The second command needs owned loopback Paper, its `demo/server.sh env` and an
absolute `CRAFTMAX_STATE`. It runs the SAME two-scene suite in shared and two
independent one-body mind modes, in alternating order. Each scene has one actual
owner instruction, 138 real unique golem digs/138 dirt delivered, and an allay
wall reaching y83 (6 or18 placements). Each mode uses the same typed programs,
material/world reset and fair round-robin physical scheduler. The independent
baseline has two actual mind instances and two model-port requests, not a manually doubled
counter; a counted backend wraps real exact-recording dispatches. The three
recordings are authored deterministic fixtures, not sampled live-model outputs.
The exam measures calls per instruction, not speed, inference cost or capacity.

All helper work uses ordinary adapter actions. RCON only prepares an independent
expected world and grades all3328 cells, full containers/cargo/drops and complete
operator audit; the owner client verifies excavation/wall/container observations.
Actual observed event tapes replay exactly through each public reducer instance.
Audit baselines count actual JSON rows: an empty file has zero records, not one
empty pseudo-row. Three focused regressions cover empty/history/malformed input.
Publication may trail the wire receipt: boundedly await exact terminal row count
and unique IDs, never waive an absent row. Private random session suffixes
prevent a repeated exam from reusing wire IDs. Summary: `evals/out/owner-team.json`.
Main/scheduled `paper-conformance-shard` has a separate ws owner-team member;
fast PR smoke and the partner conformance kit remain unchanged.

Storage-only owner collectives are a separate opt-in executor exported here as
`initialStorageMemory`, `storageStep`, `storageDispatchable`. See
[`storage-network.README.md`](storage-network.README.md) for queued supply
reservations, coordinate-only chest routing, transfer ledgers and host custody
requirements. Do not run both executors against the same inventories/bodies.
