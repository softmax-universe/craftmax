# Forestry reference skill

`initialForestryMemory(body)`, `forestryStep(event, memory)` and the pure
`forestryTree(blocks, base, claim)` classifier are exported from `./index.js`.
This is an opt-in reference skill, not owner-chat/menu or product-host integration.
It has no model or host I/O. `node --test minds/test/forestry.test.js` exercises a
simulated block/inventory world; that is not physical Paper/client evidence.

Host protocol:

1. Supply trusted `forestry.context` with `{claim:{min,max},pos,moves,reach,inventorySlots,ops}`.
   `inventorySlots` is the body's actual carried-slot capacity (1..36), not a
   model guess. Supplies preflight reserves empty slots for every remaining log
   while retaining original dirt/sapling room for full scaffold recovery. It
   conservatively avoids assuming opaque existing log stacks can merge; a tight
   inventory on resume can therefore require unloading before further cutting.
   Walking hosts may also supply `width` (0.4..1.4, default 0.6); golem fixtures
   use 1.4 to select the offset, four-block platform rather than a narrow stair.
   `moves` is `walk` or `fly`; `reach` is 3..4. Required advertised operations are
   `mc.query`, `mc.goto`, `mc.dig`, `mc.place`, `mc.pickup`, `mc.stop`. Context is
   not model output. The host retains normal live claim, owner and capability
   enforcement at every dispatch; a stored claim is not a lease.
   `atomicLogGuard: true` is a required TRUSTED host assertion, only for an
   adapter that atomically refuses log digs adjacent to build markers/hazards
   at commit (including after protection callbacks). The reference Paper
   `BlockWorld.check` supplies that restrictive guard for ALL log digs using
   existing `unbreakable` refusal; no hidden neighbor values are disclosed.
   Never set this for an unqualified/native adapter. Without it, forestry
   refuses before any mutation: even one complete scan can become stale.
   Required invariant for scaffolding: `scaffoldCustody: true` means the host
   holds exclusive writer custody over every scaffold cell until cleanup is
   confirmed, across pause/disconnect. An owner claim or matching dirt alone
   does NOT establish this. Without that assertion the skill refuses any job
   needing a scaffold before placement. The disposable single-writer fixture
   supplies this condition; a production lease/protection producer is NOT
   implemented here. Suggested mechanism: a trusted host lease that fences
   all competing writers (including player edits and protection callbacks).
   Before releasing/losing that lease, discard the old dispatch queue, send
   `forestry.custody_lost`, await Stop, and retain the ledger for owner help.
   The reducer permanently fences those entries, including identical dirt
   replacements; it cannot discover silent ABA edits from block material.
   `treeCustody: true` separately asserts exclusive writer custody over the
   observed trunk and original root-soil cells from discovery through planting,
   including reconnect and native protection callbacks. It is required for
   replanting and for retrying an uncertain cut when the original log is still
   observed. Without it, equal log material remains uncertain, never replayable,
   and replanting refuses. This prevents soil changes between scan and commit;
   material checks alone are not an identity/stability guarantee. The same
   disposable single-writer fixture establishes this; no production producer is
   provided. `forestry.custody_lost` revokes BOTH custody assertions; the host
   fences/discards queued work before any competing edit, then retains memory.
   Revocation permanently retires that job's mutation authority, even without
   scaffold entries; Stop, checkpoint restore or same-body resume cannot renew it.
   Revocation before the first job also invalidates cached admission context;
   a new job requires fresh trusted authority, never the revoked context.
2. Submit `job.start` with `{id,kind:'forestry',params:{base:{x,y,z}}}`. Every
   new job after completion/cancellation requires a fresh trusted context with
   current position, claim and custody assertions. Revocation applies even
   between jobs; body retirement also applies before the first job.
   Base is a
   positively observed bottom log, not an arbitrary mining box. Feed correlated
   normalized `mc.result` and `mc.state` events back to the step.
3. Persist the WHOLE returned memory atomically before dispatching actions,
   including `pillar_blocks` pending placement intentions and correlation IDs.
   Serialize one actor/queue per body. This module does not provide the host's
   durable writer, exclusive custody or process-restart integration.
4. On `job.pause` / `job.cancel`, discard old queued actions and dispatch Stop.
   Cleanup waits for its acknowledgement AND a subsequently received `mc.state`
   position; never feed a queued pre-Stop state as that fresh observation. Cancel
   never continues harvesting or replants; pause cleans up before settling.
   A trusted interrupt payload may name `undispatched: <correlation_id>` ONLY
   when the host durably removed that exact current action from its unsent queue
   before native admission. This distinguishes safely discarded cleanup from a
   genuinely lost receipt. Never assert it for sent/possibly sent work, from
   model output, or merely because no receipt arrived. With no such proof the
   default retains mutation uncertainty. Ledger changes still precede dispatch.
5. On `transport.lost`, discard the former session queue. Reattach only the same
   authenticated body/generation with trusted `job.resume {pos}`. Stop is the
   first new-session action; fresh observations gate reuse of confirmed dirt.
   If lower supports are occluded, clean with individual fresh receipts first,
   then rebuild under the same exclusive custody, rather than reuse unseen
   footing. An incomplete scaffold is cleaned and rebuilt through fresh inventory,
   ground approach and supported-stance preflight; reconnect never skips these.
   A pending placement clears only on explicit air after Stop; visible
   dirt remains uncertain and never becomes owned just because it matches.
   Do not resume a replacement body by reusing its display name. `body.gone`
   permanently retires this memory; unresolved cleanup remains an owner-help
   obligation, never authority transferred to a replacement body.

The heuristic requires natural soil, at least two vertical same-species logs,
and matching leaves next to the column tops. It refuses adjacent planks, slabs,
stairs, doors, trapdoors, torches or glass, and obvious fluids/storage hazards.
It recognizes single columns and square 2x2 spruce/jungle/dark-oak trunks, cuts
all selected columns top-down and replants each original base cell using only a
carried matching sapling. The observed original root soil type is retained and
must still match before sowing; this is not hidden per-block provenance or ABA
detection for soil. No available sapling is a successful harvest without
replanting. A replacement soil or occupied base is never dug to force planting.
This is a local heuristic, not proof of natural provenance. Branched crowns,
partial observations and walking trees beyond bounded access are conservative
refusals; there is no hidden-block search or inference that omitted cells are air.

Walking access uses a three-block stair for narrow bodies; the wide-body plan
uses four dirt blocks, including a side-attached upper platform extension.
The bound is four live ledger entries; pause cleans and may rebuild access
on resume, so cumulative placement receipts can exceed four.
Every navigation receipt is checked from its actual floored cell, not treated
as an exact arrival. Reach, observed footing and fresh target/neighbor coverage
still gate cuts. Confirmed dirt is removed in reverse supported order. Flying
capability uses ordinary bounded navigation without gratuitous scaffold.

Classification requires explicit observations of every face-adjacent trunk
cell, including upper termination. Up to eight bounded lookout moves may gather
missing coverage, using only observed natural-soil supports for walking goals.
Every cut starts a fresh coverage pass; omitted cells never mean air. Paper's
nearest-block query now includes ray-visible air adjacent to visible logs and
at bounded recent mutation targets. Periodic state scans remain non-air only.

Recovery deliberately distinguishes confirmed dirt from uncertain placement.
Only an exact `air -> dirt` placed receipt makes a scaffold entry eligible for
automatic digging. A lost placement receipt leaves its entry pending, cleans
other confirmed scaffold where safe, and reports `needs-help`; seeing dirt alone
cannot prove who placed it. Lost dig receipts require explicit air/original-log
observations. Paper's bounded recent-target cache can provide visible air after
a reconnect to the same live body; adapter/body replacement or occlusion may
still require owner assistance. The cache is not a durable receipt journal. Unknown/removal/replacement obligations are retained rather
than reported cleaned, and prevent another job from overwriting the ledger.
There is no automatic claim that uncertain native work was undone. A lost,
failed or malformed pickup receipt is an unresolved inventory mutation, not a
reason to emit another untargeted pickup. Its original action identity remains
in memory and requires owner reconciliation; cell scans cannot settle it.
The confirmed pickup/no-item stage is also durable: reconnect resumes inventory
and planting rather than issuing another untargeted collection.
If cleanup itself becomes uncertain while another effect is still unresolved,
the earlier full action/correlation/phase is retained in `unresolved_effects`.
Known scaffold may still be cleaned, but these additional obligations require
owner reconciliation and block completion, further harvesting and new jobs.

Physical qualification is opt-in: `CRAFTMAX_FORESTRY_PAPER=1 node --test
evals/jobs/forestry-paper.test.mjs` on an owned disposable Paper server. It
checks server/client blocks, restored host checkpoints, admitted in-flight cuts,
scaffold conservation and matching replanting; RCON is setup/grading only.
This is reference evidence under exclusive scaffold custody, not a production
host/protection lease producer. The native client adapter's restricted placement
palette is not widened by this module.
