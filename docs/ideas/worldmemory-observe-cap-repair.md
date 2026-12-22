---
status: proposed
priority: high
issue: null
source: "scout:steering"
created: 2026-12-18
proposal_id: worldmemory-observe-cap-repair
origin: "scout:steering"
subsystem: connector
touched_paths: [connector/world-memory.mjs, connector/test/world-memory.test.mjs]
patch_kind: capability
critic_verdict: approve
requires_human_choice: false
estimate:
  slices: 1
  cost_usd_p50: 3.5
  cost_usd_p90: 9.0
  active_work_minutes_p50: 58.867833
  active_work_minutes_p90: 384.427
  wall_minutes_p50: 58.9
  wall_minutes_p90: 384.4
  runs_p50: 24
  runs_p90: 77
  judge_revisions_p50: 0.0
  judge_revisions_p90: 0.0
  basis: historical (11 repo samples)
  api_cost_source: prior
self_anchored: false
steering:
  objective: craftmax.build-and-recall.v1
  evaluator: build_and_recall_v1
  hypothesis: h-repair-build_and_recall_v1-t2
  experiment: exp-repair-build_and_recall_v1-t2
  variant: v1
  prediction: Transition 2 passes on build_and_recall_v1 without regressing transitions 0..1
  disproof: Transition 2 still fails or negative control fails on build_and_recall_v1
  alternative: no_change
  stop: 1 bounded PR repairing earliest failing causal transition
critic_card_id: t_3329f21ccd1344f1
idempotency_key: "repopt:proposal:critic:836c7b1312e1ed11198f04a2632d388382ebfef09f78db0f1e181f2f0510d8ae"
human_authority_reason: ""
escalated_to_inbox: false
---

# Repair build-and-recall transition 2: WorldMemory.observe 96-cell ceiling drops 112-cell configured-cap blueprint/clear_area

## 0. Offer Brief

- **Target & Payoff:** build_and_recall_v1 transition 2 fails: 112-cell mc.blueprint/mc.clear_area dropped by WorldMemory.observe 96-cell ceiling (remembered 0/112).
- **Mechanism & Non-Goals:** Focused single-slice change inside declared subsystem boundaries.

## Problem / Motivation

build_and_recall_v1 transition 2 fails: 112-cell mc.blueprint/mc.clear_area dropped by WorldMemory.observe 96-cell ceiling (remembered 0/112).

## Proposed Design

- `connector/world-memory.mjs` `observe` (line ~105) rejects events where `changed+skipped > 96`. Raise/replace the 96-cell ceiling so configured-cap (112-cell) `mc.blueprint` / `mc.clear_area` events are remembered/cleared, bounded by the landmark 4096-cell limit; keep malformed-event rejection.
- Touch set: `connector/world-memory.mjs`, `connector/test/world-memory.test.mjs`.

## What Not to Take / Non-Goals

- No changes to adapter caps, wire spec, or other build_and_recall transitions.

## Acceptance Criteria

- [ ] `node --test connector/test/world-memory.test.mjs` includes a 112-cell observe+clear regression that fails before the fix.
- [ ] `node scripts/build-and-recall-evaluator.mjs` reports transition 2 pass with transitions 0..1 unchanged.
