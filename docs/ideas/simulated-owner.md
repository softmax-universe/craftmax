---
status: in-progress
priority: high
issue: 64
source: docs/roadmap.md (M1); docs/launch.md
created: 2026-12-04
---

# Build a simulated owner that plays a player for stories, evals and load

- **Tracking issue:** [#64](https://github.com/softmax-universe/craftmax/issues/64)
- **Milestone:** M1, Complete contract and rig ([roadmap](../roadmap.md))
- **Subsystem:** evals
- **Depends on:** [align-wire-names](align-wire-names.md)
- **Stories:** US-DEV-07, US-OPS-10 ([stories](../stories.md))
- **Tests it must make pass:** `T-SIM-owner` ([tests](../tests.md))

## Problem / Motivation

Every story, eval and load test needs someone to own the helper: join, claim, stock a chest, say a line, look at a block, walk, log off. The demo's owner client is a passive observer.

## Proposed Design

- `evals/owner/`: a Mineflayer player with verbs (`say`, `whisper`, `lookAt`, `clickHelper`, `chooseMenu`, `markRegion`, `stock`, `walkTo`, `logOff`, `logOn`) and observations (blocks, whispers received, inventory, menus).
- Scripts are data (YAML): a list of steps and expectations, with timeouts.
- A wire-level fake for load: the same script verbs without a Minecraft client, driving a fake adapter, for thousands of owners on one machine.
- Personas: adult builder, minor, impatient spammer, vague speaker, griefer neighbour.

## What Not to Take / Non-Goals

- A model playing the owner in CI; scripted only. A model-driven owner can come later as an exploratory tool.

## Acceptance Criteria

- [ ] `T-SIM-owner`: each verb has a test against the reference adapter. Part of #64.
  - [x] Real Paper tests for `say`, `whisper`, `lookAt`, `walkTo`, two-corner stick `markRegion`, `stock`, `logOff`, `logOn`; blocks, whispers and inventory observations.
  - [x] `clickHelper` / `chooseMenu` interfaces and fake-backed tests.
  - [x] Real helper click/menu implementation and tests: `evals/owner/helper-ui.README.md`, `evals/test/owner-helper-ui{,-paper}.test.mjs`; explicit helper/entity and runtime-supplied menu descriptor. Full seven-step demo remains separate.
- [ ] The demo script's seven steps run from a YAML script with no hand-written code. Part of #64.
  - [x] The available player verbs run from the identical YAML on fake and Paper (`evals/scripts/owner-verbs.yaml`).
  - [ ] Helper spawn/claim, block actions, reply, kill and follow need the queued adapter slices before the full seven-step story can run. Part of #64.
- [x] 1,000 wire-level owners run at 1 instruction a minute each on a machine budget no larger than 8 cores (compressed clock).

## Evidence & Current Scope

`npm --prefix evals ci && npm --prefix evals test`: 24 tests, 23 pass, 1 explicitly gated real-server suite skipped; `CRAFTMAX_REAL_OWNER=1 npm --prefix evals test` after `demo/server.sh up`: 33 pass, 0 fail, 0 skipped. Demo CI also runs the real suite.

`taskset -c 0-7 node evals/load.mjs`: 1,000 owners × 60 simulated minutes = 60,000 instructions and `mc.heard` events; 744.97 ms wall, 954.70 ms user + 31.33 ms system CPU, 132.36% of one core, peak RSS 105,836,544 bytes, peak heap 29,122,008 bytes. Worker: Node v22.23.5, 16 host logical CPUs, affinity restricted to 8, effective available parallelism 4 (worker quota). Raw output: `evals/evidence/owner-load.json`. This is a JSON-boundary fake rig result, not 1,000 Minecraft clients or a production capacity claim.

Walking is direct on a cleared plot (not pathfinding); region marking is two actual stick interactions plus a local observation, not adapter claim semantics. The fake has no physics or moderator/mind. All replies are explicit scripted actions; no provider/model is selected.
