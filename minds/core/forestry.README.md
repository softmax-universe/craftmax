# Forestry reference skill

`initialForestryMemory(body)`, `forestryStep(event, memory)` and the pure
`forestryTree(blocks, base, claim)` classifier are exported from `./index.js`.
This is an opt-in reference skill, not owner-chat/menu or product-host integration.
It has no model or host I/O. `node --test minds/test/forestry.test.js` exercises a
simulated block/inventory world; that is not physical Paper/client evidence.

Host protocol:

1. Supply trusted `forestry.context` with `{claim:{min,max},pos,moves,reach,ops}`.
   `moves` is `walk` or `fly`; `reach` is 3..4. Required advertised operations are
   `mc.query`, `mc.goto`, `mc.dig`, `mc.place`, `mc.pickup`, `mc.stop`. Context is
   not model output. The host retains normal live claim, owner and capability
   enforcement at every dispatch; a stored claim is not a lease.
2. Submit `job.start` with `{id,kind:'forestry',params:{base:{x,y,z}}}`. Base is a
   positively observed bottom log, not an arbitrary mining box. Feed correlated
   normalized `mc.result` and `mc.state` events back to the step.
3. Persist the WHOLE returned memory atomically before dispatching actions,
   including `pillar_blocks` pending placement intentions and correlation IDs.
   Serialize one actor/queue per body. This module does not provide the host's
   durable writer, exclusive custody or process-restart integration.
4. On `job.pause` / `job.cancel`, discard old queued actions and dispatch Stop.
   Cleanup waits for its acknowledgement. Cancel never continues harvesting or
   replants; pause cleans up before settling, and can be resumed.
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

Walking tall-tree access uses three plain dirt blocks as a two-step staircase,
not an impossible jump/place into occupied feet. It places supported blocks,
ascends, cuts within conservative whole-cell reach, returns to ground and removes
its confirmed dirt top-down. At most three scaffold coordinates are live (below
the four-block limit); reconnect reuses them rather than replaying placements.
Pause/resume may rebuild from the recovered carried dirt. Flying capability uses
ordinary bounded navigation, without gratuitous scaffold. Radius-one arrival is
validated conservatively: if the receipt does not establish the requested cell,
the skill stops rather than assuming it is standing safely on the platform.

Recovery deliberately distinguishes confirmed dirt from uncertain placement.
Only an exact `air -> dirt` placed receipt makes a scaffold entry eligible for
automatic digging. A lost placement receipt leaves its entry pending, cleans
other confirmed scaffold where safe, and reports `needs-help`; seeing dirt alone
cannot prove who placed it. Lost dig receipts require explicit air/original-log
observations. Paper's nearest-block scan omits air, so ambiguous cuts may require
owner assistance. Unknown/removal/replacement obligations are retained rather
than reported cleaned, and prevent another job from overwriting the ledger.
There is no automatic claim that uncertain native work was undone.

Physical integration still requires a reference Paper forestry fixture and
exact-head CI/review before this proposal can be marked shipped. The native
client adapter's restricted placement palette is not widened by this module.
