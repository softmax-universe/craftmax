---
status: proposed
priority: medium
created: 2026-12-07
source: monofuel/wayfolk@0db23d9 (native/ownership.nim, docs/voice.md)
---

# Host-gated owner delegation with dual-checkpoint authority rechecks and work parking

- **Subsystem:** adapter, spec, minds
- **Depends on:** `per-owner-limits.md` (#58, shipped)

## Problem / Motivation

On co-op SMP plots, players often want trusted friends to give their helper tasks while keeping ultimate control. However, naive shared-control implementations suffer from race conditions (a revoked friend's in-flight LLM call still executing) or data loss (deleting a revoked friend's partial work and carried items). Wayfolk's `ownership.nim` handles delegation safely with dual authority rechecks and parked-work preservation.

## Proposed Design

1. **Host-gated & adult-cohort opt-in (server-enforced):**
   - Delegation is disabled by default and gated by the host server's adapter policy (never available to `minor` owners unless explicitly permitted by host policy).
   - Owners grant/revoke delegates via an authenticated server command (e.g., `/helper delegate add|remove <player>`), persisted asynchronously off the main server tick with fail-closed semantics: removals apply immediately; additions apply only after durable write confirmation.
2. **Owner priority & dual-checkpoint authority rechecks:**
   - Owner requests always outrank delegate requests; a delegate cannot cancel/override an active owner movement or grant/revoke other delegates.
   - Authority is rechecked at **both** model-decision arrival and job-dispatch time so a revoked delegate's pending request can never start after revocation.
3. **Revoked-delegate work parking:**
   - When a delegate is revoked, fence further mutating acts from their active jobs immediately, stop and park those jobs, and park any queued/suspended jobs (never delete them). Reconcile any already-in-flight act against fresh observed state before recording its outcome; uncertainty is not permission to replay. Partial deliveries, receipts, and carried items remain intact and accounted for, supply reservations are released, and parked work is never resumed automatically.

## Acceptance Criteria

- [ ] Adapter unit tests in `adapter/` prove delegation is off by default, blocked for `minor` data class by default, revocations apply immediately, and grants wait for durable persistence.
- [ ] Mind unit tests in `minds/test/` prove a delegate request whose authority is revoked while awaiting model response is rejected before dispatch, and queued delegate work is parked with receipts intact and reservations released.
- [ ] Active-execution revocation tests hold an in-flight act, revoke the delegate, and prove no further mutation is dispatched; the settled or uncertain act is reconciled without replay, with receipts/items preserved and the job parked.
- [ ] `npm --prefix minds test`, `cd adapter && ./gradlew --no-daemon test`, and `bash scripts/check.sh fast` pass.
