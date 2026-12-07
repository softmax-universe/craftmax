---
status: proposed
priority: high
created: 2026-12-07
source: monofuel/wayfolk@0db23d9 (docs/remote-bots.md, docs/autopilot.md, native/remote_runtime/)
---

# Durable job custody, interrupted-job reconciliation, and explicit pause/resume

- **Subsystem:** minds, connector
- **Depends on:** `resume-from-state.md` (#56, shipped), `production-exclusive-custody-delivery.md` (#296)

## Problem / Motivation

After a server crash, adapter restart, or owner interruption, treating an in-flight job as a generic `failed` state risks either silently losing carried items/partial progress or blindly re-executing a mutating job on network retry. Wayfolk's `remote_runtime` and `Autopilot` separate `interrupted` reconciliation from `failed`, guarantee read-only queries never mutate job state, and support instant pause + world-rechecked resume without a client mod.

## Proposed Design

1. **Admission-before-execution & `interrupted` state:**
   - Persist durable job admission before issuing the first mutating `mc.*` act.
   - If the adapter/server restarts while a job is admitted without a terminal receipt, transition the job to `interrupted` (distinct from `failed`): never auto-retry blindly on reconnect; require an observed world/inventory reconciliation step (`mc.state` + `mc.query`) to determine what already landed before continuing or reporting the exact delta.
2. **Explicit pause / resume / cancel with late-result fencing:**
   - Support owner pause (e.g., `Pip, pause` or chest-menu button) that immediately issues `mc.stop` while **retaining the active goal and progress ledger**.
   - `Pip, resume` rechecks current observed inventory/world state before continuing from the remaining work.
   - `Pip, cancel` fences out any late in-flight model responses (via monotonic generation/epoch counter) so delayed LLM outputs can never revive a cancelled goal.
3. **Strict read-only separation & goal retention when blocked:**
   - Read-only owner questions (`status`, `inventory`, `how much wheat`) never enqueue, replace, or mutate an active/paused job.
   - Missing prerequisites (tool, material, full chest) leave the original goal retained in `blocked` with a structured reason code rather than silently dropping or substituting it.

## Acceptance Criteria

- [ ] Pure-step unit tests in `minds/test/` and `connector/test/` prove admitted jobs transition to `interrupted` across simulated server restart, reconcile observed deltas before resuming, and never double-execute on reconnect retry.
- [ ] Pause/resume/cancel tests prove pause retains the goal, resume rechecks inventory/world, and late model replies arriving after cancel are dropped cleanly.
- [ ] Read-only query tests prove status/stock questions leave active and paused jobs untouched.
- [ ] `npm --prefix minds test`, `npm --prefix connector test`, and `bash scripts/check.sh fast` pass.
