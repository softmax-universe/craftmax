# Bounded craft-chain reference planner

`plan.js` exports the pure, deterministic `planCraftChain` function. It recursively
reserves plain materials, chest withdrawals, workstation access, recipe outputs
and fuel. It does not perform I/O, execute tasks, modify inputs, add wire APIs or
claim native/client support. Plans are proposals against one trusted snapshot,
not successful crafting receipts or authority to access the world.

```js
import { planCraftChain } from './plan.js';

const goal = { item: 'iron_pickaxe', count: 1 };
const plan = planCraftChain({
  goal,
  inventory: [
    { slot: 0, item: 'oak_log', count: 1 },
    { slot: 1, item: 'raw_iron', count: 3 },
  ],
  chests: [{
    id: 'supplies', authorized: true, inClaim: true,
    stacks: [{ slot: 2, item: 'coal', count: 1 }],
  }],
  workstations: [
    { id: 'table', type: 'crafting_table', authorized: true, inClaim: true },
    { id: 'forge', type: 'furnace', authorized: true, inClaim: true },
  ],
});
// plan.status === 'ready'; plan.goal === goal; plan.blocker === null
```

## Input contract

Supply ordinary JSON-shaped data from a trusted host (no accessors, proxies,
custom prototypes or model-supplied authorization). `inventory`, `chests` and
`workstations` default to empty arrays. Omit `recipes` to use the catalog below;
an explicit array **replaces** it, including `[]` to disable recipes.

- `goal`: exactly `{item, count}`. Count means the desired total plain quantity,
  including preexisting inventory or authorized chest stock, not an additional
  quantity beyond existing stock. The exact original goal object is returned on
  success or failure; intermediate shortages never replace it.
- Item identifiers: lowercase bare names or `minecraft:` names, matching
  `^(?:minecraft:)?[a-z][a-z0-9_]*$`, at most 128 characters. Identifiers are
  preserved literally; `stick` and `minecraft:stick` are **different**. The default
  catalog uses bare names. Convert names consistently at the trusted observation
  boundary, never silently inside the planner.
- `inventory`: array of observed stacks. Plain stacks have **exactly**
  `{slot, item, count}`. Slots are unique within each inventory/container and are
  integers from 0 through 1,000,000. Counts are positive integers.
- `chests`: array of `{id, authorized, inClaim, stacks}`. Only entries whose
  `authorized === true && inClaim === true` contribute stock. Missing, false or
  non-boolean permission values deny access. Chest IDs are unique nonempty strings
  of at most 128 characters. `stacks` follows the inventory schema.
- `workstations`: array of `{id, type, authorized, inClaim}`, with unique IDs and
  type `crafting_table`, `furnace` or `stonecutter`. Both permission fields must be exactly true
  to use a station. First eligible station in input order wins. Stations are
  existing observed blocks, not carried items; the planner does not build/place
  them or infer authority from their presence.

### Protected-stack rule

Any stack field beyond `slot`, `item`, `count` makes the **entire stack unusable**.
This includes names, enchantments, components, NBT, damage, unknown future fields,
and even empty metadata, `null` or a `protected: false` flag. There is no generic
metadata-stripping or `plain: true` override. Protected stacks are never pooled
with plain stacks of the same type. Known plain stacks remain usable even when
protected stacks of that type exist. Inputs are left unchanged.

The host must retain metadata when projecting observed stacks. Dropping metadata
before calling this function would defeat this boundary. Malformed base stack
fields (item/count/slot), duplicate slots and sparse arrays block the entire plan,
even in inaccessible chests; unknown stack metadata instead protects that stack.
Other schema objects reject unknown fields.

## Trusted custom recipes

One recipe per exact output item; duplicate outputs or IDs are rejected rather
than selecting an ambiguous alternative. All recipes, including unused entries,
are validated before planning:

```js
const recipes = [{
  id: 'make_handle',
  kind: 'craft',                 // craft | smelt
  output: { item: 'handle', count: 2 },
  ingredients: [{ item: 'oak_planks', count: 3 }], // per batch, nonempty
  workstation: null,             // craft: null | crafting_table
}];
```

`stonecut` requires `workstation: 'stonecutter'`, plain ingredients, and no fuel.
It uses the same batch rounding, reservation, authorization and source accounting
as crafting. It is a proposal, not a newly advertised wire action. The AIDE
[`mc_recipe` sensor](../../connector/README.md#offline-recipe-graph-and-material-plans)
selects a versioned vanilla DAG before invoking this one-recipe-per-output planner.

`smelt` requires `workstation: 'furnace'` and
`fuel: {item: 'coal', count: 1, batches: 8}`. Fuel needed for a single smelting
step is `ceil(step.batches / fuel.batches) * fuel.count`. Craft recipes must not
contain `fuel`. Recipe counts are positive integers; ingredients may repeat and
are reserved separately, never deduplicated for free. Output and ingredient
objects accept only `item` and `count`. Recipe objects accept only the shown
fields (plus `fuel` for smelting).

Recipes are trusted stoichiometry, not discovered facts: no tag alternatives,
random outputs, remainders, NBT transformations, catalysts, time simulation,
existing furnace burn state or cross-step leftover fuel credit. Custom inputs and
fuel can themselves be recursively crafted. No alternate-recipe search or global
minimum-cost optimization is attempted. Each smelt step conservatively budgets
fresh fuel; this may overprovision fuel across separate smelt steps.

### Default bounded vanilla subset

| Output per batch | Ingredients per batch | Station | Fuel |
| --- | --- | --- | --- |
| 4 oak_planks | 1 oak_log | none (2×2 craft) | none |
| 4 stick | 2 oak_planks | none (2×2 craft) | none |
| 1 wooden_pickaxe | 3 oak_planks + 2 stick | crafting_table | none |
| 1 iron_ingot | 1 raw_iron | furnace | 1 coal per up to 8 batches |
| 1 iron_pickaxe | 3 iron_ingot + 2 stick | crafting_table | none |

The default catalog explicitly contains both bare and `minecraft:`-qualified
recipes; these remain distinct identifiers and are never normalized or mixed.
See [furnace batch hosting](furnace.README.md) for the durable smelt controller.

Coal is the only default fuel. Unknown base materials such as logs, raw iron and
coal yield concrete shortages; the planner does not mine, discover or substitute
other materials. The catalog describes this narrow vanilla subset, not every
Minecraft recipe or every usable vanilla fuel.

## Result and scheduling

Always returns `{goal, status, steps, blocker}` for schema-valid call envelopes.

- `status: 'ready'`: `blocker: null`, dependency-ordered `steps`. Already-held
  plain goal stock needs no steps. Readiness is not physical completion.
- `status: 'blocked'`: `steps: []`, structured `blocker`. No partial executable
  prefix is exposed when any prerequisite fails.

Step schema (all counts are positive integers):

- Take: `{kind:'take', chest, slot, item, count}`. This withdraws from that exact
  observed plain chest slot, not any stack of that type.
- Transform: `{kind:'craft'|'smelt', recipe, item, count, batches, workstation,
  inputs, fuel}`. `count` is total produced, including surplus; `workstation` is
  the selected station ID or `null`. Each `inputs`/`fuel` entry is
  `{item, count, source}`. Sources are `{kind:'inventory', slot}` or
  `{kind:'step', step}` (zero-based index of an earlier take/transform output).
  A transform's fuel array is empty for crafting.

The solver reserves existing inventory first, then eligible chest lots in input
order, then previously produced surplus in creation order. It recursively plans
only the deficit and rounds to whole recipe batches. Parent ingredients are
reserved before resolving siblings, so shared dependencies and fuel cannot spend
the same units twice. Surplus remains available to later siblings. This lazy
traversal can emit separate transformations for the same item rather than merging
all demand into a single step. Recipe ingredient order determines traversal and
the first reported blocker. Workstations are checked before recipe ingredients;
existing goal stock does not require an otherwise unnecessary workstation.

An executing host must resolve source references to exact observed plain slots,
reserve exclusive custody, check capacity/reach/current claim and capabilities,
re-read metadata before mutation, and reconcile actual receipts and fresh output
slots. Never lower this plan into item-type-only consumption that might select a
protected stack. Revocation, interference, stale observations or uncertain results
require stopping/reconciliation and a fresh plan, not replaying this snapshot.

### Blockers and hard bounds

- `missing_material`: `{item, missing, required, protected, path}`. `missing` is
  the remaining deficit for this recursive request, `required` its original local
  demand, `protected` the observed unusable quantity in otherwise eligible sources.
  `path` lists requested outputs through the missing leaf. This is the first
  concrete shortage, not an aggregate bill of materials.
- `missing_fuel`: same fields, for a missing direct fuel dependency.
- `missing_workstation`: `{type, recipe, item,
  requires:{authorized:true,inClaim:true}}`. A missing, unauthorized or out-of-claim
  station cannot satisfy this prerequisite.
- `recipe_cycle`: `{item, path}` with the repeated output at both ends of the
  cycle segment. Existing stock is considered first and can break a cycle.
- `invalid_input`: `{field}` for malformed/ambiguous schema data.
- `bound_exceeded`: `{bound, limit}` plus `item` or `field` where relevant.

Every blocker also has its `code` field. Maximum recursion depth is 64 active
outputs, steps 256, and total observed stacks 1,024. Each supplied array is at most
1,024 entries. All supplied counts, slot indices and multiplied production/input/
fuel quantities are bounded by 1,000,000; counts must be positive. Oversized input
arrays/counts are schema errors, while exceeded planning/total-stack bounds are
`bound_exceeded`. These bounds are fixed, not caller-controlled escape hatches.

## Verification

```sh
node --test minds/test/craft-chain.test.js
NODE_OPTIONS="--require=$PWD/minds/test-support/no-network.cjs" node --test minds/test/craft-chain.test.js
```

Tests include source-level stock conservation, recursive wooden/iron tools,
quantity rounding, shared dependencies/surplus, shortages, chest/station authority,
protected same-type stacks, custom recipes, cycles, bounds and deterministic
frozen-input behavior. These are offline planner tests, not physical Paper proof.
