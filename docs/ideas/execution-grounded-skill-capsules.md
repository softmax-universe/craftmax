---
status: shipped
priority: high
issue: 295
source: SkillCache (Ni et al., NVIDIA, NeurIPS 2026 AgenticOS Workshop, arXiv:2611.10022)
created: 2026-12-11
---

# Execution-grounded skill capsules for parameterized `minds/programs/` templates

- **Subsystem:** minds
- **Depends on:** `arc-job-programs.md` (#88, shipped), `wayfolk-sleep-consolidation-and-demo-learning.md` (shipped); companion general-purpose runtime idea in [`softmax-universe/coglet#649`](https://github.com/softmax-universe/coglet/issues/649).
- **Tracking issue:** [#295](https://github.com/softmax-universe/craftmax/issues/295)
- **Reference:** *How Much Skill Orchestration Can LLM Agents Compile Away? Execution-Grounded Specialization for Token-Efficient Skill Use* (Jiayi Ni, Zac Wang, Alex Zhang, Zheng Liu, Roopa Prabhu — NVIDIA, NeurIPS 2026 AgenticOS Workshop, [arXiv:2611.10022](https://arxiv.org/abs/2611.10022))

## Problem / Motivation

CraftMax already has bounded pure-step helper programs (`minds/programs/`, including owner-confirmed `DemonstrationLearning`) and a strict schema-validated host `model-port` (`llm.complete` → `llm.reply`). However, recurring multi-step player requests (e.g., *"clear that corner, haul the cobble to the east chest, then build a 5×5 foundation"*) still force a choice between hardcoding a dedicated mind or paying repeated LLM orchestration turns on every invocation.

SkillCache shows that zero-shot skill compilation is brittle, whereas **execution-grounded specialization**—compiling a completed invocation trace into a **parameterized capsule** of executable regions plus residual natural-language instructions and source-skill fallback—cuts LLM token usage by ~74–81% while preserving task success and transferring from strong compiler models to smaller/cheaper executors.

## Proposed Design

Extend `minds/programs/` rather than building a separate capsule runtime:

1. **Parameterized capsule template over `minds/programs/`:**
   - Represent a compiled capsule as a typed, fuel-bounded `minds/programs/` AST with **symbolic/relative parameter slots** (plot-relative offsets, material tags, container roles such as nearest matching chest) instead of literal world coordinates or single-run IDs.
   - Require 1 completed verified trace (or 2–3 consolidated traces) to extract executable regions, stripping all raw world prose (chat, signs, books, actor names) per `observation-text-as-data.md` (#60).
2. **Guard-checked deterministic regions + mid-capsule residual `llm.complete` handoff:**
   - Because Minecraft world state is non-stationary (blocks move, chests empty, claims change), attach explicit precondition/postcondition guards verified against host receipts and fresh observed goals.
   - When a guard trips (inventory full, missing material, unexpected obstruction), hand off **mid-capsule** to an explicit residual `llm.complete` node (or fall back to the pinned source skill) rather than restarting the entire workflow.
3. **Owner-confirmed / host-gated admission (no inline self-patching):**
   - Preserve CraftMax's invariant that leaf helpers never self-patch or execute freeform prose. Compiled capsule drafts remain inert until admitted through the existing authenticated owner confirmation gate (mirroring `minds/programs/demonstration.js`) or signed `FactoryCoglet` `manage.patch` delivery.
   - All existing claim, capability, fuel (`<= 32` leaves / 4096-step ceiling), stop-barrier, ban, and consumed-ID checks remain authoritative on every replay.
4. **Cross-model / low-cost server replay:**
   - Compile capsules once (offline or with a frontier model); replay warm deterministic regions with zero LLM calls and route only residual branches to a small/cheap model or deterministic fallback.

## What Not to Take / Non-Goals

- Building a second execution engine alongside `minds/programs/` or running arbitrary generated JS/scripts inside helper minds.
- Caching high-variance social dialogue in `village-director` (capsules target recurring helper jobs and structured daily errands, not creative NPC conversation).
- Changing the CraftMax Paper wire protocol (`spec/v0.1/`) or bypassing server-side claim/moderation enforcement.

## Acceptance Criteria

- [x] Unit tests in `minds/test/` prove a recorded multi-step helper trace compiles into a parameterized `minds/programs/` capsule with relative/symbolic slots, strips all raw world prose, and replays warm with zero `llm.complete` calls when guards hold.
- [x] Guard-trip tests prove a mid-run world change (empty chest, missing block, or claim boundary) transitions cleanly to the residual `llm.complete` node (with recorded `model-port` replies, no live network) or source-skill fallback while preserving stop barriers and fuel/claim checks.
- [x] Security tests prove unconfirmed capsule drafts fail closed on export/replay and out-of-claim or out-of-kit slots are rejected before any action is emitted.
- [x] `npm --prefix minds test` and `bash scripts/check.sh fast` pass.
