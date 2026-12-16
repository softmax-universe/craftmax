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

- [x] Owned disposable Paper reference exam relocates exposed resources mid-session; five fresh helper `mc.query nearest_blocks` receipts support two distinct initial coordinates/episodes, retire the old advisory belief after observing stone at a former resource, and independently verify two replacement coordinates/episodes. `CRAFTMAX_HYPOTHESIS_PAPER=1 node --test evals/jobs/hypothesis-paper.test.mjs`; durable reopen asserts retirement, exact counterexample and replacement evidence.
- [x] Unverified `candidate` hypotheses cannot override `verified` safety/owner-delegation rules. Offline regression in `minds/test/hypotheses.test.js`: injected authority fields are projected away, verified safety belief and host state remain unchanged, and host token / delegation / controller admission remains required even after advisory promotion.

## Evidence & Outcome

The owned Paper 26.4 reference exam passed with five evidence queries, zero model
requests, old-resource retired (two supports, one counterexample), and replacement
verified (two new supports). `node --test evals/test/hypothesis-paper.test.mjs`
checks fixture opt-in/config gating plus refused, replayed, absent, ambiguous,
stale and unvalidated evidence regressions offline; these authored responses are
not physical proof. The Paper exam compares the post-operator-edit plot clone,
helper position and inventory after read-only queries. RCON provisions and
corroborates only; it never supplies ledger evidence or helper success.

Run on a fresh owned server as in `evals/jobs/README.md`, with explicit absolute
`CRAFTMAX_STATE`, loopback host/ports and `CRAFTMAX_JOBS_DISPOSABLE=yes`;
the exam acquires the existing disposable lease before fixture acquisition and
releases sockets, temporary memory and lease on exit. Optional
`CRAFTMAX_HYPOTHESIS_TRACE=/absolute/local/path.json` retains actual query receipts
locally. Stop the owned server afterward and verify all four ports closed.

This qualifies the existing opt-in owner/world-private advisory ledger only.
The host chooses symbolic beliefs and maps trusted observations; there is no
live planner, automatic experiment generator, runtime admission, public wire
change or inference. Verified beliefs still grant no safety/delegation authority.
The broader autonomous-planning offer remains unshipped, so status stays proposed.
