---
status: shipped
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

- [x] Pure-transition and host tests in `minds/test/job-custody.test.js` and `connector/test/job-custody.test.mjs` prove interrupted reopen, fresh-state admission, observed deltas and no uncertain-action replay.
- [x] Pause/resume/cancel retain goals and fence delayed grounded model replies by durable monotonic epoch and current route generation.
- [x] Separate status/stock APIs leave active/paused goals, ledgers, epochs and outboxes untouched.
- [x] `npm --prefix minds test`, `npm --prefix connector test`, and `bash scripts/check.sh fast` are the verification gates.

## Shipped boundary

`minds/memory/custody.js` extends the observed-job reference host from #56; `connector/reference/job-custody.mjs` binds it to authenticated Connector routes. Durable `custody.status` is distinct from the family reducer's internal phase. Reopen exposes `interrupted`, never `failed`; reconnect/resume require a newer normalized `mc.state`, a fresh stop barrier and the existing inventory/world reconciliation before remaining work. Pause keeps the full goal/baselines/bans/consumed IDs; cancel is not resumable. Missing materials or unsafe reconciliation retain the goal with a closed reason code in `blocked`.

The host supplies authenticated owner/context and grounded typed jobs; status/stock questions use separate APIs, not the model job-admission path. Stock reads a trusted synchronous already-observed projection with explicit freshness/availability (unavailable without a reader), never an on-demand wire query whose accompanying state could advance work. Ordinary safety observations remain enabled. No regex chat intent router or new wire operation is introduced. `Connector.act` supports a restrictive final `admit` fence and one reserved out-of-band stop slot per body, so ordinary pending work cannot delay an owner stop.

This ships the reference host/API and deterministic unit/loopback proof, not a deployed scheduler, natural-language/menu UI, power-loss qualification or new Paper restart matrix. Existing #56 physical evidence is not relabeled as proof of these controls. Production exclusive-custody discovery/delivery (#296), mandatory current text provenance and supervisor retirement of the previous writer remain host dependencies; the callback seam remains explicitly product-unreachable in the send-site census.
