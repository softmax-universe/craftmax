# Offline Colympics kitchen service grader

`scoreKitchen(contract, evidence, trust)` grades one kitchen service (one level),
not a match, progression ladder, cargo task, executor, recipe engine or catalog.
Run `node --test evals/colympics/kitchen-score.test.mjs` with Node 22+.

## Original task semantics

Pinned source: [coworld-minecraft Puzzle.java](https://github.com/softmax-universe/coworld-minecraft/blob/736906bc661d367a6406601f13cbae9d678f955e/server/plugins/colympics/src/main/java/com/softmax/colympics/Puzzle.java),
lines 78–94, 158–170, 311–340 and 425–434; `Match.java` lines 15, 118–144.
The original Java event uses virtual red/blue/lime color stock, a single barrel
window packet, and a smoker service station. It does not define physical meal
items, Minecraft recipes, components, yields or a campfire menu. Inventory-meal
semantics or an unknown source revision return `unsupported`, never guessed parity.

The reader selects stock at prep; team service uses another actor. Solo can do
both (including the original's direct prep-to-service path). Selection overwrites
one stock slot; deposit moves it to the empty window; collection moves it to one
service stock slot. Service consumes exactly one matching live order and stock.
Completion requires `1 + level` newly served dishes, level 1–3. Orders use the
original color range, maximum concurrent count `level`, and exclusive deadline
`openedTick + 400 - 45*level + 20*colorIndex`. Three expired orders lose service.
Menus must fill to `level` at tick zero and synchronously after nonterminal
service or expiration; missing replenishment is unknown, not success.
The caller freezes observed menu choices in the task contract; this module does
not generate random menus or implement the original RNG.

## Required invariant

The immutable contract names version 1, event `kitchen`, mode `puzzle-station-v1`,
source `revision`, run/world/course IDs, level, reader, 1–4 unique actor/connection
pairs, start tick 0, deadline tick at most 12000, and at most 128 orders. Every
order has `{orderId,color,openedTick,deadlineTick}`. No custom target count,
components or yield field is accepted. See the test's `sample()` for a complete
executable fixture and exact record schemas.

The caller must establish trust outside evidence JSON and pass
`{source:'trusted-station',runId,worldId,courseId,actors}` from its trusted observer
binding. A JSON label alone establishes nothing. The observer must deliver a
complete reset-to-final stream, not selected controller receipts. Every record
binds source/run/world/course, unique event ID, consecutive zero-based sequence
and nondecreasing integer tick. Actor operations additionally bind the exact
connection. Initial/final complete stock/window snapshots reconcile with the
reducer. Initial stock and window must be empty, as in the original reset;
preexisting meals cannot earn new production. Token IDs are unique for the whole
service, with one location and single consumption; inventory and window cannot
count the same unit twice. Counts alone, raw ingredients, wrong colors/components,
foreign or stale data, contradictions and missing evidence never complete.

Output status is `complete`, `incomplete`, `unknown`, `invalid` or `unsupported`.
Invalid/unknown/unsupported results have null counts, not misleading partial
success. Missing trust/evidence/final/order coverage is `unknown`. Input is
bounded to 1 MiB JSON, 2048 evidence records, 128 orders, four actors and 12000
ticks. Inputs are not mutated. The API accepts plain JSON values, not active
objects/getters/proxies. It performs no network, inference, world acts or I/O.

## Evidence limits

This is an offline fixture grader, not an authenticated evidence collector or
Paper execution proof. `physicalExecution` is always `unverified`. Trusted stream
completeness and the frozen menu contract remain caller responsibilities.
Passing these tests does not make the event runnable, satisfy reference-world
recordings, or complete the [parent idea](../../docs/ideas/colympics-and-village-challenges.md)
and issue #130; those remain open. No shared runner, catalog or recordings change.
