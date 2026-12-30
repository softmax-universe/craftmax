# Observed portal-frame survey (standalone)

Part of #144: read-only Minecraft geometry/material reporting, not a registered
skill, action policy, builder, repairer, igniter or portal-crossing strategy.
No IO, shared registry, wire action or generic coglet engine change is involved.

## API

```js
import { surveyPortalFrame } from './portal-frame-survey.mjs';
const report = surveyPortalFrame(
  { owner: 'owner-a', world: 'world-a', origin: { x: 0, y: 64, z: 0 },
    axis: 'x', width: 2, height: 3 },
  { owner: 'owner-a', world: 'world-a', observedAt: 10000,
    blocks: [{ pos: { x: 0, y: 63, z: 0 }, name: 'minecraft:obsidian' }] },
  { owner: 'owner-a', world: 'world-a', now: 10000 },
);
```

Required invariant: the host supplies authoritative expected owner/world and a
current clock, plus a single current snapshot with the same identities. This
function checks equality, not authenticity or ownership. Do not pass remembered,
merged-across-time, model-invented or foreign cells as current observations.
Suggested mechanism: normalize a trusted host observation to this strict shape.
There is deliberately no canonical CLI/runner integration: current world identity
must be available authoritatively before a host opts in.

The candidate explicitly selects one vertical rectangle; `origin` is its bottom,
minimum-axis INTERIOR cell. `axis` is `x` or `z` (horizontal direction), `width`
is interior width 2..21, and `height` is interior height 3..21. The non-corner
perimeter has `2 * width + 2 * height` required cells. Four corners are surveyed
separately because vanilla does not require corner obsidian. No detection,
nearest-frame selection, ambiguous extent inference, arbitrary polygon or
horizontal/End portal support is provided.

Snapshot age is 0..5000 ms inclusive (future observations rejected). At most 4096
block observations are accepted. All positions, including derived corners, use
safe integers in the broad wire envelope x/z ±30,000,000, y -2048..2048. This
is not a world-height or dimension claim. Unsupported dimensions, extra shape
keys, unsafe coordinates, oversized snapshots, malformed materials, stale or
foreign context and conflicting duplicate observations throw `TypeError`.
Identical duplicates are accepted. Cells outside the candidate do not affect
its report, but are still validated and conflict-checked.

## Report semantics

- `frame` and optional `corners` each partition cells into `verifiedObsidian`,
  `missing` (positively observed vanilla air), `wrongMaterial` (`{pos,name}`),
  and `unknown` (absent or explicitly `name: null`). Only exact
  `minecraft:obsidian` is verified; crying obsidian is wrong material.
- `interior` partitions cells into positively observed vanilla `air`,
  `occupied` (`{pos,name}` for every known non-air material), and `unknown`.
  This is block occupancy only, not entity occupancy or collision clearance.
  Nether portal blocks, fire and fluids remain named occupancy, never an
  activation or traversability inference.
- `frameComplete` means only that every required NON-CORNER frame cell was
  observed as obsidian. An occupied/unknown interior or unknown/wrong corners
  do not change this narrowly named fact. It is NOT `canIgnite`, `active`,
  `safe`, permission, stock, repair authority or a reach/path/crossing verdict.
- Unknown is never air or missing material. Reports are deterministic, detached
  from input, owner/world/time-labelled advisory evidence, with no persistence.

## Verification level

Offline synthetic snapshot proof only; not live Paper, physical portal,
activation or live-model evidence. Run:

```sh
node --test skills/cogent/tests/portal-frame-survey.test.mjs
npm --prefix skills/cogent test
```

Tests cover both axes, minimum and maximum rectangles, optional corners,
missing/unknown/wrong material, interior occupancy, stale/future/foreign context,
bounds, conflicting observations and purity. Existing cogent CI globs include
this suite; no registry or CI policy change is required.
