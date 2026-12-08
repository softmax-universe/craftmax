---
status: proposed
priority: medium
created: 2026-12-07
source: monofuel/wayfolk@0db23d9 (AGENTS.md)
---

# File-size decomposition guard and fix-model-at-source engineering hygiene

- **Subsystem:** docs, ops
- **Depends on:** none

## Problem / Motivation

As CraftMax's `minds/`, `client-adapter/`, and `connector/` subsystems grow under parallel autonomous workers, oversized monolithic files (`>1,000` LOC) create merge-conflict churn and slow down reviews, while patching LLM tool-selection mistakes with ad-hoc regex intent routers compounds complexity. Wayfolk's `AGENTS.md` prevents both with a hard `<1,000` LOC source-file rule (`500` LOC review trigger for skill modules) and an explicit *"fix model behavior at the source"* policy.

## Proposed Design

1. **File-size lint probe in `.repopt/repo-loop.yaml` (advisory/ratchet):**
   - Add a lightweight Python probe that flags any **newly added** hand-written source file over `1,000` lines (and skill modules under `minds/` over `500` lines) while grandfathering existing files via a small allowlist that only shrinks over time.
   - Exclude generated files, JSON fixtures/recordings, and lockfiles.
2. **Document invariants in `AGENTS.md` and `.repopt/notes/worker.md`:**
   - Add concise guidance on keeping hand-written source files under `1,000` LOC (splitting by responsibility before growth) and fixing LLM tool-selection/grounding errors by inspecting traces and tightening prompts/schemas rather than layering brittle regex intent routers on top.

## What Not to Take / Non-Goals

No bulk decomposition of existing files, generated-source caps, or replacement of deterministic safety/authorization checks with prompts. Existing oversized files are grandfathered; this proposal adds only the ratchet and concise engineering guidance.

## Acceptance Criteria

- [ ] `.repopt/repo-loop.yaml` includes the ratchet file-size probe and `repopt doctor . --run-probes` passes cleanly on `main`.
- [ ] `AGENTS.md` and `.repopt/notes/worker.md` encode the file-size cap and fix-model-at-source rule concisely (keeping `.repopt/notes/worker.md <= 4,000` tokens).
- [ ] `docs_and_partner_boundary_check` and `bash scripts/check.sh fast` pass.
