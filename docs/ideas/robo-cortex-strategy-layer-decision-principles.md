---
status: in-progress
priority: high
issue: null
source: neurips-2026-cl-workshops-batch3
created: 2026-12-12
proposal_id: robo-cortex-strategy-layer-decision-principles
origin: neurips-2026-cl-workshops-batch3
subsystem: [minds, planning]
touched_paths: []
critic_verdict: pending
requires_human_choice: false
estimate:
  slices: 1
  cost_usd_p50: 3.5
  cost_usd_p90: 9.0
  wall_minutes_p50: 25.0
  wall_minutes_p90: 60.0
  runs_p50: 2
  runs_p90: 4
  judge_revisions_p50: 0.0
  judge_revisions_p90: 1.0
  basis: cold-start prior
---

# Robo-Cortex Persistent Strategy-Layer Decision Principles Against Strategic Stasis

## 0. Offer Brief

- **Target & Payoff:** Eliminate "strategic stasis" in long-running CraftMax Paper servers by adding a **persistent strategy layer (`Robo-Cortex`)** that converts multi-episode play into reusable macro-level decision principles separated from tactical block actions.
- **Paper Sources (NeurIPS 2026):**
  - *Robo-Cortex: Test-Time Continual Strategy Learning for Embodied Agents* (TTCL 2026)
  - *RoboFoundry: System-as-Policy Evolution for Self-Learning Embodied Agents* — Jingsong Liang et al. (CL4FMAgents 2026)
- **Mechanism & Non-Goals:** Lightweight strategy-principle store in CraftMax `minds`; zero client mods required and keeps LLM weights frozen.

## Problem / Motivation

Even when tactical skills (mining, pathing, crafting) work reliably, autonomous Minecraft helpers often fall into **strategic stasis**—repeating safe local routines (e.g., over-farming wood or re-patrolling an empty perimeter) instead of adapting village-level priorities as resources deplete or threats escalate. *Robo-Cortex* introduces a test-time strategy layer that distills deployment experience into persistent, reviewable decision principles governing macro-level goal selection.

## Proposed Design

1. **Two-Tier Strategy vs. Tactics Loop:**
   - Separate a low-frequency **Strategy Layer** (runs at day/night boundaries or milestone completion) from the high-frequency tactical executor.
   - Maintain a compact list of persistent **Decision Principles** (e.g., "prioritize iron/shield upkeep before perimeter expansion when night-death rate > 0") tagged with supporting episode evidence.
2. **Stasis Detector & Principle Revision:**
   - If a helper repeats the same macro-job across `N` consecutive cycles with diminishing resource/goal delta, trigger a strategy-layer review that updates or retires the stagnant principle.

## What Not to Take / Non-Goals

- Replacing deterministic Java/Node tactical skills with slow LLM calls on every Minecraft tick.

## Acceptance Criteria

- [ ] A multi-day Paper fixture simulates resource depletion / rising night threat and verifies the strategy layer emits a new decision principle and shifts helper job allocation within 2 game days.
- [ ] Strategy-layer updates respect existing owner-delegation and token-activity-timeout constraints.

## Offline slice (in progress)

`minds/strategy/principles.js` provides bounded owner/world-scoped principles,
structural episode evidence, checkpointing, and deterministic stasis-driven
revise/retire decisions. `node --test minds/strategy/test/principles.test.js`
simulates depletion and rising night threat with a host-supplied defense
alternative, emitting a new principle and shifting advisory allocation within two
game days. This is not the Paper fixture above: host observation/scheduling,
physical helper allocation and multi-day Paper acceptance remain deferred.
Updates require fresh owner/delegation context; no model calls or token-activity
callbacks are introduced. See `minds/strategy/README.md` for the host contract.
