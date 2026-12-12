---
status: proposed
priority: medium
issue: null
source: neurips-2026-cl-workshops
created: 2026-12-12
proposal_id: no-reset-persistent-eval-and-competence-memory-split
origin: neurips-2026-cl-workshops
subsystem: [fixtures, minds]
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

# No-Reset Persistent Task-Sequence Harness & Competence-vs-Memory Architectural Split

## 0. Offer Brief

- **Target & Payoff:** Evaluate CraftMax helpers on a **reset-free multi-episode Paper fixture** (`No Reset`) to surface real world-drift and memory-accumulation bugs, and enforce a clean architectural split between **distilled low-level motor/survival competence** and **externalized world memory**.
- **Paper Sources (NeurIPS 2026):**
  - *No Reset: Evaluating and Training Persistent Agents on Task Sequences* — Romain Froger et al. (CL4FMAgents 2026)
  - *Distil the Competence, Externalise the Memory: Where Should an Embodied Agent's Experience Live?* — Cheng-Yin Tu (CL4FMAgents 2026)
  - *PROWL-MARL: Active Failure-Driven Continual Learning for Multi-Agent World Models* — Ahmet H. Güzel et al. (CWM 2026 Spotlight, [OpenReview](https://openreview.net/forum?id=zMg1DbxZ0d))
- **Mechanism & Non-Goals:** Disposable Paper fixture benchmark + architectural boundary in `minds`; no client mods required.

## Problem / Motivation

Most agent benchmarks reset the environment between tasks, hiding inventory clutter, terrain side-effects, stale storage reservations, and memory bloat that happen on real persistent Minecraft servers (*No Reset*). Furthermore, *Distil the Competence, Externalise the Memory* demonstrates that embodied agents perform far better when low-level procedural competence (pathing, block placement, combat/survival) is compiled/distilled into fast local skills while episodic world state (who owns what, build history, chest locations) lives in externalized structured memory.

## Proposed Design

1. **Reset-Free Sequential Benchmark (`No Reset`):**
   - Add a 5-task sequential scenario runner on the disposable Paper reference fixture with **zero world/inventory reset** between tasks (e.g., gather -> build -> repair after damage -> expand -> restock).
   - Measure both task completion and **carry-over side-effect hygiene** (orphaned entities, leaked reservations, prompt/memory token growth).
2. **Competence vs. Externalized Memory Boundary:**
   - Audit helper prompts to strip low-level procedural boilerplate into deterministic Java/Node skill primitives ("distilled competence") while routing all server/player-specific facts exclusively through the externalized memory store.

## What Not to Take / Non-Goals

- Replacing fast unit/micro-scenario fixtures (the No-Reset suite runs as an integration benchmark, not a per-save unit test).
- Requiring GPU-trained neural policies for basic Paper helper skills.

## Acceptance Criteria

- [ ] A deterministic 5-task No-Reset Paper fixture runs end-to-end without world resets and reports per-task pass rate plus memory/token growth across episodes.
- [ ] Prompt-size regression test confirms low-level skill procedures stay out of episodic memory records.
