# Forestry reference skill

`initialForestryMemory(body)`, `forestryStep(event, memory)` and the pure
`forestryTree(blocks, base, claim)` classifier are exported from `./index.js`.
This is an opt-in reference skill, not owner-chat/menu or product-host integration.
It has no model or host I/O. `node --test minds/test/forestry.test.js` exercises a
simulated block/inventory world; that is not physical Paper/client evidence.

Host protocol:

1. Supply trusted `forestry.context` with `{claim:{min,max},pos,moves,reach,ops}`.
   Walking hosts may also supply `width` (0.4..1.4, default 0.6); golem fixtures
   use 1.4 to select the offset, four-block platform rather than a narrow stair.
   `moves` is `walk` or `fly`; `reach` is 3..4. Required advertised operations are
   `mc.query`, `mc.goto`, `mc.dig`, `mc.place`, `mc.pickup`, `mc.stop`. Context is
   not model output. The host retains normal live claim, owner and capability
   enforcement at every dispatch; a stored claim is not a lease.
   `atomicLogGuard: true` is an optional TRUSTED host assertion, only for an
   adapter that atomically refuses log digs adjacent to build markers/hazards
   at commit (including after protection callbacks). The reference Paper
   `BlockWorld.check` supplies that restrictive guard for ALL log digs using
   existing `unbreakable` refusal; no hidden neighbor values are disclosed.
   Never set this for an unqualified/native adapter. Without it, every cut
   requires all neighbors in the same current observation, not merged old air.
2. Submit `job.start` with `{id,kind:'forestry',params:{base:{x,y,z}}}`. Base is a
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
5. On `transport.lost`, discard the former session queue. Reattach only the same
   authenticated body/generation with trusted `job.resume {pos}`. Stop is the
   first new-session action; fresh observations gate reuse of confirmed dirt.
   Do not resume a replacement body by reusing its display name.

The heuristic requires natural soil, at least two vertical same-species logs,
and matching leaves next to the column tops. It refuses adjacent planks, slabs,
stairs, doors, trapdoors, torches or glass, and obvious fluids/storage hazards.
It recognizes single columns and square 2x2 spruce/jungle/dark-oak trunks, cuts
all selected columns top-down and replants each original base cell using only a
carried matching sapling. No available sapling is a successful harvest without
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
There is no automatic claim that uncertain native work was undone.

Physical integration still requires a reference Paper forestry fixture and
exact-head CI/review before this proposal can be marked shipped. The native
client adapter's restricted placement palette is not widened by this module.
