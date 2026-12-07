---
status: ready
priority: high
created: 2026-12-06
source: docs/specs/active/2026-12-06-cogent-skill-synthesis-loop.md
---

# Cogent skill synthesis, capability-gap ticketing & end-to-end demo

- **Subsystem:** connector, examples
- **Active spec:** [2026-12-06-cogent-skill-synthesis-loop.md](../specs/active/2026-12-06-cogent-skill-synthesis-loop.md)
- **Depends on:** AIDE 2 connector (shipped), Wave 2 optional body ops (shipped), `coglet` Minecraft skill pack (shipped)

## Problem / Motivation

When a player asks their Cogent to do something in Minecraft, the system should close the full adaptive loop: execute an existing skill if available, synthesize and hot-load a new pure-JS skill if composable from advertised `mc.*` ops, or file a deduplicated ticket with a pluggable Factory Ticket Sink if a body capability is missing — all verifiable in one runnable end-to-end demo inside `examples/cogent-e2e/` referencing the sibling `coglet` checkout.

## Proposed Design

- **Slice CM-1:** Live `capabilities.ops` refresh in `connector/aide2.mjs` + vendor-neutral `connector/ticket-sink.mjs` (`file`, `webhook`, `github` sinks with dedupe).
- **Slice CM-2:** `examples/cogent-e2e/` runnable demo (live Paper 1.21.8 + `--offline` CI mode) referencing `--coglet-dir ../coglet` and demonstrating all three paths (existing skill, synthesized + hot-loaded skill, and missing-capability ticket filing + capability-refresh wakeup).

## Acceptance Criteria

- [ ] `connector/aide2.mjs` emits deduplicated registration refreshes when connected servers change `capabilities.ops`.
- [ ] `connector/ticket-sink.mjs` passes unit tests for `file`, `webhook`, and `github` sinks including dedupe behavior.
- [ ] `examples/cogent-e2e/` proves all 3 paths end-to-end against `coglet/skills/minecraft/` in both offline CI mode and live Paper 1.21.8 mode.
