# Colympics maze escape: offline trusted-observation grader

`scoreMaze(input)` and the stdin CLI in `maze-score.mjs` implement only the
bounded offline scoring slice of issue #130. The source brief is
`docs/ideas/colympics-and-village-challenges.md`: take relics from the maze and
escape to the lodestone while the clock runs. This does not port the event
executor, collector, snapshot/reset machinery, catalog or paired-start runner.
It does not make maze runnable, physical-qualified or part of the regression
score metrics. No models, network, credentials, actions or live world access.

Required invariant: fixture configuration and observations come from a trusted
collector, independently of helper/model text. The source string below is a
schema label, NOT authentication. This local authored-input seam is not a wire
schema or a shipped adapter producer. Caller admission must pin actor, world,
dimension, run and fixture to the actual capture; passing arbitrary JSON through
this CLI cannot authenticate those claims or qualify physical execution.

## Input v1

All fields shown below are required and extra fields are rejected. Positions are
exact integer block cells, not continuous entity coordinates: `position` is the
helper's feet cell. `exitBlock` is a same-observation read of the fixture exit
cell, not a model assertion or a prior cached block. Tick values are absolute
simulation ticks; the fixture window is inclusive of start and deadline.

```json
{
  "version": "colympics-maze/v1",
  "fixture": {
    "id": "maze-1", "actorId": "pip", "worldId": "maze-world",
    "dimension": "minecraft:overworld", "runId": "run-1",
    "startTick": 100, "deadlineTick": 200,
    "relics": [{"item": "minecraft:echo_shard", "count": 2}],
    "exit": {"x": -2, "y": 64, "z": 8}
  },
  "complete": false,
  "observations": [{
    "fixtureId": "maze-1", "actorId": "pip", "worldId": "maze-world",
    "dimension": "minecraft:overworld", "runId": "run-1", "tick": 150,
    "source": "trusted-world-observer/v1", "evidenceId": "read-150",
    "inventory": {"minecraft:echo_shard": 2},
    "position": {"x": -2, "y": 65, "z": 8},
    "exitBlock": {"x": -2, "y": 64, "z": 8, "block": "minecraft:lodestone"}
  }]
}
```

Inventory is a complete snapshot of this helper's held items; absent keys mean
zero, while `inventory: null` means unmeasured. `position` and `exitBlock` can
also be null (unmeasured). Counts match exact `minecraft:` IDs: no tags, names,
aliases, container contents, other actors' items or inferred prior pickups.
Fixture relics designate unique item IDs and minimum quantities; generic items
cannot establish unique NBT relic identity or prove where loot originated.
The caller must choose fixture-specific designated item types. No acquisition
or conservation claim is made by this possession grader.

## Verdict and coverage

- `pass`: at least one eligible observation within the inclusive fixture window
  contains ALL designated quantities, helper feet directly above the exact exit
  cell, and a same-observation lodestone read. The first witness supplies tick,
  elapsedTicks and evidenceId. Later removal cannot erase an observed escape.
- `failure`: no witness and trusted complete coverage. `complete: true` declares
  a lossless capture of relevant state changes throughout the fixture window,
  with observations at the start and at/after the deadline and all relevant
  channels measured. Sparse samples MUST use false. This is a collector
  precondition; the grader cannot detect omitted transitions or fabricated data.
- `unknown`: no witness and absent/incomplete/open coverage. Null channels are
  never silently treated as empty or as a failed attempt.

Never join a relic snapshot and an exit snapshot from different observations.
A late combined observation cannot pass. Every row is validated, even after a
positive witness; foreign actor/world/dimension/run/fixture, unsupported source,
duplicate evidence IDs, same/reversed ticks and malformed rows throw TypeError.
No sorting, coercion, inference from prose or filtering away foreign evidence.

Fixed work limits: 4,096 observations, 128 inventory IDs per observation,
32 distinct designated relics, quantities 0..2,304 (relic minima 1..2,304),
1..12,000 fixture ticks, observations from start through start+24,000,
128-character identity fields and integer coordinates within +/-30,000,000.
Only plain data records and dense data arrays are admitted by the JS API.
The CLI caps UTF-8 input at 1 MiB before parsing and emits a static diagnostic
without echoing malformed contents. The API bounds structure, not serialized
byte size; callers must enforce their own transport byte limits.

Suggested verification and invocation:

```
node --test evals/colympics/maze-score.test.mjs
node evals/colympics/maze-score.mjs < trusted-maze.json
```

The CLI writes one JSON verdict (always `proof: "offline"`); exit 0 is pass,
1 is failure/unknown, 2 is invalid input/arguments. No path arguments or live
mode. The test suite is included in `npm --prefix evals test` for CI.
