---
status: proposed
priority: medium
created: 2026-12-07
source: monofuel/wayfolk@0db23d9 (native/structure_skills/)
---

# Safe site survey, explicit build defaults, and grade-aware walkable roads

- **Subsystem:** minds
- **Depends on:** `skill-build.md` (#51, shipped)

## Problem / Motivation

When an owner asks a helper to build a geometric structure (wall, platform, stepped pyramid) or connect two plot points with a road without giving exact coordinates or dimensions, naive builders either overwrite existing crops/builds, place blocks in unsupported air, or silently pick surprising dimensions. Wayfolk's `structure_skills/` (`survey.nim`, `clearance.nim`, `road_grade.nim`, `level_sites.nim`) makes site selection and road building safe and predictable.

## Proposed Design

1. **Empty supported footprint survey:** Before placing the first block, scan the candidate footprint inside the owner's claim to verify solid ground support beneath base blocks and zero collisions with existing player-placed blocks, crops, chests, or workstations.
2. **Explicit build defaults before execution:** When the owner omits dimensions (e.g., "build a cobblestone pyramid"), apply bounded safe defaults (e.g., 5×5 base, 3 layers) and report the chosen dimensions in the owner-only acknowledgement template before starting placement.
3. **Grade-aware walkable road builder:** Add a road-building plan between two owner-specified points inside the claim that respects ≤1-block step grade transitions (using slabs/stairs or gentle step-ups where supported), preserves adjacent crops/builds, and skips non-claim cells cleanly.

## Acceptance Criteria

- [ ] Pure-step unit tests in `minds/test/` prove site survey rejects footprints overlapping crops, chests, or existing structures and selects a clean supported footprint inside the claim.
- [ ] Build-default tests prove unspecified geometric shapes emit the explicit default dimensions in the allowed owner reply template before mutating blocks.
- [ ] Road-grading tests prove generated paths have ≤1-block step transitions across uneven terrain and never place outside the claim.
- [ ] `npm --prefix minds test` and `bash scripts/check.sh fast` pass.
