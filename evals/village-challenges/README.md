# Offline village construction tally

`tallyConstruction(expected, observed)` in `tally.mjs` compares trusted numeric
cell snapshots. It does not read a world, invoke an agent, interpret completion
prose, authenticate a snapshot producer, or qualify Paper/native behavior. Trust
and faithful extraction of observed cells are caller preconditions. The
`trusted-snapshot` label alone does not establish trust.

Both inputs use this versioned shape:

```json
{
  "schemaVersion": 1,
  "kind": "trusted-snapshot",
  "worldId": "fixture-world",
  "worldSnapshotSha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "plot": { "id": "house", "origin": [10, 64, 20], "dimensions": [2, 1, 1] },
  "cells": [{ "x": 10, "y": 64, "z": 20, "material": "minecraft:stone" }]
}
```

The hash pins the common starting world (not the changed final-world hash).
World ID, starting snapshot hash, plot ID, origin and dimensions must match.
Cells use absolute world coordinates in the half-open region
`origin <= cell < origin + dimensions`. Each dimension is a positive safe
integer, and volume is at most 4,096 cells. Origins/endpoints must be safe
integers. Duplicate cells, out-of-region cells, malformed material IDs and
oversized cell arrays are rejected on both inputs.

Expected cells are sparse: omission means `minecraft:air`. Observed omission or
an explicit `material: null` means unknown, never air. Explicit expected null is
invalid. Only exact `minecraft:air` is treated as empty; other names, including
cave/void air, are compared literally. Material IDs must be namespaced, and no
aliases or block-state equivalence are inferred.

Output includes detached plot pins, an offline evidence label and disjoint
cell counts summing to the plot volume:

- `exact`: matching non-air material.
- `matchingAir`: explicitly observed air where air is expected.
- `missing`: explicitly observed air where a non-air block is expected.
- `wrong`: a different non-air material at an expected non-air cell.
- `extras`: non-air at an expected-air cell.
- `unknown`: absent/null observation anywhere in the region.

Sorted per-material rows count expected/observed non-air blocks, exact matches,
and target-side missing/wrong/unknown cells. Extras belong to their observed
material; a wrong replacement contributes to the expected material's `wrong`
and the found material's `observed`, not to `extras`. This reports numeric
construction evidence, not a completion/pass verdict or agent credit.

Run offline tests (also included in `npm --prefix evals test` and repopt CI):

```sh
node --test evals/test/village-challenges-tally.test.mjs
```

This module is separate from Colympics event definitions, paired runners and
live capture/reset mechanisms. No event, timed run, RCON or Paper proof is claimed.
