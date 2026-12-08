---
status: proposed
priority: medium
created: 2026-12-07
source: monofuel/wayfolk@0db23d9 (src/main/resources/data/wayfolk_*/)
---

# Single-invariant micro-scenario physical fixtures for fast edge-case regression coverage

- **Subsystem:** evals, driver
- **Depends on:** `job-suite.md` (#66), `regression-gate.md` (#70, shipped)

## Problem / Motivation

Large end-to-end story scenes are great for integration coverage, but subtle game-mechanic regressions (e.g., burning fuel consumed on the first furnace tick, partial chest room fallback, timber/building adjacency, mid-mine checkpoint recovery) are much faster to isolate and reproduce in tiny, single-invariant fixtures. Wayfolk ships dozens of small named fixtures (`wayfolk_smelt_existing_fuel`, `wayfolk_smelt_wood_fuel`, `wayfolk_timber_partial_room`, `wayfolk_capacity_fallback`, `wayfolk_mine_checkpoint`) that each test one crisp invariant.

## Proposed Design

1. **Micro-scenario fixture convention (`evals/` / `driver/`):**
   - Define a lightweight declarative micro-fixture format (minimal block layout + initial inventory/chest state + single invariant assertion) that runs offline against pure-step minds and optionally against the disposable Paper fixture.
2. **Initial micro-fixture pack (6 high-value edge cases):**
   - `smelt_existing_fuel` & `smelt_wood_fuel` (immediate burn-tick reconciliation)
   - `timber_partial_room` (partial inventory/chest space during forestry)
   - `capacity_fallback` (routing store overflow to second plot chest)
   - `mine_checkpoint` (walked return-graph recovery after mid-mine stop)
   - `build_adjacent_tree` (refusing logs attached to a wooden structure)
3. **CI placement:**
   - Keep pure-mind offline execution in `evals` fast tests; keep any heavy physical Paper runs in `paper-stories-and-soak` (preserving the 2–3 min `paper-smoke` budget).

## What Not to Take / Non-Goals

No new production skills, replacement of end-to-end stories, or claim that offline fixtures prove physical Minecraft behavior. Physical execution stays optional and separate from the fast offline acceptance gate.

## Acceptance Criteria

- [ ] Declarative micro-fixture runner and the 6 initial single-invariant fixtures live under `evals/` and run deterministically offline in `<5s`.
- [ ] Each fixture includes a negative check proving a naive/broken implementation fails the invariant.
- [ ] `npm --prefix evals test` and `bash scripts/check.sh fast` pass.
