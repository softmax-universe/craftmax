---
status: idea
priority: medium
issue: 311
source: CraftMax Flightdeck creative building UX audit (build-plan.mjs + adapter receipts)
created: 2026-12-11
---

# Flightdeck: Receipt-backed per-part and last-task Creative Undo (`Revert Part & Re-Steer`)

- **Subsystem:** examples, connector, minds
- **Depends on:** [2026-12-11-flightdeck-redesign.md](../specs/active/2026-12-11-flightdeck-redesign.md) (`FD-3`, `FD-5`), [2026-12-09-creative-build.md](../specs/active/2026-12-09-creative-build.md)
- **Tracking issue:** [#311](https://github.com/softmax-universe/craftmax/issues/311)

## Problem / Motivation

In Creative mode (`capabilities.creative === true`), the highest-friction failure mode during iterative architectural builds is partial regret: a helper builds the foundation and walls well, then places an unwanted roof style or misplaces an interior partition. Clicking **`■ Stop`** halts further placement immediately, **but leaves 100+ unwanted blocks in the world** that the player must either demolish manually or describe in error-prone prose.

Because `FD-3` (`build-plan.mjs`) and terminal adapter receipts (`evidence.changed`) already attribute placed/cleared coordinates to specific `partId`s and `taskId`s, Flightdeck has the exact spatial provenance needed to offer bounded 1-click Creative rollback when pre-mutation block baselines are retained.

## Proposed Design

1. **Bounded Pre-Image Ledger for Creative Jobs (`<= 4,096` cells):**
   - When `capabilities.creative === true`, record a bounded per-cell baseline (`prior_block` from pre-build `mc.query` scan/site survey, or `"unknown"` when unobserved) alongside adapter-confirmed `evidence.changed` coordinates keyed by `(job_id | task_id, part_id)`.
   - Never guess `"minecraft:air"` for unobserved terrain that was excavated without a pre-read; cells with `"unknown"` prior state are excluded from automatic restore and reported honestly in the revert preview count (`restorable / total changed`).
2. **1-Click `[↶ Revert Part]` & `[↶ Undo Last Task]` in Flightdeck (Creative Only):**
   - Expose `[↶ Revert Part]` on the selected Part chip in `Build Plan` and `[↶ Undo Task]` on completed/stopped creative build tasks in `Work & Factory` (hidden automatically whenever `capabilities.creative !== true`).
   - Clicking issues a single loopback-guarded request that first runs `Unified Stop` on the owning helper/task (fencing late builder writes via `owner.stop_epoch`), then executes a bounded creative restore controller (`mc.goto` + `mc.fill_area` / `mc.blueprint` / `mc.clear_area` over confirmed-known pre-images in top-down structural order) and focuses the composer with `"Re-steer <Part Name>…"` ready.
3. **Strict Custody & Grief-Guard Boundaries:**
   - Every restore operation runs through normal `Connector` + adapter claim, reach, and `owner.stop_epoch` checks — never raw RCON `/fill` console bypasses — and only touches coordinates attested by `source: "adapter"` `evidence.changed` receipts for the current `CRAFTMAX_OWNER` session.

## What Not to Take / Non-Goals

- Survival-mode undo (where block breaking, tool durability, drops, and chest restocking have physical conservation rules).
- Bypassing adapter claim/protection checks via RCON `/fill` or fabricating `"minecraft:air"` pre-images for unscanned terrain.

## Acceptance Criteria

- [ ] Unit tests prove the bounded (`<= 4,096`-cell) creative pre-image ledger records observed `prior_block` states before placement/clearing, marks unscanned cells `"unknown"` (never fabricating air), and restricts controls strictly to `capabilities.creative === true`.
- [ ] Integration fixture tests prove `[↶ Revert Part]` stops in-flight writes on the part's helper first, restores only receipt-confirmed cells with known pre-images in top-down order via normal adapter actuators, updates `build-plan.mjs` voxel states from the resulting adapter receipts, and aborts immediately on `mc.stop` or `stop_epoch` rotation.
- [ ] `node --test examples/aide-command-deck/test/*.test.mjs connector/test/*.test.mjs` and `node --test driver/test/send-site-census.test.mjs` pass.
