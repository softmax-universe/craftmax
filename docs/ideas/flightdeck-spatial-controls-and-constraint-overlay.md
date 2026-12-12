---
status: shipped
priority: high
issue: 310
source: CraftMax Flightdeck spatial UX audit (build-plan.mjs + build-approval.mjs + adapter/preview.md)
created: 2026-12-11
---

# Flightdeck: Interactive `Build Plan` spatial controls, `mc.preview` ghost approval bar & pre-flight `claim`/`floor_y` overlay

- **Subsystem:** examples, connector
- **Depends on:** [2026-12-11-flightdeck-redesign.md](../specs/active/2026-12-11-flightdeck-redesign.md) (`FD-3`, `FD-5`), [2026-12-09-creative-build.md](../specs/active/2026-12-09-creative-build.md) (`CB-5`), `examples/aide-command-deck/build-approval.mjs`
- **Tracking issue:** [#310](https://github.com/softmax-universe/craftmax/issues/310)

## Problem / Motivation

With `FD-3` (`build-plan.mjs`) and `FD-5`, Flightdeck renders a live 3D Isometric and 2D `Y`-Floorplan `<canvas>` of planned, in-flight, receipt-confirmed, and refused voxels. However, the canvas remains read-only while three critical spatial workflows still require typing prose commands or discovering constraint violations only *after* a rejected round-trip:

1. **Pending `mc.preview` ghosts lack 1-click Flightdeck approval/dismissal:** Even with `CRAFTMAX_AUTO_APPROVE_BUILD=1` (`build-approval.mjs`), `public-minor` helpers, survival builds without standing auto-consent, and outstanding exact `mc.preview` leases intentionally require explicit owner confirmation (`!previewActive()`). Today the deck shows no `[✓ Approve Ghost]` or `[✕ Clear Preview]` control bound to the active preview digest/lease.
2. **Part & refusal remediation requires typing coordinates in English:** When 2 roof cells turn rose (`REFUSED · out_of_reach` or `occupied`) or an operator wants to restyle one architectural part (`Spruce Roof`), clicking the part or refusal cluster does not offer a pre-grounded steer or retry action.
3. **Spatial constraints (`claim`, `floor_y`, and sibling helper reach) are invisible until refusal:** Only the currently selected helper's 4.0 m reach circle is drawn, and neither the active claim boundary nor `floor_y` excavation floor is overlaid on the 2D/3D viewport (nor flagged on the gaze chip when `looking_at` lies outside the helper's claim).

## Proposed Design

1. **Exact-digest `mc.preview` Ghost Approval Bar:**
   - Project active `mc.preview` lease metadata (`preview_id`, `digest`, `body`, `bbox`, `expires_at`) to `GET /api/build-plan` / SSE.
   - When an active preview exists for `CRAFTMAX_OWNER`, render a pinned banner inside `Build Plan` with **`[✕ Clear Ghost]`** and the in-game confirm instruction (`/helper preview <id> confirm`), binding Clear strictly to the exact displayed `(body, preview_id, digest, owner_stop_epoch)` tuple so stale clicks after a preview revision or `stop_epoch` rotation fail closed.
2. **Click-Part & Click-Refusal Spatial Steering:**
   - Selecting a horizontal Part chip (e.g. `[■ Spruce Roof 54%]`) or clicking a refused voxel cluster surfaces quick actions: **`[Steer Part…]`** (focusing the composer with a structured part-context pill bound to `{part_id, bbox}` without raw coordinate typing) and, for transient `out_of_reach` clusters, **`[Retry from Stance]`** (submitting a bounded follow-up steer to Speaker/Builder).
3. **All-Fleet 2D Reach + Pre-Flight `claim` & `floor_y` Constraint Overlay:**
   - Render *all* live owner-roster helpers (`Pip`, `Dot`, `Ada`) with distinct labels and dashed `4.0 m` reach circles on the 2D `Y`-Floorplan so spatial crowding or idle helpers are immediately visible.
   - Overlay observed `claim` bounds (`min`/`max` rectangle when `enforce-claims` or claim telemetry is present) and active `floor_y` plane (`mc.clear_area` / basement floor guard), plus an amber pre-flight badge on the `Slow Prompt` / `Vitals` Gaze Anchor chip whenever `owner_snapshot.looking_at` falls outside the targeted helper's claim.

## What Not to Take / Non-Goals

- Bypassing `OwnerTextGate`, `public-minor` safety rules, or adapter-enforced `claim` / `reach` / `stock` checks (`localBuildApproval` and exact preview digest checks remain authoritative).
- Auto-approving modified or expired `mc.preview` digests without fresh owner click confirmation.

## Acceptance Criteria

- [x] Narrowed (owner decision): Flightdeck shows the exact preview and the in-game owner-confirm instruction; there is no Approve button and no new owner-confirmation transport. A Deck-side authenticated-owner confirm transport is a separate, unscheduled idea.
- [x] Sidecar, Connector admission and Paper verify draft Clear against the exact `(body, preview_id, digest, owner_stop_epoch)`.
- [x] UI tests verify clicking a Part chip or refused voxel populates a structured part/cell steer target in the composer and renders all live owner helpers' 4.0 m reach circles on the 2D floorplan.
- [x] Canvas projection tests verify `claim` boundary rectangles, `floor_y` datum lines, and out-of-claim `looking_at` warnings render accurately when claim/floor metadata is present and hide cleanly when claims are off.
- [x] `node --test examples/aide-command-deck/test/*.test.mjs` and `node --test driver/test/send-site-census.test.mjs` pass.

## Current status

Flightdeck shows the exact ghost and the confirm instruction; it has no Approve button. The authenticated owner confirms via `/helper preview <id> confirm` in Minecraft. Flightdeck Clear applies only to the exact current draft. Spatial overlays are display-only and steering submits a pinned request through the existing native product.

Closes #310.
