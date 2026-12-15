# Tutorial task grading (idea #129, bounded leaf)

This is an offline, pure grading contract, not an invite runner or a generic
agent engine. It performs no network, RCON, uploads, file access or inference.
The fixtures prove contract behavior only: they do not establish Paper world
execution, an owner invite, live-model success or completion of idea #129.
The full invite runner, recording and secret-filtered uploads remain deferred.

## Required invariant: trust belongs to the observation producer

Import `gradeTutorial(config, observationJson)` from `./grade.mjs`.
`config` must come from the trusted evaluator, not chat, model output or the
observation itself. It pins `actorId` (the invited body, not its owner), `worldId`
(unique world instance), fresh `runId`, `observerId` (the owned RCON collector),
`gold` (integer XYZ marker cell), `requiredLogs` (positive N, at most 2304),
`startedAtMs`, and `nowMs` (trusted evaluator clock). Times are nonnegative safe
integer milliseconds; there is no wall-clock lookup or default configuration.

Suggested mechanism for a future runner: authenticate an owned RCON connection,
resolve the pinned actor in the pinned world, collect its presence, position,
main inventory and relevant world blocks, then stamp one coherent snapshot with
these pins. Do not combine snapshots across actor/world/run or reuse stale
subqueries. The snapshot timestamp must describe the oldest constituent read.
World blocks must be from the trusted run's fixture area, not arbitrary distant
world scans. Never let the cogent choose the observer, run, marker or threshold.

The source/observer strings are provenance checks, NOT authentication or proof
that a read occurred. The caller must exclusively admit snapshots from its
trusted collector; anyone able to supply an arbitrary JSON string and matching
pins can fabricate a passing fixture. This module makes no cryptographic or
hostile-process isolation claim. No producer is implemented in this leaf.

## Input and results

`observationJson` is a JSON string, at most 65,536 UTF-8 bytes:

```json
{
  "version": 1,
  "source": "rcon",
  "actorId": "helper-1",
  "worldId": "world-1",
  "runId": "run-1",
  "observerId": "owned-rcon-1",
  "observedAtMs": 19000,
  "body": { "present": true, "position": { "x": 2, "y": 64, "z": 0 } },
  "inventory": [{ "slot": 0, "id": "minecraft:oak_log", "count": 4 }],
  "blocks": [
    { "position": { "x": 0, "y": 64, "z": 0 }, "id": "minecraft:gold_block" },
    { "position": { "x": 4, "y": 64, "z": 0 }, "id": "minecraft:crafting_table" }
  ]
}
```

Every snapshot must match all four identity pins and `source: rcon`, be from
this run, not be in the future, and be at most 5000ms old (inclusive). Missing,
malformed, stale, oversized or wrong-provenance data fails all tasks closed.
Arrays are capped at 36 main-inventory slots and 512 unique world cells.
Counts are integers 1..64; slots are unique integers 0..35; coordinates must be
finite numbers (world cells integral), within ±30,000,000 X/Z and ±2048 Y.
Duplicate cells/slots invalidate the snapshot rather than double-counting.
Identifiers are 1..128 ASCII letters/digits/underscore/dot/colon/hyphen.
Extra JSON fields are ignored (within the byte cap); chat and model claims have
no grading meaning. Non-JSON JavaScript objects are not accepted as observations.

The result is `{ proof: 'contract-only', passed, reason, tasks }`, with four
boolean tasks:

- `joined`: the pinned body's explicit `present` fact is true.
- `nearGold`: joined, the pinned gold cell is observed as `minecraft:gold_block`,
  and the body's Euclidean XYZ distance to that cell is <=2 (not horizontal-only).
- `logs`: joined and the sum of recognized `minecraft:*_log` stacks is >=N.
  Exact overworld wood species including pale oak and their stripped logs count;
  planks, wood blocks, stems and unknown IDs do not.
- `craftingTable`: joined and an actual observed world cell is exactly
  `minecraft:crafting_table`. Inventory items and "I crafted a table" never count.

A table's presence does not establish who placed it or a crafting recipe event;
the future runner owns a clean fixture baseline. Tasks are state predicates, not
historical achievements; a later snapshot can fail a previously passed task.
`passed` requires all four. `reason: graded` can include failed task predicates;
other reasons indicate invalid input with all task booleans false.

## Verification

```sh
node --test evals/cogent-tutorial/grade.test.mjs
repopt doctor . --run-probes --quiz
```

The dependency-free Node tests cover success, say-only negatives, actor/world/
run/observer mismatch, missing observations, stale/future timestamps, Euclidean
boundaries, exact log/table types, numeric rejection, duplicates and size caps.
Run the explicit test command: existing eval test globs do not discover this
new directory automatically. This leaf does not change shared CI or census
registries; repository-wide guards may require separate scope reconciliation.
