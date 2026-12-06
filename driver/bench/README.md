# Saved pathfinding reference worlds (T-PATH-reference)

These ten small, saved voxel worlds are reference fixtures, not a Java pathfinder,
host server code, or a production deliverable. JSON is the portable world format: no opaque
region files, world seed, external schematic plugin, network service or model is
needed to regenerate a route. `worlds/*.json` is the complete bounded block volume;
`references/*.json` contains actual mineflayer-pathfinder search results, not authored
routes. The real Paper check imports those same saved fills.

## Reproduce and compare

From the repository root (Node 22+):

    npm --prefix driver ci --no-audit --no-fund
    node driver/bench/paths.mjs --check
    node --test driver/test/path-reference.test.mjs
    node driver/bench/paths.mjs --compare flat driver/bench/references/flat.json

`--check` regenerates all ten paths, compares every byte, and independently replays
every edge/cost. It does not rewrite files. A changed fixture, engine, path, cost,
edit flag or extra/missing reference fails. Deliberate updates use `--write`, followed
by review of both the saved world and reference diffs; never regenerate to hide a
regression. Unit tests are included by `npm --prefix driver test`.

Any implementation can export a candidate as:

    {"world":"flat","start":[-4,78,0],"path":[{"x":-3,"y":78,"z":0}, ...]}

The start is separate; the path excludes it and must end at the exact goal. Use
integer foot-cell coordinates. The comparator validates each transition with the
same pinned Mineflayer `Movements.getNeighbors` graph, including finite volume,
claim, edit permission and remaining scaffolding; it independently calculates cost
and prints `candidateCost`, `referenceCost` and `costRatio`. Illegal jumps, forbidden
claim detours, wrong starts and unfinished paths exit nonzero. Submitted cost/edit
fields are ignored, never trusted to lower the score. Coordinates that correspond
to multiple edges are scored with the cheapest legal edge in this graph. This is
a common player-sized graph comparison, not proof of physical execution, a golem
optimum, or support for another implementation's extra movement primitives.

## World format and cost policy

Each JSON file specifies `format: 1`, a unique ID, inclusive integer `bounds`, start
and goal triples, `policy` (`dig`, finite cobblestone scaffolding count), ordered
`fills` and golem acceptance metadata. A fill is `{from:[x,y,z],to:[X,Y,Z],block:...}`;
last fill wins. Unfilled in-bounds cells are air; outside is solid bedrock. Blocks
use Minecraft names and optional explicit properties, with unspecified properties
set to the 1.21.8 default state, exactly like the Paper importer. Claim bounds, when
present, forbid steps and edits outside them. No partner claim policy is invented.

The reference uses mineflayer-pathfinder 2.4.5 (MIT), minecraft-data 3.119.0 (MIT),
prismarine-block 1.23.0 (MIT) and vec3 0.1.10 (BSD), pinned in the driver lockfile.
`reference.mjs` supplies an offline block/inventory adapter to the actual plugin's
`getPathFromTo`, not a replacement search. It disables path post-processing,
parkour, sprinting, 1x1 towers, entity detection and automatic door interaction;
`digCost=placeCost=liquidCost=1`. Other graph rules are the pinned upstream defaults.
No tools/effects are supplied (bare hand); dig costs include upstream dig-time
weights. Search radius is 64, both compute deadlines 10 seconds; non-success is a
failure, never a partial reference. Time/node counts are deliberately excluded
from saved results because they are machine-dependent. Coordinates, edits and
accumulated edge weights are retained with engine/data versions and the SHA-256
of the parsed saved world. Costs are abstract pathfinder weights, not milliseconds,
helper-hour dollars, or Minecraft ticks. All references are successful, but are not
claimed to be mathematical shortest-path proofs.

| Saved world | Reference feature | Golem expectation |
| --- | --- | --- |
| flat | eight unobstructed steps | reaches |
| stairs | two full-block, wide, two-cell-deep treads | reaches |
| pit | three-deep pit with a saved wide escape ramp | reaches |
| water | contained shallow pool with a dry detour | reaches |
| lava-edge | contained lava beside, not across, the lane | reaches |
| door | saved open paired oak doors in a wide passage | reaches |
| ladder | four-block climb to the top of a solid tower | miss: no ladder/climb primitive |
| wall | bounded dirt wall; player reference must dig | miss: goto never excavates implicitly |
| bridge-gap | trench requiring a support placement, parkour off | reaches after three explicit protected placements |
| claim-edge | goal at x=7 on the real 16x16 owner claim's east edge | reaches; foreign dig refused |

The cases expose their scope: water/lava are avoidance/edge cases, doors are already
open, pit has a saved ramp, and the wall/ladder remain real misses. They do not claim
a general swimming, door-opening or autonomous excavation implementation. The
bridge's player reference places one support; the 1.4-wide golem needs three. Its
`golem.prelude` lists those ordinary `mc.place` calls explicitly. The script takes
the saved eight-block stock from a temporary fixture barrel, removes the barrel
before routing, then places three cobblestone blocks via the normal protected API.
It does not let an operator fill the gap or teleport to the goal.

## Actual golem / three-view check

Use only your own disposable reference Paper, with isolated state/ports as needed:

    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon test jar)
    demo/server.sh up
    eval "$(demo/server.sh env)"
    CRAFTMAX_PATH_DISPOSABLE=yes CRAFTMAX_PATH_REPORT="$PWD/path-worlds.json" node --test driver/bench/golem.test.mjs
    demo/server.sh down

This destructively resets only the disposable test plot, imports all saved fills,
seals the volume with bedrock, spawns the landed #37 golem, teleports it only to the
saved start, executes any declared required-act prelude, then sends one `mc.goto`
with radius 1 and a 12-second deadline. It checks the validated wire result,
independent RCON position and the owner's actual entity packets. All ten run;
the summary requires at least eight actual arrivals and records each miss rather
than counting an expected timeout as an arrival. Node tests for the two declared
misses pass only when they really time out. JSON retains every result, start-world
hash, prelude receipts, final server/owner positions, reached count and misses.
The claim-edge check also refuses an ordinary foreign dig without changing its
block. Evidence is in `docs/evidence/path-reference-worlds/`.

CI regenerates references in driver unit tests. Real golem execution runs once in
the main/scheduled `build`/`ws` shard, with its JSON uploaded as
`path-reference-worlds`; it is deliberately absent from fast PR Paper smoke.
No Java dependencies, wire names, adapter behavior, models or partner docs change.
