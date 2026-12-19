---
status: in-progress
priority: high
created: 2026-12-06
source: docs/specs/active/2026-12-06-low-latency-fast-loop-aide.md
---

# Low-latency fast-loop AIDE 2 execution & keepalive

- **Subsystem:** connector, examples
- **Active spec:** [2026-12-06-low-latency-fast-loop-aide.md](../specs/active/2026-12-06-low-latency-fast-loop-aide.md)
- **Depends on:** AIDE 2 connector (shipped)

## Problem / Motivation

Live AIDE 2 + CraftMax testing showed 15–40s latency on simple helper commands due to multi-hop `speaker -> builder` routing, a 7.4s/call reasoning model on `speaker`, missing `pull` support on `mc_bodies`/`mc_state`, and ~100s idle `Connector` disconnects flapping `registration.changed`.

## Proposed Design

- **Slice FL-1 (`craftmax`):** Add `pull` on `mc_bodies` and `mc_state`, ergonomic `act` arg handling with default `deadline_s`, and idle Paper keepalive in `connector/`.
- **Slice FL-2 (`aide-harness`):** Add per-agent fast-model/thinking config (`AIDE_SPEAKER_MODEL`, `AIDE_THINKING_LEVEL`), fix direct `speaker` `act` calls, and route routine commands to subscribed fast-loop daemons without waking `builder`.
- **Slice FL-3 (`craftmax`):** Ship `examples/aide-fast-loop/` launcher and p95 < 1.0s latency + 0-flap benchmark.

## Acceptance Criteria

- [ ] `npm --prefix connector test` covers `mc_bodies`/`mc_state` pull, ergonomic `act` args, and idle keepalive.
- [ ] `aide-harness` supports fast `speaker` model/thinking config and direct `mc_follow` dispatch.
- [ ] `examples/aide-fast-loop/` proves p95 < 1.0s on known commands with 0 `builder` wakes and 0 idle flaps.

## Evidence & Outcome

Reconciled 2026-12-16 against main `c3289483c`; no latency, cost or live evidence is claimed. The active spec stays open only because its acceptance text still names removed paths.

- **FL-1** shipped: `mc_bodies`/`mc_state` cached pulls, ergonomic `act` args with 30s default deadline and idle ping/silence keepalive (PR #64; `connector/capability-catalog.mjs`, `connector/index.mjs`, `connector/test/capability-registration.test.mjs`, `connector/test/disconnect-diagnostics.test.mjs`).
- **FL-2** rejected as obsolete: the AIDE harness bridge (`connector/aide2.mjs`) and harness routing were removed by Cutover 3/3 (PR #354); `connector/gateway` was removed by PR #400. The generic Speaker/model config lived in `aide-harness-v4`, not this repo.
- **FL-3** rejected as obsolete: `examples/aide-fast-loop/` (imported by PR #158) was deleted by PR #354; its p95 < 1.0s benchmark has no current runner or result.
- **Residual:** rewrite the spec's acceptance/verification sections to the surviving FL-1 contract (drop `aide2.mjs`, `aide-harness`, `examples/aide-fast-loop/`), then close it out as shipped.
