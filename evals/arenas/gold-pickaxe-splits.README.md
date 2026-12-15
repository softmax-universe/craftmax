# Gold-pickaxe splits v1 (offline proof)

`gold-pickaxe-splits.mjs` exports `scoreGoldPickaxeSplits(input)`, the frozen
`GOLD_PICKAXE_MILESTONES` vocabulary and fixed work limits. It does no I/O,
starts no runner, calls no model and changes no shared arena grader.

```js
import { scoreGoldPickaxeSplits } from './gold-pickaxe-splits.mjs';
const result = scoreGoldPickaxeSplits({
  version: 'gold-pickaxe-splits/v1',
  actorId: 'pip', worldId: 'quarry', runId: 'episode-1',
  startTick: 0, endTick: 200,
  observations: [{
    tick: 20, actorId: 'pip', worldId: 'quarry', runId: 'episode-1',
    source: 'trusted-world-observer/v1', evidenceId: 'read-1',
    inventory: { 'minecraft:oak_log': 1 }, world: {},
  }],
});
```

Required invariant: the caller admits only trusted observer snapshots, independently
of helper text. The source label is an input contract, not authentication or proof
that a Minecraft server ran. `world` is actor-attributed placed-station counts
(crafting table/furnace), never ambient quarry resources or another actor's work.
Both channels are complete snapshots at that tick: absent keys mean zero; null
means unmeasured. Counts are nonnegative bounded integers, names are exact
`minecraft:` identifiers. Unknown well-formed items are ignored, not aliases.
The exported vocabulary explicitly includes raw iron/gold, deepslate ores,
wood variants and stripped logs; nether gold ore and nuggets are not gold ore.
Changing this vocabulary requires a new version.

The fourteen ordered output IDs are the eleven ObtainDiamond rungs followed by
`gold_ore`, `gold_ingot`, `golden_pickaxe`. Each unlocks independently on its first
positive observation; prerequisites are never inferred, and removal does not
revoke an unlock. Same-tick witnesses are permitted. Duplicate evidence IDs,
disagreeing same-tick channel snapshots, foreign actor/world/run, unsorted ticks,
out-of-window ticks, unsupported source/version, extra fields, malformed data and
unsafe numbers throw TypeError. Observations cap at 10,000; each channel caps at
256 item entries. No sorting or coercion repairs invalid input.

Every milestone has status, absolute `tick`, relative `elapsedTicks`, and
`evidenceId` (null when no witness). Status semantics:

- achieved: a positive trusted witness exists;
- unmeasured: no relevant channel was read;
- unknown: a relevant channel was missing in any sample, or endTick is null
  (capture still open), and no positive witness exists;
- failure: closed capture, all relevant channels measured in all samples, no witness.

Failure means not observed in this sampled capture, not proof of continuous absence.
Inventory measures every rung; world additionally measures the two placed stations.
The overall status is pass for all fourteen, otherwise failure if any milestone
failed, unmeasured if all were unmeasured, unknown otherwise. There is no inferred
chain score or live/Paper acceptance claim.

Suggested verification: `node --test evals/test/gold-pickaxe-splits.test.mjs`.
The existing evals npm test glob runs this suite in CI.
