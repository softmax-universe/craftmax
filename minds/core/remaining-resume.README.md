# Remaining-family observed reconciliation (Part of #56)

`remaining-resume.js` is an opt-in pure JSON controller shared by public core
`step` and the separate `smallJobsStep`. Build #211 and haul #230 keep their own
controllers; legacy behavior is unchanged without `resume.context`.

## Required invariants

- Persist returned memory (including immutable original binding and goal/baseline)
  BEFORE dispatching its actions. Do not regenerate a baseline on recovery.
- Only the host supplies authenticated context. Neither raw chat, model output nor
  arbitrary wire fields grant claim/custody authority. This is a host seam, not a
  partner wire change or a delivered production lease service.
- The host enforces exclusive custody of the helper inventory, fixed goal cells
  and mine destination inventory continuously from admission through disconnect
  and recovery. No other players/helpers/hoppers/plugins may write them. A new
  container at the same position, double-chest alias changes, region replacement
  or writer access changes MUST change `custodyRevision`. No numeric conservation
  equation can detect a coordinated external write that preserves every total.
- A fresh session requires a successful `mc.stop` acknowledgment before any work.
  Old results never advance the job, even with checkpoint sequence rollback.
  Missing/failed stop stays fenced. `body.gone` permanently latches terminal;
  only `transport.disconnected` is resumable.
- Original age, claim and custody revisions bind admission, not the last reconnect.
  Expired/missing/reversed/changed binding asks for a fresh instruction. Semantic
  bans and consumed job IDs survive. Failed jobs never downgrade into legacy jobs.
- All adapter permission/reach/moderation/owner-away checks still apply. No provider
  or model is selected; the test host uses the existing recorded-reply port, with
  zero model calls required by these typed deterministic jobs.

## Suggested host mechanism

Before `job.start`, send `resume.context` with this exact payload:

    {
      createdAtMs: 100,
      claimRevision: 'owner-claim-generation',
      custodyRevision: 'exclusive-world-inventory-generation',
      session: 'unique_route_1',
      claim: [{min: {x:-5,y:70,z:-5}, max: {x:30,y:90,z:5}}],
      owner: 'p_owner',
      ops: ['mc.query','mc.goto','mc.view_container','mc.dig','mc.place',
            'mc.store','mc.stop','mc.reply','mc.follow']
    }

All events include `body`. Session tokens use 1..32 ASCII letters/digits/`_`/`-`,
are never reused, and at most128 are retained (no eviction). Claim bounds are
inclusive. Small-job context cannot widen its original configured owner, claim or
ops. This slice's item routes are fly/allay routes above/beside cells, NOT walking
mine/haul replacements or a golem reach claim. The host must not opt walking bodies
into this context. Movement remains ordinary permission-checked adapter actions. A fresh accepted
`mine.context`, `build.context` or `haul.context` after completion releases this
controller; active work/recovery/stop cannot be stolen by another controller.

On a new connection/runtime/server route, drop ALL old queued actions and send
`body.appeared` with exact payload:

    {session:'unique_route_2', nowMs:200, maxAgeMs:100,
     claimRevision:'owner-claim-generation',
     custodyRevision:'exclusive-world-inventory-generation'}

The host supplies clocks/age policy; no ambient time is read. Stop/reply are exempt
from the task slot. Fresh route IDs fit the128-character action-ID cap for a
72-character body and safe-integer sequence. Host wire mapping supplies deadlines
<=60s. Follow chunks use <=4s (or the configured smaller small-job deadline).
New small-job intent replaces active intent only through an acknowledged stop;
latest intent wins while stopping (including a late wait). A wait during recovery
cancels original resumption but cannot bypass the stop. Owner-offline state clears
queued replacement and stops without automatic resurrection. Disconnect drops a
queued replacement; consumed IDs remain consumed.
A stopped/done/help/unsupported job re-arms through stop but never restarts; a new
job then requires fresh `resume.context` and a previously unused job ID.

## Per-job reconciliation

- `mine {box,drops_to}`: bounded <=96-cell box entirely inside one claim and a
  distinct destination inside the claim but outside the box. Initial empty hand,
  complete initially visible source basis and destination totals are persisted
  before the first dig. With the existing reference query, all initial box cells
  must be visible non-air blocks; an initially omitted/air/occluded box cell asks
  for help, not an invented initial block count. Every cycle reads current hand,
  routes back to the source box minimum before its sparse nearest-block query,
  then visits the destination for current contents. Queries at a distant
  destination cannot stand in for source observations. The real query omits
  air AND occluded blocks. Omission ALONE never grants progress: per item require
  `initial source cells no longer positively present = hand + destination delta`.
  Under continuous exclusive custody and deterministic one-item drops, actual
  removed cells are a subset of missing original cells, while actual item gain
  equals actual removed cells. Equality proves every missing source cell removed;
  an occluded intact cell without its item witness fails closed. No synthetic air
  entries are added to the observations and no receipt count supplies the witness.
  Positive query and `mc.state.scan` hazard sightings share one retained fence
  even when later sparse queries omit them. Adjacent fluids/special blocks stop approach or an active dig
  through the stop barrier; goal/inventory custody does not authorize ignoring
  newly visible adjacent hazards. Unrelated destination totals must not change. Store observed cargo before the
  next dig. Order stays top-down; mixed materials and partial stores reconcile
  without a receipt accumulator. The safe palette is the existing reference
  deterministic one-item block palette (including the small-job oak-log fixture); special blocks/adjacent hazards ask for
  help. Large/occluded boxes fail closed, not silently skip invisible cells.
- `move-block {from,to,block}`: original source must be positively observed with
  the block and hand must be empty. A positively occupied destination refuses. An
  omitted destination is recorded as UNKNOWN, not air; placement remains an
  ordinary server-checked action that cannot overwrite a block. Persist this
  basis before digging. Both immutable endpoints remain hazard-check targets,
  including the ordinarily omitted destination and a source already dug; query
  evidence of adjacent lava stops before placement just like state evidence. Then
  observed source/destination/hand must account for EXACTLY one block. Missing
  source + one observed cargo continues to placement; positively correct
  destination + empty hand completes ONLY after this job admitted a placement
  from witnessed cargo. This retained admission witness is not a success receipt
  or progress counter: destination evidence and conservation still determine
  completion. Without it, an occluded source and preexisting destination cannot
  falsely complete. Source intact + empty hand continues to dig. Never trust old
  `dug`/plan/cursor flags. An unseen/occluded completed destination asks for help.
- `collect {block,count}`: fix <=64 original visible in-claim candidate cells and
  initial same-material hand count before first dig. Goal cannot grow with later
  scan candidates; initial hand plus requested count must fit one stack. Current
  missing-source count must equal current hand gain under the same exclusive
  custody proof; omission without gain asks for help. Derive `cleared` anew and
  return to the bound owner only after all selected cells are accounted for.
- `come {}`: after stop, wait for a NEW host-normalized `mc.state` with helper
  `pos` and trusted `owner:{online,pos}`. Current proximity completes; otherwise
  ordinary `mc.goto {player,r:2}` approaches. A goto receipt alone does NOT prove
  proximity to a moving owner: another fresh state is required.
- `follow {}`: after stop require the same fresh owner/helper observation. Only
  online-owner state starts/renews a bounded ordinary `mc.follow`. Normal
  `timed_out/deadline` with position evidence also returns to fresh-state renewal. No remembered
  path or old arrival receipt is resumed. Offline-owner state stops without
  automatic resurrection; no owner-return/away-policy clearance is claimed.
- `wait {}`: no remaining physical work. A reconnect only stops/re-arms; it does
  not restart old intent or emit a movement.
- `give`: remains explicitly unsupported/no mutation pending #180. Recovery must
  preserve inventory; all valid resource IDs (including non-block items) retain
  the explicit unsupported response at admission and preemption. No fictitious
  transfer or invented action contract.

Query and container evidence must be current authoritative results of the emitted
correlated actions. As elsewhere, the trusted host must preserve per-helper event
serialization and not synthesize stale receipts under new IDs. For movement,
`owner.pos` is a host-normalized authenticated observation, not a new wire field.
Collection's final return also requires fresh online-owner/helper proximity.

## Evidence boundaries

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs \
      node --test minds/test/remaining-resume.test.js

The offline host omits air, bounds range to16 blocks and output to256 candidates,
and supports explicit occlusion omissions; it is not a full Paper ray-tracer. It
never synthesizes air observations. Distant-destination lost-store cases and
missing-gain/occlusion/truncation negatives exercise those limits. It runs frozen twice-executed steps, twenty seeded active-action
uncertainty trials per finite/running family with committed/uncommitted outcomes,
terminal wait/give reconnect trials, current-world/holdings comparison, conservation,
no duplicate block mutations, retained bans/IDs, stop/terminal/authority negatives.
Short jobs have fewer than twenty DISTINCT actions; the twenty seeded trials sample
with replacement. These tests are reducer/checkpoint simulations, NOT actual
connection drops, runtime SIGKILLs, Paper server restarts or300 physical helpers.
The original three #56 acceptance boxes remain open. Leaf B owns durable outbox +
real per-job/per-fault matrix; leaf C owns physical recovery/scale. No production
claim/custody/away host, launch gate, model measurement or new adapter is delivered.
