---
status: shipped
priority: medium
issue: 127
source: coworld-minecraft bot/blueprint/format.js (expand, validateBlueprint, findFloating, validateAgainstWorld, buildOrder, materialTotals, shoppingList, verify), bot/blueprint/executor.js (previewBlueprint, dry), bot/blueprint/bank.js
created: 2026-12-09
---

# Validate build designs for support and report a dry bill of materials before any block moves

- **Subsystem:** minds, connector
- **Depends on:** [skill-build](skill-build.md) (#51, `minds/core/build.js`), active spec [creative-build](../specs/active/2026-12-09-creative-build.md) (CB-1, CB-3, CB-7)

## Problem / Motivation

CraftMax's build path checks support only while building: `minds/core/build.js` looks for an observed supported frontier at each step and asks for help when none exists (`build.README.md`). The wire `mc.blueprint` is four named shapes under 96 cells with no plan output. So a design with a floating roof or a detached part is accepted, runs, and stops halfway. The creative-build spec already requires that "unsupported or inaccessible designs ... cannot be advertised as ready to build" and that the material bill separate desired total from fresh stock, but it does not say how support is proven before execution or how a finished build is checked cell by cell.

coworld-minecraft's `bot/blueprint/format.js` does this as pure functions over a fake world: `findFloating` (a placed cell is supported if it rests on ground, touches a kept block, lines a dug cavity or touches a supported placed cell), `buildOrder` (simulated bottom-up placement that returns the `unsupported` remainder), `materialTotals` (only cells the world does not already satisfy), `shoppingList` (missing after inventory, minus what digging returns), and `verify` (`correct`, `missing`, `wrong`, `unknown`, `pct`; unknown cells are never counted as air). Its `dry:true` returns all of this as a preview with no effects.

## Proposed Design

- `minds/core/build-plan.js` (pure, under 500 lines, no clock or I/O), taking the same `placements` cells `expandBuild` produces:
  - `validateSupport(cells, survey)`: returns `floating` cells using the coworld support-chain rule against observed solid cells only; non-solid or unknown neighbours never count as support (matches the existing conservative classifier).
  - `simulateOrder(cells, survey)`: a geometric support witness, plus any proven `unsupported` tail. This is not the executor schedule (held-material batching and fresh runtime observations can change it), and never proves reachability.
  - `billOfMaterials(cells, survey, stock)`: `{needs, alreadyCorrect, fromStock, missing}` where `fromStock` counts only fresh container views; no dig credit unless the plan includes clearing.
  - `verifyBuild(cells, observed)`: `{total, correct, missing, wrong, unknown, pct}`.
- `build.js` refuses to start (code `unsupported_design`, cells listed, capped at 16) only for a complete matching unsupported preflight. Bind exact design revision/origin, source/cells and supplied survey/claim/stock revisions. Unknown/stale evidence stays draft; legacy absent/incomplete preflight preserves admission. Planning grants no execution authority; fresh execution-time checks remain.
- A `dry` flag on the connector-side build composite returns the plan, bill and order without sending any `mc.*` op. CB-1 calls `billOfMaterials` for its material label and exports `verifyBuild` for the separately owned CB-7 world-rubric integration, so the creative pipeline and plain builds share one definition.

## What Not to Take / Non-Goals

- The spawner/mob-farm design bank (`bank.js`), water-source cells, `openings`, and `clear` volumes inside a build: they need digging and fluids that CraftMax builds do not do.
- The 6000-cell limit: keep CraftMax's 1-4096 cell bound.
- Any change to the wire `mc.blueprint` op or a new server-side build op (the creative spec forbids `mc.build`).
- Previews, renders or ghosts: CB-1 and CB-5 own those.

## Acceptance Criteria

- [x] `node --test minds/test/build-plan.test.js`: a hut with a roof one cell above its walls passes; the same roof shifted up one cell reports every roof cell as floating; an L-shaped overhang that reaches ground through placed cells passes.
- [x] `buildStep` with complete matching unsupported evidence returns `unsupported_design` and zero actions (`minds/test/build.test.js`); absent/draft reports retain legacy behavior.
- [x] `verifyBuild` never counts an unobserved cell as `missing` or `correct`; observed stone where oak planks is wanted is wrong.
- [x] Dry run sends zero `mc.*` requests, including missing/stale stock/survey, and its bill matches the pure reducer (`connector/test/creative-build.test.mjs`).
- [x] Guarded full minds suite and <500-line pure module; see PR checks for final-head evidence.

## Evidence & Outcome

Shared reducer and host contract: [build.README.md](../../minds/core/build.README.md#snapshot-preflight-127).
This slice does not implement creative critique, preview/ghost, clearing, fluids,
reachability proof or a new wire operation. Complete means complete supplied
snapshot evidence, never build permission or a ready-to-execute promise.
