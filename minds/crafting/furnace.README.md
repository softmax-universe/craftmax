# Furnace batch host contract

`initialFurnaceBatch` and `furnaceBatchStep` in `furnace.js` are synchronous,
JSON-checkpointable reference components. `runSmeltBatch`, exported from
`client-adapter/survival-smelt.mjs`, drives exactly the same reducer with durable
host callbacks. These are not new wire operations or an automatic retry of the
pinned upstream `smeltItem` task.

Required invariant: one batch exclusively owns its furnace and relevant inventory
from the initial empty read until completion. Before recovery, prove the prior
writer quiescent. Reconnecting a socket alone does not establish this. Existing
claim, reach, metadata, capacity, cursor, deadline and native executor fencing
remain mandatory. The legacy native `runNativeSmelt` interruption fence is not
removed or bypassed by this API.

Suggested mechanism: keep the JSON batch in the host's fsynced job checkpoint and
serialize each call under the host's existing exclusive job/actor lease. Provide:

  runSmeltBatch({memory, save, view, transfer, quiesce, maxSteps:12})

- `save(memory)` durably commits before resolving, including pending intents.
- `quiesce(memory)` returns exactly true only after any old executor/transport has
  stopped writing. Hold exclusive custody for the entire invocation, including
  awaits; reject a second concurrent pump rather than sharing a journal.
- `view(action)` executes the requested fresh `mc.view_container` and fresh
  inventory read under that same custody. Return `{status:'done',
  code:'container_viewed', evidence:{furnacePos,authorized:true,exclusive:true,
  items,inventory}}`. The extra fields are host-normalized context, not additional
  fields to send through the strict wire schema. Furnace `items` use slots 0
  (input), 1 (coal), 2 (output). Inventory rows use unique native slot identities.
  All rows are `{slot,item,count}`; metadata-bearing rows fail closed. The host
  must inspect native metadata before producing plain rows, never strip it.
- `transfer(action)` performs a bounded slot-specific `furnace.input`,
  `furnace.fuel` or `furnace.collect` intent using the action's coordinate, item
  and count, under current native safety checks. These are host intents, not
  `mc.store`/`mc.take` calls: the public wire has no slot-selection guarantee.
  Resolve only after that writer has unwound. Throwing retains the pre-effect
  intent for fresh reconciliation; it must not leave a background writer alive.

Initialize with `{furnacePos,inputItem,outputItem,count}` using namespaced item
IDs, count 1..64 and a reviewed one-input/one-output furnace recipe. Coal is the
only supported fuel, eight items per coal. Fields `submittedCount`,
`collectedCount`, `fuelBudget` (total admitted coal cap), `fuelSubmitted`, and
`pending` survive JSON restart. `inputItem` and `outputItem` must differ and
cannot be coal. The host owns recipe validity and world/body/generation binding.
A replaced furnace or lost custody cannot be adopted by coordinate alone.

The reducer reconciles an uncertain input/fuel transfer using the debit in fresh
inventory, not destination-slot growth. Coal may disappear into burn time on the
same tick as insertion. A collection uses inventory credit, so additional output
finishing during disconnect cannot hide a completed withdrawal. Input + output +
collected must always equal submitted. Fuel is never refilled simply because its
slot is empty. Unexpected inventory changes or missing material block with the
original target and journal retained, never reset counters or start a new batch.
An empty output after collection is not enough to claim completion: all requested
outputs must be accounted for in the fresh inventory.

`resume` requires trusted `quiescent:true`; `poll` only reads a waiting, connected
batch without a pending transfer. `transfer.result` authorizes a fresh read, not a
counter increment. Correlation IDs reject stale/duplicate results. A bounded pump
returns waiting state without sleeping; invoke again after actual furnace ticks.
A blocked batch requires owner investigation, not an automatic reset/retry.

Tests: `node --test minds/test/furnace-batch.test.js`. These prove the portable
controller and adapter callback seam, including lost ACKs and JSON recovery. They
do not claim a live Paper run or production deployment. The existing monolithic
native task still refuses nonempty furnaces and retires interrupted actors;
operators must explicitly wire a slot-aware host before enabling resumed batches.
