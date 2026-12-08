---
status: shipped
priority: high
created: 2026-12-07
source: monofuel/wayfolk@0db23d9 (native/navigation/resource_search.nim, mine_return.nim, native/mining_skills/)
---

# Bounded resource discovery with walked return graphs and support-block protection

- **Subsystem:** minds, client_adapter
- **Depends on:** none (builds on `client-adapter/survival-explore.mjs`, `minds/core/`)

## Problem / Motivation

When helpers search for visible surface/cave resources or descend to mine within an authorized claim/region, naive exploration can wander unboundedly, get stranded without a walkable path back, or dig out the floor/stair blocks supporting its own return route. Wayfolk's `resource_search.nim` and `mine_return.nim` enforce strict search budgets and a walked return graph using only line-of-sight observations (no x-ray).

## Proposed Design

1. **Explicit search budgets:** Bound every discovery job to a fixed origin, maximum horizontal/vertical radius (clamped to the owner's claim), max reached areas per work segment, and max total retained areas per search. Restoring/resuming the same execution does **not** reset its remaining budget.
2. **Walked return graph:** Record actual walked waypoints and edges between visited areas as the helper moves. Never assume a straight-line shortcut between two explored branches; return trips strictly traverse recorded walkable edges back to the origin.
3. **Return-support protection:** Mark blocks directly supporting recorded return-graph edges as protected so mining/digging never breaks the helper's own way out.
4. **Line-of-sight only:** Never query or target buried/unseen ore coordinates; only act on blocks confirmed in `mc.state.near`/`scan` or `mc.query` (`nearest_blocks`), and verify fresh inventory pickups rather than pre-existing carried stock.

## Acceptance Criteria

- [x] Pure-step unit tests in `minds/test/` prove search budgets cap exploration, resume preserves spent budget, and exhausting the budget retains the original goal with a structured blocker (`search_exhausted`).
- [x] Return-graph tests prove the helper retraces recorded edges (not unwalked shortcuts) and refuses to dig blocks supporting its return path.
- [x] `npm --prefix minds test` and `bash scripts/check.sh fast` pass.

## Evidence & Outcome

Shipped as an opt-in pure reference controller through `minds/core/index.js`
(`kind: discover`); contract and bounds: [discovery.README.md](../../minds/core/discovery.README.md).
One bounded segment per search; no implicit segment budget refresh. Only trusted
host-enriched, correlated actual cell traversals enter the return graph. Plain
wire goto endpoints are insufficient; a host without traversal evidence must not
enable discovery. Native client/production host integration and physical restart
proof are not claimed. Existing mine, collect and explore paths remain unchanged.
