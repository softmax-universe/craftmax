---
status: ready
priority: high
issue: 136
source: softmax-universe/coglet (skills/minecraft), softmax-universe/aide-harness (policies/minecraft-fast-loop.js), softmax-universe/coworld-minecraft-api (server/craftmax-gateway), softmax-universe/coworld-minecraft (bot/ act kinds)
created: 2026-12-09
---

# One home for Minecraft: move Minecraft code from coglet and aide-harness into CraftMax

- **Subsystem:** skills (new), examples (new), connector, driver
- **Active spec:** [2026-12-09-minecraft-consolidation.md](../specs/active/2026-12-09-minecraft-consolidation.md)
- **Owner directive:** CraftMax is the single home for Minecraft. coglet must contain no
  Minecraft-specific code or docs; aide-harness's Minecraft parts move too. All
  `softmax-universe` code is internal, so licensing is not a blocker.

## Problem / Motivation

Minecraft code lives in four repos. The cogent skill pack (20 skills, runner, synthesis) sits in
`coglet/skills/minecraft/`, with a stale copy of CraftMax's wire contract. The model-free fast-loop
daemon sits in `aide-harness`, which CraftMax's own low-latency spec says must not hold Minecraft
workflows. The multi-owner gateway sits in `coworld-minecraft-api` and runs CraftMax source from an
old commit through a tarball-and-symlink script. As a result CraftMax's demos and CI need a sibling
coglet checkout at a pinned commit, its benchmark fetches a pinned harness, and CraftMax changes are
never tested against the gateway that runs them in production.

## Proposed Design

- Move the skill pack to `skills/cogent/`, validate against `spec/v0.1` instead of the stale copy,
  file gaps through `connector/ticket-sink.mjs`, and point both examples at the in-repo pack.
- Fold coglet's skill-synthesis idea and spec into CraftMax's
  [cogent-skill-synthesis-loop](cogent-skill-synthesis-loop.md) docs.
- Move the fast-loop daemon and its tests into `examples/aide-fast-loop/` and drop `HARNESS_PIN`.
- Move the gateway into `connector/gateway/`, publish a `craftmax-connector` tarball on release,
  move the cogent guide to `docs/cogent-guide.md`, and have `coworld-minecraft-api` install the
  tarball.
- Then delete the Minecraft parts from coglet and aide-harness, and refresh the coworld act-kinds
  fixture. Eight one-PR slices; see the spec §5.

## What Not to Take / Non-Goals

- No behaviour changes beyond the move (stale contract copy and duplicate ticket filer are dropped).
- No adapter, `spec/v0.1` or Paper/Fabric 26.4 work; PRs #114, #118, #119 are not redone.
- CraftMax keeps depending on the generic coglet runtime crates; only coglet's dependence on
  Minecraft goes.
- aide-harness keeps `agent-token.js` (platform concern). coworld-minecraft's own `bot/` and
  `game-pack/skills/` are that repo's follow-up.

## Acceptance Criteria

- [ ] No CraftMax file loads `../coglet/skills`, `COGLET_DIR`, `--coglet-dir` or `HARNESS_PIN`;
      `node examples/cogent-e2e/run.mjs --offline` passes from a clean CraftMax checkout alone.
- [ ] `node --test skills/cogent/tests/*.test.mjs` passes in CraftMax CI.
- [ ] coglet word-list grep is clean except one pointer line each in `skills/README.md` and
      `docs/ideas/README.md`.
- [ ] aide-harness has no Minecraft policy, tests or fixtures; only `agent-token` files remain.
- [ ] coworld-minecraft-api installs a released `craftmax-connector` tarball by SHA-256 and has no
      `fetch-gateway.sh`.
