---
status: shipped
priority: high
created: 2026-12-07
source: monofuel/wayfolk@0db23d9 (native/crafting_skills/, native/furnace_skills/)
---

# Recursive craft-chain planner and stateful furnace batching

- **Subsystem:** minds, client_adapter
- **Depends on:** none (builds on `client-adapter/survival-craft.mjs`, `client-adapter/survival-smelt.mjs`)

## Problem / Motivation

Multi-step crafting (e.g., logs → planks → sticks → pickaxe, or raw iron → furnace smelting → iron ingots → tool) frequently fails when intermediate materials, workstations, or fuel are missing—or when a reconnect occurs mid-smelt and the helper double-feeds fuel or loses track of outputs. Wayfolk's `crafting_skills/chain_planner.nim` and `furnace_skills/` handle recursive prerequisites and tick-accurate furnace reconciliation cleanly.

## Proposed Design

1. **Recursive craft-chain planner (`minds/`):**
   - Resolve dependency trees from a target item and count down to available inventory/chest stock and required workstations (`crafting_table`, `furnace`).
   - Preserve custom/named/enchanted player stacks (never consume stacks with non-default item components when plain stacks are required).
   - Keep the original user goal intact while executing prerequisite sub-steps; if a prerequisite cannot be satisfied inside the claim, block with a concrete missing-resource reason instead of silently dropping or substituting the goal.
2. **Stateful furnace batching (`minds/` + `client-adapter/survival-smelt.mjs`):**
   - Record active smelt batch state (`furnacePos`, `inputItem`, `submittedCount`, `collectedCount`, `fuelBudget`) in durable job memory.
   - Reconcile transfers against fresh `mc.view_container` observations, explicitly accounting for fuel immediately consumed on the burn tick so the reducer never double-feeds fuel or reports a false shortage.
   - Survive disconnects/restarts without duplicating fuel insertions or abandoning finished outputs in the furnace.

## Acceptance Criteria

- [x] Pure-step unit tests in `minds/test/` verify multi-step craft planning (including intermediate planks/sticks and workstation checks), custom-stack preservation, and concrete blocker reporting when an ingredient is missing.
- [x] Stateful furnace batch tests prove accurate fuel/output accounting across immediate burn-tick consumption and simulated mid-batch disconnect/resume without double-feeding.
- [x] `npm --prefix minds test` and `bash scripts/check.sh fast` pass.
  Hosted `minds-unit` runs the full npm command; local fast gate and doctor probes pass.

## Implementation boundary

The portable planner and furnace journal live in `minds/crafting/`; the adapter
exports the same journal through a durable callback host in
`client-adapter/survival-smelt.mjs`. See `minds/crafting/furnace.README.md` for
required exclusive custody, quiescence and fresh-read normalization. This ships
the reference controller, not production deployment or automatic resume of the
pinned monolithic native executor; its interruption fence remains unchanged.
