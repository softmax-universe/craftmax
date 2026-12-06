# Observed-state haul (second partial slice of #56)

Opt-in pure public `initialMemory` / `step` controller. Legacy haul is unchanged
without `haul.context`. This is not a production host, durable runtime, automatic
owner-away policy, complete fault matrix or fleet recovery implementation.

## Custody prerequisites — not wire or model authority

Before each typed `job.start {id,kind:'haul',params:{from,to,item?,count?}}`, the
trusted host supplies, for this body:

    haul.context {
      createdAtMs: 100,
      claimRevision: "authoritative-owner-world-claim-generation",
      custodyRevision: "exclusive-distinct-container-lease-generation",
      session: "fresh-host-route-id"
    }

These are internal normalized inputs, not partner wire fields. Original time and
both revisions are bound once at admission, never refreshed by reconnect. The
current wire supplies neither revision. Do not fabricate them from text/chunks.
The host must authenticate the same owner/world/body and both container identities,
prove that source and destination are distinct inventories (not two halves of the
same double chest), and hold exclusive access to their contents and the helper's
hand throughout baseline acquisition, work, disconnection and recovery. This
includes players, hoppers, other helpers, container replacement and plugin writers.
Lost custody, ambiguous inventory identity or changed contents require a new
instruction, not a regenerated baseline. Aggregate totals cannot distinguish an
external conservation-preserving source-to-destination transfer from the helper's
own work. The fixture controls these prerequisites; production enforcement and
lease delivery are NOT implemented here. Do not enable this seam without them.

`session` is a fresh 1–32 character ASCII alphanumeric/underscore/hyphen host route
ID (e.g. 128-bit random hex); at most 128 sessions are retained without eviction.
Every action, including stop, includes it. The host must checkpoint admission,
session fences, immutable baseline/goals and reducer state before dispatching
new actions. Never roll back known terminal events, bans or consumed job IDs.

## Baseline, fixed goal and current evidence

An initial inventory query requires an empty hand. The controller navigates to and
reads both containers before its first mutation. It records their complete
per-item totals and fixes the goal once, selecting source slots in ascending slot
order subject to `item` and `count` (default: all initial source items). A restart
before that baseline is safe only because no transfer may have been dispatched.
Once any take can be sent, the durable baseline MUST already exist.

Before every next transfer, re-read current hand, source and destination. For each
item, require all of:

    delivered = current_destination - baseline_destination
    0 <= delivered <= fixed_goal
    0 <= current_hand <= fixed_goal - delivered
    current_source = baseline_source - delivered - current_hand

Unrelated item totals must therefore remain unchanged. Missing, extra or removed
items, malformed/duplicate slot evidence, unrelated hand stock, refused actions,
contradictory receipts or a semantic ban stop for owner help. No automatic model
replan exists. Store only the observed hand at the original destination; otherwise
take at most one stack of the fixed remaining goal. Every transfer is followed by
fresh reads, not a sum of remembered receipt counts. Partial take/store counts
are supported. `moved` is the current verified destination delta and `total` is the
fixed goal, never old plus new progress. Completion requires the full goal in the
destination, empty hand and conserved source totals.

## Reconnect barrier and lifecycle

Deliver `transport.disconnected` for lost routes, never `body.gone`. The latter
permanently latches kill/removal/death/withdrawal. After authenticating the fresh
route and real same-body appearance, supply:

    body.appeared {
      session: "new-host-route-id", nowMs: 200, maxAgeMs: 1000,
      claimRevision: "authoritative-owner-world-claim-generation",
      custodyRevision: "exclusive-distinct-container-lease-generation"
    }

The host must discard all old unsent work and fence events by transport generation.
Only a new `mc.stop` is emitted until its exact `done/stopped` result. Failed stops,
stale IDs, ticks, replacement jobs, duplicate sessions or malformed context cannot
release the barrier. Duplicate disconnects keep eligibility; terminal events win.
A changed claim/custody, clock reversal or expired original admission stops then
asks once, with no container reads or transfer. Configured maximum age is supplied
by the host, not chosen here. After authorized stop, discard cursor, predicted hand
and progress caches; preserve the immutable baseline/goals, bans and seen IDs.
Reconcile all three holdings from ordinary fresh evidence.

For a completed, stopped or help-needed haul, a fresh authenticated appearance
also uses the stop barrier but never resumes that old job. After its successful
stop, the host must supply a fresh `haul.context` and a new job ID. Malformed or
reused sessions, repeated disconnects and terminal body latches cannot bypass
this barrier; known bans and consumed IDs remain retained.

Hosts retain current permission/presence/kill policy; returning owners are not
automatically authorized by this reducer. The 600-action limit is retained across
recoveries, so repeated failures cannot create an unbounded loop.

## Verification and limits

    node --test minds/test/haul-resume.test.js
    CRAFTMAX_HAUL_RESUME_PAPER=1 node --test evals/jobs/haul-resume-paper.test.mjs

The first command freezes and twice-executes pure steps; twenty seeded action
boundaries each test committed and uncommitted uncertainty. These are reducer
simulations, not live process kills. Safety cases cover original age/revisions,
stale receipts, stop/terminal fences, counts, session caps, bans and routing.

The second command requires an owned disposable Paper and `demo/server.sh env`.
Four narrow cases: uninterrupted; proxy-dropped committed take/store results;
owned server restart after lost store. A fixed 65-dirt goal crosses two trips.
Independent owner-container packets, per-slot RCON, equipment/hand and absent
item entities verify source dirt1/stone3 and destination dirt70/glass7: all original
81 items accounted for, with exactly 65 taken/stored. The host restores JSON from
before the uncertain receipt; it is NOT killed by SIGKILL. No real 20-per-job/fault,
durable host, other-family or 300-helper claim is made. Recorded model ports remain
unchanged; this deterministic controller makes zero model requests.
