---
status: shipped
priority: high
created: 2026-12-07
source: monofuel/wayfolk@0db23d9 (native/memories/, docs/voice.md)
---

# Scoped memory privacy (owner-private vs. plot-shared vs. village-public)

- **Subsystem:** minds
- **Depends on:** `helper-memory.md` (#49, shipped). Delegation remains separate; this slice grants no delegate authority.

## Problem / Motivation

Once helpers support owner delegation, multi-player plots, or shared village spaces, a flat per-helper memory file risks leaking private facts taught by an owner (e.g., private stash locations, personal notes) to delegates or other players. Wayfolk enforces a strict visibility boundary where facts taught privately stay readable only by the player who taught them.

## Proposed Design

1. **Explicit visibility tags on `minds/memory/` records:**
   - Tag every memory entry with `visibility: "owner_private" | "plot_shared" | "village_public"` plus `authorId` (keyed `p_*` player ID, never raw account name).
   - Default to `owner_private` for all owner-addressed memories unless explicitly stored as shared.
2. **Reader-scoped filtering before prompt projection:**
   - Require the caller's authenticated `readerId` (`p_*`) when reading memory for grounding or replies.
   - `owner_private` records are returned **only** when `readerId === authorId`; delegates and bystanders never see them in prompts, status answers, or memory listings.
3. **Fail-closed defaults & zero raw world text:**
   - Missing or unrecognized `visibility` fails closed (treated as `owner_private`).
   - Preserve existing positive-projection isolation: world text (signs, books, entity names) still never enters memory.

## What Not to Take / Non-Goals

No implicit sharing, visibility promotion during consolidation, raw-world-text storage, or new delegation authority. Shared reads require current authenticated plot/village membership even for the author; missing reader or author identity denies access.

## Acceptance Criteria

- [x] Unit tests in `minds/test/` prove `owner_private` facts are readable only by `authorId`, invisible to delegates/other `p_*` readers, and fail closed when visibility metadata is missing/malformed.
- [x] Red-team / prompt-projection tests confirm private owner facts cannot leak into delegate replies or village ambient turns.
- [x] `npm --prefix minds test` and `bash scripts/check.sh fast` pass.

## Implementation & Evidence

`minds/memory/privacy.js` positively projects places/preferences and filters by
authenticated reader and exact plot/village membership. Reflections retain the
same tags, with scope-separated consolidation and bounded eviction. Storage binds
the owner identity before dispatch; runtime named-place grounding requires an
explicit reader. Legacy authorless rows remain quarantined, not adopted.
`minds/test/scoped-memory-privacy.test.js` exercises private/shared/delegate and
anonymous reads, malformed metadata, disk reopen and actual prompt boundaries.
The [memory contract](../../minds/memory/README.md#scoped-fact-privacy) documents
trusted checkpoint APIs versus reader-facing facts. No production membership,
delegation authority or free-text memory is added.
