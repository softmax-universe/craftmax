# Standalone harvest-gravel policy

Opt-in named export `policy(obs, mem)` from `harvest-gravel.js`. This is NOT
registered in library, index, recall, CLI or MinecraftRunner. It does not add an
operation or bypass connected-operation/schema/native admission. Parent #144 stays
open. Tests are synthetic Node fixtures, not Paper/client qualification.

## Required invariant

Count means confirmed gravel blocks broken, NOT gravel/flint picked up or gained.
Gravel's variable drops do not justify an inventory promise. The policy emits
only existing exact-target `dig` intents (`mc.dig`), with `expectedBlock` pinned to
`minecraft:gravel`. No `collect` sweep, relocation, tool crafting, falling-column
excavation, speculation, retry, raw packets, or model call occurs.

Input is trusted host observation, never model-authored safety attestations:

- `task:{id,params,deadlineAt}`: unique bounded ID, absolute millisecond deadline.
  Params: `count` 1..32 (default 1), `maxWork` 1..32 (default count), `maxTicks`
  1..256 (default 128); no other params. Work counts issued actions, ticks count
  fresh calls including receipt waits. Per-action timeout is at most 10 seconds
  and never exceeds remaining whole task seconds.
- `app`, `body`, authoritative `world`, `custodyEpoch`, `claimEpoch`,
  `expectedOwner`, `owner:{player,online,stop_epoch,presence_epoch}`, `claim`,
  `own.pos`, `now`, `observedAt`, `sequence`: current enforced context. Epochs
  change on revocation, including loss/reacquisition (ABA). Reuses `routeContext`
  and `insideClaim` without changing either; `claim:null` explicitly means the
  host has no spatial restriction, NOT unknown. Missing claim fails closed.
- `truncated:false`, `observedBlocks` (at most 256 unique valid cells), and
  `blockObservation:{at,sequence,world,owner,body,custodyEpoch}` bound to this
  exact reading. Timestamp must not be future or older than 5 seconds. Sequence
  strictly increases; clocks never regress. Host must refresh actual observations,
  not retimestamp remembered cells. The array may omit unknown space, but must
  not conceal truncation or contradictory observations.
- Each candidate: `{pos,name,breakable:true,protected:false,supportsBuild:false,
  reachable:true}`. Reachable attests current native LOS and mechanical reach;
  supportsBuild covers structures/attachments/adjacent protected supports, not
  just the overhead cell. The immediately overhead cell must also be explicitly
  observed `minecraft:air`. Unknown flags refuse. Target must be in current claim,
  within four blocks of current stance, and outside the body's footing column.
- Optional `act:{tag,status,code,note,evidence}`: terminal receipt correlated to
  the emitted tag. Canonical structural and intent validators require exactly one
  matching gravel-to-air change. A foreign/old tag is ignored, never credited.
  `stop:true` or `outcomeUnknown:true` permanently fences the invocation.

Memory is one private JSON object per immutable task and body/world/custody.
Persist it before dispatch; retain terminal/unknown records and never reuse a
retired task ID. It holds one pending intent, bounded spent cells and counters;
no world authority comes from memory. An unknown result cannot be reconciled by
this policy, and no late receipt revives it. Restore only under exclusive host
custody; otherwise retain the unknown record rather than retrying it.

Stop, presence/custody/world/claim/task changes, deadlines and exhaustion win over
pending receipts. Malformed or non-done matching receipts conservatively retain
unknown custody (even known refusal is not retried). Normal completion is sticky.
A receipt-consumption call never emits the next action.

## Suggested host mechanism (not implemented here)

A host must explicitly opt in, provide the above authoritative fields, checkpoint
before effects, and revalidate current Stop/presence/custody/claim, target safety,
capability, arguments and deadline at final native dispatch. A pure reducer cannot
cancel an already-issued physical action: the host owns cancellation/confirmed
`mc.stop` and callback-time native fences. Do not wire this export to a runner
that lacks those contracts or treat synthetic flags as production authority.

## Comparison before adaptation

Compared coworld-minecraft `docs/OSS-SKILLS.md`, `docs/CAPABILITIES.md` and
`game-pack/skills/mine-stone.js` at
`736906bc661d367a6406601f13cbae9d678f955e`: their body owns no-grief/no-x-ray
rails and mining composes `collect`, tool creation, inventory goals and up to two
relocations/descent. None of that broad mining/recovery is copied. This narrow
Minecraft-specific policy reuses CraftMax's existing `T.run`, geometry/claim and
canonical receipt/intent validators; it requires fresh host safety observations
and exact-target dig receipts instead of guessing generic collect coverage.
No changes to admission, source ceilings or shared helpers are needed.

## Offline verification

    node --test skills/cogent/tests/harvest-gravel.test.mjs
    npm --prefix skills/cogent test
    repopt doctor . --run-probes --quiz

Finite one/two-target success, no safe gravel, stale/foreign views, supports,
revoked claims, Stop/presence/deadline during pending work, uncertain/malformed/
contradictory/duplicate/late receipts and work/tick exhaustion are covered.
