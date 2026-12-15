# Offline decision principles

Required invariant: strategy memory is advisory, owner/world-private, and cannot
create owner delegation, claim/material authority, work receipts or model activity.
No runtime, adapter, scheduler or tactical executor imports this module yet.

`DecisionPrinciples` in `principles.js` keeps at most 32 principles, eight structural
supporting episodes per principle and a 2..8-cycle stasis window (default three).
Evidence contains episode IDs, day/cycle, macro-job, principle ID, resource delta
and goal delta, not chat or world prose. Rationale is deliberate host-supplied text
(max 256 characters), not distilled model output. Deltas are signed host-measured
progress in stable units; thresholds default to resource <=1 and goal <=0.01.
Both must be non-increasing over consecutive cycles and end below their floors.
Flat zero output is stasis; healthy production or continuing goal progress is not.
A missing cycle or a different principle/job resets the window. Duplicate/backward
cycles and backward days cannot contribute; unknown principles never become facts.

Suggested host use:

1. Construct with `{owner, world}` from authenticated host identity. Explicitly
   `add({job, rationale, alternative, evidence}, context)` with a supporting episode
   naming the next `principle:N`. The store returns that ID. Alternatives are either
   null or an explicitly supplied `{job, rationale}` with a different macro-job.
2. Call `observe(episode, context)` only at day/night boundaries or milestones.
   Three stagnant cycles revise the principle to the supplied alternative, carrying
   the complete triggering evidence. Without an alternative (or at capacity), the
   principle retires. No speculative replacement or unbounded history is generated.
3. `recommend(context)` returns the first active principle whose job appears in the
   current host's `allowedJobs`, or null. This is an advisory allocation suggestion,
   not `mc.*` dispatch. Actual execution must use the existing owner/claim/kit/Stop
   admission and recheck custody after every callback.
4. Explicitly `save(path)` outside ticks under the host's existing single-writer
   exclusion. It writes a private temporary file then atomically renames it. Load is
   bounded to 256 KiB and validates version, structure, evidence and owner/world.
   Save/load failures propagate. Atomic replacement is not fsync/power-loss or
   multi-process recovery proof. No automatic reload, retries, timers or file paths
   are derived from memory. Host-provisioned paths must be ordinary local files.

All update/recommend calls require fresh trusted context: `{enabled:true, owner,
world, actor, ownerOnline:true, stopped:false}`. A delegate additionally requires
`delegation:{enabled:true, epoch, delegates, dataClass:'adult'}` (or explicit
`allowMinors:true`) and matching `delegationEpoch`. No context or delegation is
persisted. Restore cannot resume work, renew delegation or clear Stop. The host
owns the authenticity/freshness of these fields, exactly as other reference minds.

Token-activity-timeout invariant: this module has no model port, model calls, token
callbacks or timeout overrides. Its synchronous bounded observation/recommendation
path cannot keep an idle model stream alive. Any future model-assisted principle
proposal must remain outside ticks and use the unchanged `minds/model-port` limits;
this slice neither implements nor qualifies such a proposal path.

Verification:

    node --test minds/strategy/test/principles.test.js
    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test

The multi-day fixture is a pure simulation: decreasing wood/goal progress while
night threat rises, with an explicitly selected iron/shield alternative. It verifies
new principle emission, evidence preservation across checkpoints and advisory job
shift on day one (within two game days). It does not infer the defense policy from
threat data. Paper-backed resource/threat observations, real helper allocation,
production persistence/scheduling and the idea's multi-day Paper acceptance remain
deferred. No Paper or live-model success is claimed.
