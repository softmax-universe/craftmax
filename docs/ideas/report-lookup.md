---
status: shipped
priority: medium
issue: 72
source: docs/roadmap.md (M6); docs/launch.md
created: 2026-12-04
---

# Answer the server operator's report lookups: what a helper did, by helper ID and time

- **Tracking issue:** [#72](https://github.com/softmax-universe/craftmax/issues/72)
- **Milestone:** M6, Safety, debugging, views and operations ([roadmap](../roadmap.md))
- **Subsystem:** ops
- **Depends on:** [wire-log-trace-id](wire-log-trace-id.md)
- **Stories:** US-MOD-03 ([stories](../stories.md))
- **Tests it must make pass:** `T-OPS-report` ([tests](../tests.md))

## Problem / Motivation

When a player reports a helper, the server operator's staff need its record. integration.md promises it; how the server operator asks and how fast we answer are open, but our side of the lookup can be built now.

## Proposed Design

- A lookup keyed by helper ID and time window, or by a server operator report ID that the server operator maps to those, returning the ordered events, decisions, actions, results and lines.
- Access by a credential the server operator holds; every lookup is itself logged.
- Output as JSON and as one readable page.
- The record is assembled from the wire log and the mind's journal; nothing new is collected for it.

## What Not to Take / Non-Goals

- A moderation console; the server operator has its own tools.
- Stating a retention period in operator-facing docs.

## Acceptance Criteria

- [x] `T-OPS-report`: for a recorded story session, the lookup returns every action in the adapter's log, in order, with the line shown to the owner.
- [x] A lookup without the credential is refused and logged.
- [x] Median lookup time under 2 s for a 1-hour window.

## Evidence & Outcome

The opt-in [snapshot sidecar](../../ops/report/README.md) builds on merged #219,
without changing the adapter or partner documents. Wire text remains hashed;
readable shown lines come only from existing owner-confirmed journal exports
whose helper/session/server/generation/action and received-result digest match.
This is not a production deployment, retention commitment or new collector.

- `node --test ops/report/report.test.mjs`: 15/15 passed, 0 skipped/failed
  (also included in the full ops run below).
  Scope/identity/altered-line/duplicate/redacted/missing-result controls, real CLI,
  pre-dispatch result/error rejection, protocol-error/duplicate receipt honesty
  audit/input same-path/hardlink refusal, in-window receipt/owner-confirmation
  selection after earlier dispatch, and operation-specific projected-result
  validation (empty/wrong-operation results cannot certify completeness),
  escaped HTML, authenticated JSON and durable 401/400/200 audit evidence.
- With owned Paper and `eval "$(demo/server.sh env)"`,
  `CRAFTMAX_REPORT_PAPER=1 node --test ops/report/paper.test.mjs`: 1/1 passed;
  every 4/4 actual adapter action and 4/4 actual result in order (one no-item
  refusal), 1/1 independent owner-confirmed shown line, real recorded model port,
  plus unauthenticated 401 and durable audit. No synthetic Paper receipts.
- Same real four-action story, one-hour query window, five complete HTTP/audit/HTML
  responses: median 7.6 ms. Independent offline 36,000-action/one-hour-window
  five-sample lookup plus full HTML rendering: median 465.9 ms (startup excluded).
  The large corpus is simulated; it is not an actual wall-hour session or a
  deployed end-to-end load/capacity claim. Both measured medians are under 2 s.
- `npm --prefix ops test`: 155 tests, 150 pass, 0 fail, 5 explicit fixture skips
  (Paper run above separately, not counted as an offline pass).
