# AIDE typed build jobs (CB-3)

`mc_build` is a connector-owned composite, not a new server `mc.build` op.
It runs the existing pure `minds/core/build.js` through ordinary `Connector.act`
queries, movement, chest transfers, placements, stops and gated owner replies.
There is no model call, alternate block executor, free stock or overwrite path.

## Required invariants

- The host owns this Connector exclusively for one authorized workspace. It must
  not dispatch competing jobs directly while a build owns a body. AIDE refuses
  other acts and world queries on that body until the job releases its slot;
  `mc_stop` remains available during work and material waits.
- Registration requires all eight `BUILD_OPS` on at least one live body and a
  trusted `buildApproval` port, or advertised `mc.preview` for the built-in
  [owner-confirmed ghost port](../adapter/preview.md). Per-body support is
  rechecked at dispatch. Neither source means no advertisement/admission.
- A model-supplied approval string is only a lookup key, never a grant. The host
  atomically consumes an actual owner confirmation bound to helper/session,
  request digest, revision, source, origin/cells, material bill and claim revision.
  Resize/recolour/relocation, claim changes, expiry or owner/body replacement must
  invalidate the lease. The approval port supplies fresh pose/claim/capabilities,
  not caller-controlled context. Missing/stale/foreign approval has zero effects.
- Each effect rechecks that synchronous restrictive lease and the exact live
  route. Connector repeats admission at its final send boundary and retains all
  schema, capability, pacing, text and moderation gates. Paper retains per-cell
  protection/support/claim/reach authority. No uncertain act is retried.
- Material wait retains the body slot and polls the chest using the same core job.
  Whole-job deadline is 1..3600s (default 300); child acts are bounded at 10s.
  Stop, disconnect, presence replacement and body replacement fence continuation.
  A failed Stop or uncertain preview cleanup retains the slot until a successful explicit Stop. At saturated
  AIDE replay capacity, at most eight fresh Stop IDs per body are retained; after
  exhaustion the slot stays fenced and operator transport recovery is required.
  No automatic reconnect/recovery or durable job-resume claim is made.
- Cell progress is added only when the controller accepts the actual correlated
  adapter receipt. `placed` is confirmed mutation, `skipped` is observed already
  correct, `refused` counts failed target cells, and other cells remain pending.
  A rejected source/movement action may fail its current target without placing
  it. Semantic observation conflicts link the query receipt plus a `reason`.
  Uncertain sent effects remain unconfirmed, not invented success or rollback.
- `done:true` requires a settled controller, every cell verified, no cancellation
  or failed Stop. An admitted/started task is not done. Completion text is not
  evidence of a recognizable figure; plan, preview and critique the design first.
- There are at most 128 retained job IDs per bridge epoch and 32768 ordinary
  controller actions per job. No ID eviction or mutation replay is used to make
  room. A reserved safety Stop bypasses ordinary action capacity. At replay-cache
  saturation AIDE retains up to eight immutable emergency Stop IDs/results per
  body: a separate reserve for all 128 possible active builds and 256 other bodies.
  Only settled failures allow another fresh Stop attempt, never pending or confirmed
  Stops. Invalid/foreign Stops consume no reserve; no new motion or ID eviction.
  Job-level `failure` retains the failed action receipt and controller reason,
  including final unload failure when no pending cell remains. A thrown delivery
  triggers a scoped Stop, never a replay. A late rejection after confirmed Stop
  cannot resurrect custody or stop successor work.
  Per-cell evidence is paginated (64 cells), with a 32768-byte JSON-escaped result
  bound. Follow `next_cursor`; never treat only the first page as the whole job.

## Suggested embedding / approval port

Pass `buildApproval` to the host that embeds the Connector. Its synchronous call is:

    buildApproval({body, request, route}) -> null | {context, valid}

`request` is a detached normalized `{source, placements, revision, digest,
approval}`. Use `buildRequest` from `driver/src/creative-build-job.mjs` to compute
that same digest when recording owner approval. It orders cells using the typed
controller, translates a relative design explicitly, and hashes source + ordered
world placements + revision. Never mint approvals from this callback just because
an action requested one; match and consume the host's prior confirmation record.

`context` follows `minds/core/build-access.js`: `{moves, inventory_stacks, reach,
claim:{min,max}, pos, reserved:[{x,y,z}]}`. It is fresh trusted host state; reserved
covers every design cell. `valid()` returns strictly true only while the original
owner/session/claim revision/approval is still current. It is checked before each
operation and at Connector's final admission, not just when prompting/admitting.

The built-in CB-5 port implements it using authenticated adapter confirmations;
custom-port tests use explicitly arranged trusted approval fixtures. It does not accept a
model, raw receipt, server-rule override or arbitrary reducer event.

Ordinary build deliveries share a bounded serial dispatch lane across bodies,
rechecking endpoint pacing after each await. Emergency Stop bypasses that lane;
no local rejection or uncertain sent effect is automatically retried.

## Public actions and progress

`mc_build` uses a flat local envelope (not the ordinary wire `args` envelope):

    {body, source:{x,y,z}, approval, placements:[{x,y,z,block}], deadline_s:300}

Or supply `design` instead of `placements`:

    {body, source, approval,
     design:{revision:"cow-v1", origin:{x:0,y:78,z:0},
             cells:[{x:0,y:0,z:0,block:"minecraft:stone"}]}}

Design cells are relative integer positions; placements are world integer
positions. For a CB-1 artifact use `design:{revision:artifact.revision,
origin,cells:artifact.cells}` after `validateArtifact(artifact)`. The exact
`sha256:<hex>` revision and optional semantic `part` labels are accepted; the
digest is recomputed before projecting labels out of executor cells. Changing
geometry, palette or part labels without a new digest fails before approval or
effects. Origin changes retain the local revision but change the approval digest.
The native preview revision schema accepts that same identity unchanged.
Exactly one form is allowed, 1..4096 unique cells, within the current
typed palette and coordinate bounds, with no source overlap. The AIDE bridge
accepts bounded design frames up to 1MiB and 32768 decoded nodes; ordinary
adapter wire frames retain their 64KiB limit. Designs are not fragmented into
unapproved jobs. No persistent design-file lookup is used by this execution seam.

The initial act returns `{result:{source:"controller",job_id,...,done:false}}`.
Pull `mc_build_status` with `{body, job_id, cursor:0}` for the current result.
Each cell has an outcome and, when confirmed/refused, the actual receipt's
`{id,op,status,code}`. Unknown jobs/bodies fail closed. `missing_materials` contains
an actually observed shortage of the current required material; it is not a full
chest inventory claim. `remaining_materials` is the unverified design bill, not
necessarily missing stock. Read held items and partial counts truthfully.
Use ordinary `mc_stop {body,args:{}}` to cancel; its result is the actual stop
outcome, distinct from a controller progress projection.

## Verification

    node --test connector/test/creative-build.test.mjs
    node --test driver/test/creative-build-job.test.mjs
    npm --prefix driver run conformance -- --suite build

The existing build suite includes CB-3's approved 24-cell, two-material notched
chest build through the production Connector, exact receipt-ID matching,
repeat/skips, conflict/non-done, owner packet + RCON world checks and per-material
source/hand/world/item conservation with a retained-source-extra-item negative
control. Heavy Paper gates stay local/main-sharded, not added to PR smoke.
Offline fixtures are authored protocol simulations, not physical evidence.
