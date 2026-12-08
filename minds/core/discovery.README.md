# Bounded resource discovery (pure reference controller)

`step` in `index.js` routes trusted `discover` jobs to `discoveryStep`. This is an
opt-in reference seam, not a new wire action, chat skill, or production host.
Legacy mine/collect/explore behavior is unchanged. No buried-block lookup, model
call, native terrain mutation bypass, or automatic tunnel digging is added.

## Host contract

Required invariant: the host owns current claim/capability authorization, serial
execution, observation freshness, exclusive inventory custody and physical route
attribution. It must persist memory before dispatch, discard old outbox work on
reconnect, translate ordinary `mc.*` actions/results, and stop immediately on
revocation. It may not turn a requested route or arrival endpoint into evidence
that a route was walked. Without the evidence below, discovery fails closed.

Suggested mechanism: normalize authenticated movement telemetry into ordered foot
cells and enrich the correlated `mc.goto` result with `evidence.walked`. A host
without that producer must not enable this controller. The current Paper/client
wire goto receipt alone does not contain this witness; this PR proves the pure
controller, not a live traversal producer or physical restart acceptance.

1. Supply `discovery.context` with exactly `{claim: {min,max}, pos, revision,
   session, budget}`. `pos` is the current integer foot cell. `revision` binds the
   authoritative claim/custody scope; `session` is a unique route generation.
   Both tokens use `[A-Za-z0-9_-]{1,32}`. A context is consumed once at admission.
   Existing active controllers cannot be stolen. The host must only grant a
   grounded, supported walking actor with query/goto/dig/stop capabilities.
2. Start `{id, kind:'discover', params:{block,count,waypoints}}` through the usual
   `job.start`. `waypoints` is a trusted, finite exploration itinerary of at most
   256 integer foot cells, not ore coordinates or a claim that edges exist. Each
   successive leg must be a cardinal neighbor, with at most one cell of ascent
   or descent. It can revisit branches. Detours, jumps, teleports, diagonal legs,
   and missing traversal evidence stop safely rather than inventing edges.
3. Ordinary query results use `evidence:{what:'nearest_blocks',blocks:[{pos,block}]}`
   and `{what:'inventory',inventory:[{item,count}]}`. Only fresh visibility-filtered
   blocks may appear in nearest-block evidence. Cached chunks, opaque-ray hits
   behind the first solid block and raw planner suggestions are not observations.
   No target-coordinate query is emitted. A fresh inventory query before each dig
   (followed by a fresh visibility query) establishes its pickup baseline; another
   inventory query after an exact broken-block receipt must show positive gain.
   Pre-carried stock, walking pickups and predicted `held` receipt fields never
   count. Inventory must be exclusively attributable to this actor during each
   baseline/dig/pickup cycle; it is not a proof against arbitrary external writers.
4. A successful goto must contain exact destination foot `evidence.pos` and
   `evidence.walked:[previousFootCell,destinationFootCell]`, from observed motion
   of this same action/body/session. The one-cell conservative leg deliberately
   rejects longer paths; subdivide the host's itinerary into actual cell legs.
   Return goto results must likewise prove traversal of an already recorded edge.
5. `job.stop`, owner loss, departure, session close and matching `mc.stuck` fence
   continuation with `mc.stop`. Late results cannot advance the job. `body.gone`
   and `safety.kill` permanently invalidate this body. `discovery.return` latches
   during an action and returns on the next safe observation boundary.

## Bounds and memory

`budget` has exactly `horizontalRadius` (0..64), `verticalRadius` (0..32),
`maxReachedPerSegment` (1..128), and `maxRetained` (1..256). Horizontal distance is
Euclidean in XZ, vertical distance is absolute Y. The origin is fixed at admission;
its radius box is intersected with the original claim, including asymmetric claim
edges. Every outbound target and every walked point must pass these bounds.

A search currently runs one bounded work segment. `segmentSpent` reserves one
unit before each outbound leg, including revisits and uncertain interrupted legs;
the origin is the initial anchor rather than a charged leg. `totalSpent` and the
segment reservation never reset when that execution resumes. Return legs do not
spend exploration units or add unexplored nodes. No implicit new segment or
budget top-up exists; another search needs a new owner job and fresh context.
`nodes` retains the origin and all reached foot cells without eviction, capped by
`maxRetained`; `edges` only adds witnessed cardinal traversals. BFS over those
edges returns to origin, never geometric proximity between branches. `supports`
conservatively retains endpoint floors and stair/riser support columns for every
recorded edge, including the origin floor. Those blocks cannot be dig targets.

A search that reaches a spatial, reached-area, retained-area, or itinerary bound
keeps the original `job.params` and `{code:'search_exhausted'}` in `job.blocker`,
then attempts its walked return. After returning, status is `needs-help`, not a
false success. A failed return adds `returnBlocker` without erasing exhaustion.
A successful pickup goal returns on the same graph and becomes `done` only at
origin. The controller also has a lifetime 1,024-dispatch safety limit.

## Resume and verification

After `transport.disconnected`, a running execution is `paused`. Normalize fresh
host state as `discovery.resume:{session,revision,pos}`. A new session and matching
original revision/last confirmed foot cell are required. A successful new stop
barrier precedes fresh inventory/world reads. No edge, origin, claim, spent unit,
retained area, pickup progress, or goal is reset. An uncertain dig/pickup requires
help instead of replay; unknown movement cannot supply an edge. A terminal job
can rearm its route through the same stop barrier without reviving old execution;
new work still needs fresh context and a new ID.

`node --test minds/test/discovery.test.js` covers caps, frozen-input deterministic
steps, serialization-equivalent resume, branch traversal, missing witnesses,
floor/stair refusal, exhausted-blocker retention, fresh LOS/pickups and lifecycle
fences. `npm --prefix minds test` includes purity lint and unchanged core golden
replay; `bash scripts/check.sh fast` checks the offline regression tier. These are
offline reference proofs, not Paper/native traversal or durable SIGKILL proof.
