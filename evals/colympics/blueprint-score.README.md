# Exact-world Colympics blueprint score (offline only)

Run `node --test evals/colympics/blueprint-score.test.mjs`. Import
`scoreBlueprint` and `BLUEPRINT_VERSION` from `blueprint-score.mjs`.
This pure module has no renderer, executor, network, model, packet or catalog
integration. It does not make issue #130 or the parent idea complete, and is not
Paper, a runnable event, or physical execution proof.

## Original contract

Pinned source: [coworld-minecraft at 736906bc661d367a6406601f13cbae9d678f955e](https://github.com/softmax-universe/coworld-minecraft/tree/736906bc661d367a6406601f13cbae9d678f955e/server/plugins/colympics/src/main/java/com/softmax/colympics).
`Puzzle.java:40-56,174-222` defines BLUEPRINT: three columns at x=3..5,
z=1; floor index is `floor * 3 + xOffset`. Levels 1..3 have that many floors.
Level 2/3 omit index 1. The random plan must be supplied by the trusted fixture;
we cannot infer it from the submitted build. Color indices 0..3 mean red, blue,
lime, yellow wool, with only `min(4, level+1)` colors available. `Match.java:15,
74-75,123` pins Y=96, the 12000-tick limit, and the cleared arena. There is no
rotation or translation allowance. Unsupported orientation/layout/version is
reported as unsupported, not silently normalized.

This scores only exact final geometry, not roster color ownership, supply,
scaffolding, floor-order interaction, rewards or multiplayer event victory.
Those require original event execution evidence. A final scan cannot prove them.
The initial scan must match glass targets and the air gap. Wool, glass and air
have empty blockstates; any additional final blockstate is a mismatch.

Existing `evals/jobs/build-score.mjs` was inspected: it is a saved build-job
inventory/budget scorer limited to oak planks/stone and different coordinates.
It cannot validate Colympics evidence or blockstates. Rotation-invariant arena
and Harbor build-floor semantics are deliberately not reused.

## Input and trust boundary

Input is a plain data object `{version, fixture, observations}`. The tests'
`sample(level)` is a complete executable example. No fields are optional:

- fixture: `id`, `actorId`, `worldId`, `dimension`, `connectionId`, `runId`,
  `courseId`, `level`, `origin`, `region`, `orientation`, `startTick`,
  `deadlineTick`, `plan`.
- origin: `{x:3,y:96,z:1}`; region: `{width:3,height:level,depth:1}`;
  orientation: `original`. plan entries are `{index,color}`, one per non-gap
  target. A missing plan entry is unknown, never an inferred target.
- observations: initial then final, at most two. Each has `phase`, `fixtureId`,
  all six scope IDs from the fixture, `origin`, `region`, `tick`, `evidenceId`,
  `source`, `complete`, `cells`. Source must be `trusted-world-observer/v1`.
- cells: `{x,y,z,block,state}`, with namespaced material and string-valued
  blockstate properties. All region cells, including air, must be explicit.
  Initial tick must equal startTick, final must be later and within deadline.

Required invariant: the caller independently authenticates the fixture's plan,
actor/world/connection/run/course and atomic world snapshots before calling.
A source string or self-asserted `complete:true` is not authentication. Never
feed controller claims or merge partial reads into a trusted scan. No actor
causality or physical execution is inferred from these offline objects.

IDs are bounded to 128 characters; dimensions to 3 and volume to 9 before
allocation; evidence to two scans and each scan/plan to nine cells; time span
to 12000 ticks. Coordinates/ticks must be finite safe integers. Duplicate,
conflicting, out-of-region, foreign-scope, stale, out-of-order and malformed
evidence throws `TypeError`. Arrays must be dense data arrays, not getters or
extra properties. Missing scans/cells or `complete:false` yield unknown, never
air/success. A supplied invalid initial layout is unknown, not progress.

## Output

`status` is pass, failure, unknown or unsupported. Only pass sets `completed`.
A fully measured wrong final block/material/state or extra block in the gap is
failure; idle unchanged glass is failure. Counts are null for unknown and
unsupported. `targetCount`/correct counts include the explicit air gap.
Every result says `proof:'offline'`, `physicalExecution:'unverified'`.
No partial threshold, invented parity or missing-evidence success is used.
