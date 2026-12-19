# Offline cargo_hold crate-push grader

Pure function over a **host-trusted** initialized capture. It does not
authenticate producers, execute Paper, or claim runnable-event / #130
parity. Parent idea #130 stays open.

Pinned source: `coworld-minecraft@736906bc661d367a6406601f13cbae9d678f955e`
`Puzzle.java` open:95-108 and `use` CARGO_HOLD:342-394. Cargo is a BARREL
at puzzle `(3,0,1)` / world Y 96. Success is the crate on gold
`(4+level, 2)` before the move budget `9+level*2` expires. Invalid taps
are source no-ops.

`trusted` is supplied by the host, never copied from an agent:

- schema `cargo-capture/v1` and that source revision
- exact `sourceId` / `worldId` / `courseId` / `connectionId`
- level 1..3 and the full actor/connection roster
- `complete: true` plus final `lastSeq` / `lastAge`

Evidence is `{frames: [...]}` with at most 512 frames, at most 32 actors,
IDs of 1..128 safe ASCII characters, safe integer coordinates and age
0..11999. Each frame has `seq` (contiguous from zero), nondecreasing `age`
(level ticks; same-tick taps are allowed), all four identity IDs and `level`.
It has the full `players` list (`actorId`, `connectionId`, block `x`, `z`),
`crate: {x,y:96,z,material:'BARREL'}`, `moves`, `floor`, and `tap`.
`floor` contains exactly the special source blocks: gold at `(4+level,95,2)`,
emerald at `(1,95,0)` for levels 2/3 and blue ice at `(4,95,1)` for level 3.
Each block has `x,y,z,material`; duplicates/changed materials are rejected.
The initialized frame has age 0, crate `(3,96,1)`, full moves and `tap:null`.
Subsequent frames have `tap:null` for an idle observation or
`tap:{actorId,connectionId,x,y,z}` for one authoritative Puzzle.use call
(after the upstream interact guards). Tap Y is world-block Y, 96; X/Z are
source block coordinates. Player positions are sampled immediately before
the call, crate/moves immediately after it. No arbitrary freshness duration
is invented: the host's exact final sequence/age watermark establishes
freshness and completeness. All intervening taps must be included; an
agent-authored `complete` flag has no authority. A stable active roster is
supported; exits/banking, death, reconnection and level transitions are
unsupported (capture a new initialized level rather than guessing state).
The host must attest no other puzzle mutations/timeouts/gate transitions
occurred, and supply independent world observations, not derive the crate
from these replay rules.

The grader replays adjacency, floor
bounds `x=1..5+level`, `z=0..3`, heavy synchronized pushes (level ≥ 2,
non-solo, destination not the level-3 goal column, distinct actors, same
direction, age delta ≤ 20), the level-3 green-cell gate at `(1,0)` before
entering `x=4+level`, and ice at `(4,1)` which slides one extra in-bounds
step. Goal is checked before budget loss, matching source.

Missing, incomplete, stale, foreign, duplicate, nonfinite, conflicting or
out-of-order data is `unknown` / `unsupported` / `invalid`. A crate already
on gold without those taps is not a solve. Receipts, player reports and
inventories are ignored.

```js
import { gradeCargo } from './cargo-score.mjs';
gradeCargo(evidence, trusted);
```

Verify: `node --test evals/colympics/cargo-score.test.mjs`
