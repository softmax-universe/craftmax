---
status: proposed
priority: medium
created: 2026-12-07
source: monofuel/wayfolk@0db23d9 (knowledge/, docs/harness.md, docs/model-routing-and-traces.md)
---

# Version-pinned Minecraft 1.21.8 knowledgebase, auto-generated tool docs, and reasoning-effort routing

- **Subsystem:** minds, docs
- **Depends on:** `cogent-skill-synthesis-loop.md` (ready), `model-port.md` (#48, shipped)

## Problem / Motivation

LLM planners and skill synthesizers frequently hallucinate Minecraft version mechanics (e.g., wrong tool tiers, reach distances, smelting fuels, or block support rules), drift out of sync with evolving `spec/v0.1/` schemas, or waste latency/tokens running heavy reasoning on trivial status replies. Wayfolk solves these three issues cleanly via a dedicated `knowledge/` folder, schema-generated LLM tool docs, per-purpose reasoning budgets, and concise failure reflections.

## Proposed Design

1. **Version-pinned Minecraft `1.21.8` mechanics knowledgebase (`docs/knowledge/`):**
   - Separate generic Minecraft Java `1.21.8` mechanics (3D reach/aiming, tool harvest tiers, smelting/fuel values, block support/collision rules) from developer docs and per-world memory so prompts and skill synthesis have a single audited source of truth.
2. **Schema-generated LLM tool/skill reference:**
   - Generate the LLM-facing `mc.*` action/capability reference directly from `spec/v0.1/` JSON Schemas (checked in CI for drift) so prompt tool descriptions can never diverge from the actual wire contract.
3. **Per-purpose reasoning-effort split on `model-port`:**
   - Add an optional `reasoningEffort` hint (`none` for routine owner chat/status replies; `medium`/`high` for Arc program synthesis, repair, and skill synthesis) so providers/routers optimize latency and cost without changing deterministic reducer contracts.
4. **Structured failure reflections:**
   - When a job/program hits a repeated failure (`no_path`, `out_of_reach`, `no_support`), persist a concise, bounded, world-text-free structured lesson (coordinates + failure code + constraint—never raw sign/chat prose) in helper memory for future planning.

## Acceptance Criteria

- [ ] `docs/knowledge/` exists with verified Minecraft `1.21.8` mechanics pages and zero internal Softmax runtime leaks.
- [ ] A deterministic generator script produces the LLM tool reference from `spec/v0.1/` and a test fails if checked-in/generated output drifts from the schema.
- [ ] `minds/model-port/` supports and unit-tests the `reasoningEffort` hint (`none` vs. planning/repair), and failure-reflection storage tests verify bounded size and zero raw world-text leakage.
- [ ] `npm --prefix minds test` and `bash scripts/check.sh fast` pass.
