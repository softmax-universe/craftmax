---
status: shipped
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

- [x] `.repopt/repo-loop.yaml` includes the ratchet file-size probe and `repopt doctor . --run-probes` passes cleanly (also required on merged `main`).
- [x] `AGENTS.md` and `.repopt/notes/worker.md` encode the file-size cap and fix-model-at-source rule concisely (keeping `.repopt/notes/worker.md <= 4,000` tokens).
- [x] `docs_and_partner_boundary_check` and `bash scripts/check.sh fast` pass.

## Shipped Design & Verification

- `source_file_size_ratchet` runs stdlib Python negative controls plus `scripts/file_size_ratchet.py`. Physical lines include comments/blanks and an unterminated last line. The engineering target is `<1,000`; the probe rejects `>1,000` (all `minds/` source, including tests/host glue: `>500`). It scans tracked and nonignored untracked source extensions, excluding generated/vendor/build paths, `*.generated.*`, JSON/JSONL and locks. A `@generated` comment alone grants no exemption.
- `.repopt/file-size-allowlist.json` maps grandfathered paths to exact current LOC. The initial census needs no exemptions (the oversized vendored generated binding is excluded). Lower ceilings with every shrink, remove entries at/below the limit or on deletion; never add entries or raise ceilings. The probe compares against `--base-ref` / `CRAFTMAX_GATE_BASE` (default `origin/main`); missing history fails closed. First adoption can only grandfather already-oversized base files.
- `python3 -m unittest discover -s scripts -p 'test_file_size_ratchet.py' -v`: 14 real-Git tests cover boundaries, new/modified files, shrink/regrowth, exemption injection, missing history, exclusions and source symlinks. `repopt doctor . --run-probes --quiz`: 123 checks pass; `bash scripts/check.sh fast`: 135 recorded metrics pass (jobs/stories not run). No model/runtime behavior or safety guards changed.
