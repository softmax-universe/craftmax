---
status: idea
priority: medium
issue: 146
source: cocraft-coworld-factory workspaces/mc-body/src/render.rs, vision_actions.rs, workspaces/mc-mcp/src/manual.md (see/turn/walk); macromackie-minecraft-lab workspaces/minecraft/camera/src/render-camera.ts, trace.ts; craftmax evals/programs/evidence/grounded-camera/
created: 2026-12-09
---

# Add an opt-in first-person view to helper observation

- **Subsystem:** minds (renderer), connector (tool surface), evals
- **Depends on:** [observation-text-as-data](observation-text-as-data.md), [pointing-and-regions](pointing-and-regions.md); shares a rasterizer with CB-1 in [2026-12-09-creative-build](../specs/active/2026-12-09-creative-build.md)

## Problem / Motivation

Helpers see the world only as text lists: up to 128 near blocks, 256 scan blocks and 128 entities from collision rays of radius 16 (`docs/demo/adapter.md`). A vision model can't use that for "the red tower" or "that thing over there". CoCraft gives its cogents `see` (a POV JPEG, or a four-way contact sheet), `turn` (by direction, by normalized `screenX/screenY` on the last image, or `lookAt` a named target) and `walk toward` a visible landmark. These rest on a ~2.6k-line software voxel raymarcher (`render.rs`) over the body's loaded chunks. Macromackie does the same in about 200 lines of TypeScript: a 144×96 PNG from visible blocks with a flat colour per material. CraftMax already records camera state (`mc.heard.looking_at`); the grounded-camera evidence shows a stale camera changes grounding, so view is a real input, not decoration.

## Proposed Design

- **Pure renderer:** `minds/vision/render.js` turns an observation snapshot (the same blocks and entities `mc.state` already returns, plus body eye position, yaw and pitch) into an RGB buffer. It uses a DDA raymarch with flat material colours, starting from macromackie's `render-camera.ts`/`trace.ts`. It has no textures and no I/O, so it is deterministic and byte-identical for identical input. It shares the voxel lookup and colour table with CB-1's isometric renderer; only the camera differs.
- **Host-side encode:** PNG encoding and size caps live in the connector, outside the pure reducer. The image goes to the model port as an attachment only when the cogent asks for it.
- **Tools (connector, opt-in setting `vision.pov`):** `see {mode: pov|around}`; `turn {direction?|screen:{x,y}|look_at?}`; `walk_toward {landmark|screen}`. v0.1 has no helper head-rotation op (only `villager.look`), so the camera is a host-side virtual camera at the helper's eye: `turn` changes only its yaw/pitch, and a pixel resolves through the same camera to a block or entity, which then goes to existing `mc.goto`, `mc.dig` or `mc.place` with their claim and reach checks. No new wire op.
- **Honesty:** the renderer gets only blocks the body has seen (the adapter's sight rays), so an image never shows more than the text observation (no x-ray).

## What Not to Take / Non-Goals

- No Mojang textures or extracted atlases in git or in the image (CoCraft forbids committing them, and the pinned build must work offline). Flat colours first.
- No GPU or headless client renderer, and no Azalea dependency (CoCraft's renderer reads Azalea's live client).
- Vision does not replace text observation or grounding. Code keeps the claim, reach and authorization checks; vision only picks targets.
- Not a spectator or browser view for people (see [demo-viewer](demo-viewer.md), rejected, and [traces-export-and-browser-replay](traces-export-and-browser-replay.md)).

## Acceptance Criteria

- [ ] `node --test minds/test/vision-render.test.js`: identical snapshots give byte-identical buffers. Golden frames for a gate scene (gold and blue pillars, as in macromackie `course.ts`) match. A block absent from the snapshot never colours a pixel.
- [ ] Round-trip: for every visible block centre in the golden scene, `turn {screen}` at its projected pixel yields a yaw/pitch whose centre ray hits that block (pure test).
- [ ] Paper test (`CRAFTMAX_PROGRAM_PAPER=1`): `walk_toward {screen}` on the pixel of a placed gold block sends one `mc.goto` to within 2 blocks of it; RCON confirms the helper's final position; a pixel on an unseen or out-of-claim block is refused before any wire call.
- [ ] Opt-in: with the connector's `vision.pov` setting off (default), the tools are absent and tool/prompt bytes are unchanged (snapshot test).
- [ ] A recorded vision eval on 10 landmark instructions ("walk to the gold gate") beats the text-only baseline on arrival rate, using recorded model replies only, no provider spend.
