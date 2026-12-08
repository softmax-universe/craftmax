---
status: ready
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
