---
status: rejected
priority: low
issue: 78
source: docs/roadmap.md (M6); docs/launch.md
created: 2026-12-04
---

# Add a browser view of the reference server for people without a Minecraft client

- **Tracking issue:** [#78](https://github.com/softmax-universe/craftmax/issues/78)
- **Milestone:** M6, Safety, debugging, views and operations ([roadmap](../roadmap.md))
- **Subsystem:** driver
- **Depends on:** none
- **Stories:** US-DEV-06 ([stories](../stories.md))
- **Tests it must make pass:** `T-VIZ-viewer` ([tests](../tests.md))

## Problem / Motivation

Showing the demo needs a Minecraft client and an account. A browser view lets anyone at Softmax or the server operator watch an allay work from a link.

## Proposed Design

- Run prismarine-viewer from the owner client (first check it supports 1.21.8 with the pinned Mineflayer; record the result).
- `demo/run.sh --hold --viewer` serves it on the tailnet only.
- If it doesn't support the version, fall back to recording the demo with the same tool on the nearest supported version, or close this as rejected with the evidence.

## What Not to Take / Non-Goals

- Exposing it on the public internet.
- A custom renderer.

## Acceptance Criteria

- [ ] A person opens the URL and watches the demo script's allay move a block.
- [x] Or: the idea is marked `rejected` with the version evidence.

## Evidence & Outcome

Rejected on 2026-12-04 against craftmax baseline `03ab188` (Paper 1.21.8 build 60,
Mineflayer **4.39.0**, Node **22.23.5**, driver minecraft-data **3.119.0**).
The npm registry's latest prismarine-viewer was **1.33.0**; this is a rejection of
that published candidate, not a claim about future releases.

Reproduce without changing driver/package.json or its lockfile:

```sh
npm --prefix driver ci --no-audit --no-fund
npm install --prefix driver/.viewer-probe --ignore-scripts --no-audit --no-fund prismarine-viewer@1.33.0
node driver/spike/viewer-support.mjs
rm -rf driver/.viewer-probe
```

The probe exits 0 when it reproduces the incompatibility (not when a viewer
works). Observed output: `mapped: "1.21.4"`, `exactBlockStates: false`,
`exactTextures: false`, `fallbackBlockStates: true`,
`outcome: "unsupported-exact-version"`. No unsupported-version exception is
thrown: `viewer/lib/version.js` silently maps 1.21.8 to the last supported 1.21
release, 1.21.4. `Viewer.setVersion` passes that mapped version to the world
renderer and its chunk workers. The published textures and block-state assets
stop at 1.21.4. Exercising the published `public/worker.js` in a Node VM with
browser globals confirms that its 1.21.4 version initialization succeeds, while
forcing 1.21.8 throws **`Error: Do not have data for 1.21.8`**. Updating only
Node-side minecraft-data cannot update this prebuilt browser bundle. The
ordinary path avoids that error only by using the wrong registry.

This is not evidence of correct 1.21.8 rendering: state ID
**6780** means **stone_bricks** in 1.21.8 but **infested_cracked_stone_bricks** in
1.21.4. The viewer's raw block-state updates would therefore be interpreted using
the wrong registry, even if its HTML page served successfully.

Nearest supported release: **1.21.4**. A recording on a downgraded server would
not demonstrate the pinned 1.21.8 reference demo. Choose the explicit rejection
path instead of changing Paper/Mineflayer pins, forking the renderer or claiming
an approximate recording is the demo. No live server, browser-render or
T-VIZ-viewer pass is claimed. No viewer dependency, listener, `--viewer` flag or
CI viewer step is installed; slice 6 must not advertise one on this evidence.
The visual acceptance box remains open; the alternative rejection criterion
settles #78.
