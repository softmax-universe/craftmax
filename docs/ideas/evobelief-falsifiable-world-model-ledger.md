---
status: proposed
priority: high
issue: null
source: neurips-2026-cl-workshops
created: 2026-12-12
proposal_id: evobelief-falsifiable-world-model-ledger
origin: neurips-2026-cl-workshops
subsystem: [minds, memory, verification]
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

# EvoBelief Falsifiable World-Model Hypothesis Ledger for Autonomous Minecraft Helpers

## 0. Offer Brief

- **Target & Payoff:** Replace static/append-only helper notes with an **EvoBelief falsifiable hypothesis ledger** so CraftMax Allays, Silicon Golems, and AI Villagers treat world rules as testable hypotheses—running targeted in-world experiments on unexpected outcomes and automatically retiring stale beliefs.
- **Paper Sources (NeurIPS 2026):**
  - *EvoBelief: Falsifiable World Models for Self-Improving LLM Agents* — Janet Wang, Jiang Guo, Chandan K. Reddy, Jiarong Jiang et al. (CWM 2026 / TTCL 2026, [OpenReview](https://openreview.net/forum?id=Ny4zYGEMDo))
  - *LaLa-World: Scaling Latent World Models with Natural Language Actions* — Junha Song et al. (CWM 2026 Spotlight, [OpenReview](https://openreview.net/forum?id=AmafUGBLxK))
- **Mechanism & Non-Goals:** Lightweight JSON/SQLite hypothesis ledger inside CraftMax `minds`; keeps underlying LLM weights completely frozen.

## Problem / Motivation

In persistent Minecraft Paper servers, server plugins, terrain edits, chest permissions, and villager mechanics change dynamically. When an LLM helper stores an unverified heuristic ("chest at X has iron" or "path Y is safe"), stale beliefs poison downstream planning indefinitely. *EvoBelief* solves this without weight updates: unexpected outcomes trigger candidate rule hypotheses, which must pass **independent cross-episode validation** before gaining planning authority, and counterexamples automatically **narrow or retire** falsified beliefs.

## Proposed Design

1. **Falsifiable Hypothesis Schema:**
   - Store helper world beliefs as `{id, precondition, action, predicted_outcome, status: candidate | verified | narrowed | retired, evidence_count, counterexamples}`.
2. **Surprise-Triggered Hypothesis Formation & Validation:**
   - When a helper action produces an unexpected Paper server outcome (e.g., blocked placement, missing resource, hostile mob spawn), log a `candidate` hypothesis rather than immediately promoting it to planning memory.
   - Grant planning authority (`verified`) only after independent confirmation across distinct coordinates/episodes; on counterexample, narrow the precondition or transition to `retired`.

## What Not to Take / Non-Goals

- Training a neural latent video world model on Minecraft frames (keep it symbolic/structured over Paper world state).
- Letting helpers execute destructive griefing actions during "falsification experiments" (restrict probes to safe, read-only or reversible actions within owner bounds).

## Acceptance Criteria

- [ ] A Paper reference fixture test mutates a world rule mid-session (e.g., relocating a resource chest or blocking a path) and verifies the helper transitions the old belief to `retired` and validates the updated belief within bounded steps.
- [x] Unverified `candidate` hypotheses cannot override `verified` safety/owner-delegation rules. Offline regression in `minds/test/hypotheses.test.js`: injected authority fields are projected away, verified safety belief and host state remain unchanged, and host token / delegation / controller admission remains required even after advisory promotion.

The blocked-path host-observation fixture also demonstrates retirement and explicit
replacement validation offline. The Paper fixture above remains unimplemented;
this idea is not shipped as live planning or physical acceptance.
