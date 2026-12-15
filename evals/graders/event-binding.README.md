# Offline event-bound stone trial helpers (#142)

Run `node --test evals/graders/event-binding.test.mjs`. These helpers consume
trusted, authored records supplied by an offline caller. They do not authenticate
input, read a wire log, infer events from inventory/world state, or produce native
audit evidence. Do not feed model-authored claims or arbitrary client events.
The native producer and owned Paper stone trial remain unimplemented.

## Input and evidence boundary

Inspected canonical sources: `adapter/.../core/ActionLog.java` emits
`{at, session, id, helper, owner, op, args, result}`; `connector/wire-log.mjs`
`compareActions` joins audit `id`/`result` with actual wire receipts. This helper
reuses `at`, `session`, `id`, `op`, `args`, `result.status` and `result.evidence`.
It never equates action receipts with pickup/craft/place events, or maps `owner`
(or `helper`) to the actor. `actor`, `connection`, `policyRevision`, the three
local event operations and provenance below are an explicit authored-input seam,
NOT shipped ActionLog fields, JSON-RPC operations or a new wire schema.

Each row requires nonempty string `session`, `actor`, `connection`,
`policyRevision` and `id`; nonnegative safe integer `at`; `op` equal to `pickup`,
`place` or `craft`; object `args`; and object `result` with string `status`.
IDs must be globally unique in the supplied isolated window (including foreign
bindings). Bindings and envelope failures throw; absent/invalid event-specific
provenance never contributes credit. `at` must be trusted occurrence ordering,
not connector observation time. Equal-time placement/craft ordering is ambiguous
and fails. Complete placement history in the window is the caller's precondition;
these helpers cannot detect omitted events, destroyed tables or fabricated claims.

Only `result.status === 'done'` counts:

- Pickup: `result.evidence = {item:'minecraft:cobblestone', count:11,
  source:{kind:'natural', block:'minecraft:stone'}}`. Count is a positive safe
  integer; `/give`, player drops, placed stone, unknown provenance and other
  blocks/items are excluded. Overflow throws.
- Placement: `args = {world:'overworld', pos:{x:1,y:70,z:2},
  block:'minecraft:crafting_table'}` and `result.evidence.source = 'actor'`.
- Craft: `args = {world:'overworld', pos:{x:1,y:70,z:2}}` and
  `result.evidence = {item:'minecraft:stone_pickaxe', count:1,
  table:{placementId:'table-event-id'}}`. Coordinates identify the table, not
  the player's feet. The referenced earlier successful placement must match all
  four binding fields and exact world/block coordinates. A newer/equal-time
  successful placement at that cell invalidates stale table provenance, even if
  foreign or generated. No coordinate rounding, missing-axis equality or coercion.

## API

`countPickups(rows, binding)` returns the natural-stone cobblestone count.
`requireCraft(rows, binding, item)` returns a boolean.
`samePosition(a,b)` compares complete safe-integer `{x,y,z}` block positions;
world equality is additionally required for craft joins.

`gradeRevisions(rows, {session, actor, connection})` returns a sorted array, one
entry per observed policy revision of that scope, with the full binding,
`cobblestone`, `stonePickaxe`, `furnace`, and `passed`. Passing requires >=11
cobblestone plus both crafts at qualifying tables. Revisions never share pickup
counts, placement credit or crafts. Empty selected scope returns `[]`, not a pass.

This is an additive offline check, not a replacement for world-state acceptance.
No exporter, replay/action-audit, BQ4 nightly, adapter, wire or live inference
integration is included.
