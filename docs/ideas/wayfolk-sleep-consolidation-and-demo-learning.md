---
status: shipped
priority: medium
created: 2026-12-07
source: monofuel/wayfolk@0db23d9 (docs/harness.md, ideas.md)
---

# Idle sleep-time consolidation and observation-only learning by demonstration

- **Subsystem:** minds
- **Depends on:** `arc-job-programs.md` (#88, shipped). This bounded reference slice preserves scope labels locally; full scoped-memory distribution and the broader synthesis runtime remain separate ideas.

## Problem / Motivation

Over long sessions, helper memories accumulate redundant failure notes and overlapping synthesized plans, while teaching a helper a custom plot routine via text alone is tedious. Wayfolk's `docs/harness.md` outlines two complementary harness capabilities: offline/idle **sleep-time consolidation** and **learning by demonstration** from observed player actions.

## Proposed Design

1. **Idle / sleep-time consolidation (`minds/memory/`):**
   - Bounded, opt-in maintenance pass triggered only when the helper is idle (or owner offline with `away-mode` enabled) and within per-owner budget caps.
   - Deduplicates/merges redundant structured failure reflections and prunes expired low-value notes while preserving visibility scopes (`owner_private` never merged into `plot_shared`).
2. **Observation-only learning by demonstration (`minds/programs/`):**
   - Record a bounded sequence of **purely structural** owner actions inside the claim (owner positions + verified block placements/breaks within line of sight—**zero** raw chat/sign/book text).
   - Compile the observed sequence into a candidate checked JSON `minds/programs/` draft (`mc.goto`, `mc.dig`, `mc.place`, `until`) and validate it against claim/capability/fuel gates.
   - Require explicit owner confirmation before saving or replaying the learned routine.

## What Not to Take / Non-Goals

No passive capture of bystanders, raw chat/sign/book retention, automatic execution of learned drafts, or cross-scope memory promotion. This slice only produces checked drafts through the existing synthesis/program gates, not a new synthesis runtime.

## Acceptance Criteria

- [x] Unit tests in `minds/test/` prove sleep-time consolidation deduplicates structured failure reflections, respects budget caps, and preserves `owner_private` vs. `plot_shared` boundaries.
- [x] Demonstration tests prove a recorded sequence of owner block changes compiles into a valid, bounded `minds/programs/` JSON plan that fails closed on unconfirmed execution and strips all raw world text.
- [x] `npm --prefix minds test` and `bash scripts/check.sh fast` pass.

## Shipped scope

Opt-in reference host seams: `minds/memory/consolidation.js` and
`minds/programs/demonstration.js`, with contracts and integration in
[`minds/programs/LEARNING.md`](../../minds/programs/LEARNING.md).
The host supplies authenticated owner action attribution, verified deltas and LOS;
this slice adds no new adapter event, passive recorder or production scheduler.
Confirmation gates both savable JSON export and replay through the existing
program machine. Tests are offline synthetic observations, not live Paper proof.
