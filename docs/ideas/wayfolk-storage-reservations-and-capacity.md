---
status: proposed
priority: high
created: 2026-12-07
source: monofuel/wayfolk@0db23d9 (native/storage_skills/)
---

# Multi-chest capacity network, supply reservations, and atomic transfer recovery

- **Subsystem:** minds
- **Depends on:** `skill-haul.md` (#50, shipped), `owner-collective-mind.md` (#90, shipped)

## Problem / Motivation

When an owner has multiple helpers (e.g., an Allay + Silicon Golem team) or queued jobs operating over several plot chests, two failure modes appear: concurrent jobs race on and steal each other's planned ingredients, and partial/interrupted chest transfers can over-count or misplace items. Wayfolk's `storage_skills/` (`request_reservations.nim`, `capacity_network.nim`, `transfer_recovery.nim`) solves both with explicit supply reservations and observed container reconciliation.

## Proposed Design

1. **Per-job supply reservations (`minds/memory/` & `minds/core/`):**
   - When a job is admitted in the owner's collective mind, reserve its required `(item, count)` against observed plot chest stock so other active/queued jobs see only unreserved stock.
   - Automatically release reservations on job completion, cancellation, or revocation/parking.
2. **Plot-wide chest capacity network:**
   - Maintain a structured observed-chest index (keyed strictly by container coordinates + observed `{slot, item, count}` from `mc.view_container`—**never** raw sign text, preserving prompt-injection isolation) to route store/take operations across multiple chests with available stack space.
3. **Transfer recovery ledger:**
   - Track exact `intendedCount`, `confirmedTaken`, and `confirmedStored` per transfer leg from `mc.take`/`mc.store` receipts and post-action inventory/container views so an interrupted transfer resumes for only the exact remainder without duplicating or dropping items.

All container access remains gated by the Paper adapter's claim and container-lock checks.

## Acceptance Criteria

- [ ] Pure-step unit tests in `minds/test/` prove two concurrent/queued jobs under an owner collective cannot double-allocate the same chest stock, and cancelling/parking job A releases its reservation for job B.
- [ ] Transfer-recovery tests prove mid-transfer interruption (`disconnected` / `timed_out`) reconciles against fresh `mc.view_container` + `mc.state.inventory` and transfers only the exact remaining count.
- [ ] `npm --prefix minds test` and `bash scripts/check.sh fast` pass.
