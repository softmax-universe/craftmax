# Offline micro fixtures

Run on Node 22+ (no packages, Paper, sockets, or model needed):

    node --require ./minds/test-support/no-network.cjs evals/micro/run.mjs
    node --test evals/test/micro.test.mjs

The existing `npm --prefix evals test` glob includes the micro tests; its test-file
concurrency is capped at two to avoid CPU-heavy replay/world tests starving
short deadline and socket tests on high-core shared hosts. The fast
regression collector also executes the six invariants and their negative controls
under its no-network preload. No workflow or `paper-smoke` command changes.
The <5 s budget applies to this micro pack (including cold process startup), not
the repository's much larger existing evals unit suite.

## Required invariant

Each version-1 JSON file declares initial state and exactly one named snapshot
invariant (`invariant.expected`). Run the correct policy and a named broken policy
from the same frozen scene. The correct observation must match; the broken one
must differ. A crashed or nondeterministic negative control is a harness failure,
not a killed mutant. Loading rejects missing/replaced pack members, filename/ID
mismatches, unknown versions, scene types, fields, and negative policies.

## Suggested mechanism

`run.mjs` validates/loads sorted JSON and grades independent observations produced
by `scenarios.mjs`; it never passes expected values to a scenario. An optional
`implementation` parameter on `runFixture` admits another synchronous, pure
`(scene, broken) => observation` implementation, using the same oracle. No fixture
contains executable code, shell commands, dynamic imports or endpoint settings.
Chest `fill` is a compact layout macro: fill all 27/54 slots, then override the
explicit indexed `items`. Positions are integer cells; inventory entries are
item/count stacks. Loops have explicit small budgets.

| Fixture | Executed seam | Broken policy |
| --- | --- | --- |
| `smelt_existing_fuel` | Reference furnace ticks with coal already in the fuel slot | Ignore active burn time after the first tick consumes the slot |
| `smelt_wood_fuel` | Same reference ticks with one carried oak plank | Demand another fuel item while the plank is burning |
| `timber_partial_room` | Real pure storage `route`, reference dig/pickup/store batch | Require room for the entire tree |
| `capacity_fallback` | Real `minds/core/storage-accounting.js` `route` | Consider only the full first chest |
| `mine_checkpoint` | Real public pure `step` / discovery reducer, JSON checkpoint, fresh-session Stop and walked return | Take an adjacent but never-walked home shortcut |
| `build_adjacent_tree` | Conservative reference connected-log classification beside planks | Treat every connected log as harvestable timber |

## Evidence boundary

These are offline regression fixtures, not physical Minecraft proof. Furnace and
tree/forestry policies are deliberately test-only reference models, not new
production skills or claims that the native smelt adapter supports wood/existing
fuel (it currently admits only carried coal and an empty owned furnace).
Furnace reference time is compressed by 100: cook=2 units, coal=16, oak plank=3;
no wall-clock sleep or full furnace simulation is involved. Timber executes one
bounded batch, not a full forestry job. `mine_checkpoint` exercises discovery's
resource-search return graph, not quarry execution or durable SIGKILL recovery.
The real reducer rejects the negative shortcut's traversal witness.

Physical execution is not implemented by this runner. Existing saved Paper jobs
and story/soak shards remain the physical acceptance layer; do not promote these
snapshots into Paper scorecard metrics.

To extend the pack, add a JSON scene, a bounded scenario if necessary, and a
specific executable negative policy. Update the pinned membership list and tests
in the same change; do not weaken an expected snapshot merely to admit drift.
