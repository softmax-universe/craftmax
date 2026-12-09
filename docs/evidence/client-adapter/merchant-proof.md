# Optional merchant client proof

## Required invariant

Advertise `mc.trade` only with explicit native opt-in and an implementation;
validate list/buy arguments before dispatch; list reached visible native offers;
buy exactly one matching observed offer; report an exact authoritative
whole-inventory delta. Preserve policy, reach, LOS, actor/target/window identity,
and native continuation custody. Paper capabilities and claim rules are unchanged.

## Suggested mechanism

Reuse the unmodified pinned coworld `trade` task through the existing task port,
with native open/trade/physics/control/pathfinder/packet fences and explicit
inventory synchronization. Interrupted transactions permanently retire the actor,
even after the menu closes; no claim is made that its private native waiters can
be recycled. This is a bounded plain-stack stationary profile, not general trading.
See `client-adapter/README.md` for limitations and invocation.

The task-facing merchant window translates `inputItem1.count` to the native
effective `realPrice` for the pinned task's material precheck. The actual native
window, offers and inventory remain unchanged; `bot.trade` receives the original
window and the existing exact-offer fence still revalidates it before purchase.

## PR review follow-up

The first integrated-head cold review requested changes: generated tool-reference
drift and the upstream task's base-price material precheck. The reference has been
regenerated. Ten focused merchant tests pass, including exact funds at effective
price with both higher and lower base prices. An additional owned native Paper
run (`driver/spike/client-trade.sh --discounted`) passed with base price 4,
hero discount to 2, exactly 2 carried, one purchase, bread +3 / emerald -2,
independent RCON inventory, replay, policy refusal and empty menu/cursor.
Raw output: `merchant-native-discounted.log`. Initial fixture attempts failed:
specialPrice alone resets on menu close, and combining it with hero status doubled
the discount. The passing fixture starts specialPrice at zero and lets actual
server hero status recalculate it on each open. No upstream source was patched.
These follow-ups still require fresh exact-head independent approval and hosted
CI before landing; prior-head approval is not reused.

## Executed checks

Owned disposable Paper 1.21.8 with the pinned upstream and its CogentGuard:
`5effc0c6668f554775ab3b50255d4ef414305e9a`. No production server or live model.

- Native list and one-buy proof: visible effective offer emerald 2 → bread 3;
  synchronized whole-inventory delta bread +3 / emerald -2; independent RCON
  counts; immutable same-ID replay; initial policy refusal; empty cursor/menu.
- Mid-transaction fault profile is armed after actual server input autofill and
  before its first output click. Modern `select_trade` moves the input stack
  itself; the first click is already a purchase, NOT a source pickup. Policy,
  synchronous session Stop, monotonic deadline, and changed local native offer
  terms exercise the final native boundary. The fixture asserts no success/no
  later click, unchanged RCON stock, empty menu/cursor, and permanent actor fence.
  The offer fault mutates the native menu's parsed terms; it does not claim a
  server-side price-change packet or a production restock test.
- `node --test driver/test/client-*.test.mjs driver/test/schema.test.mjs
  driver/test/names.test.mjs driver/test/mcp.test.mjs
  driver/test/send-site-census.test.mjs`: 891 passed, zero failed/skipped (Node22).
- `npm --prefix driver run typecheck`: passed.
- `bash scripts/check.sh fast`: passed 135 metrics; jobs/stories explicitly not run.
- `repopt doctor . --run-probes --quiz`: passed after keeping notes within budget.

Nine focused merchant tests cover strict schema separation, optional capability
admission, mismatched evidence, effective price/second input/components, exact
whole-inventory deltas, changed terms, policy, forbidden/duplicate clicks, native
player-slot mapping, physics and packet revocation/Stop/deadline/retirement,
unsent prediction rollback, and synchronous merchant/actor/LOS/packet mutation.
MCP tests retain closed union branches while projecting body/deadline fields.

The earlier `merchant-checkpoint.md` is a historical failed-review checkpoint,
not acceptance. Its two reproduced findings are fixed and regression-tested:
all motion effects recheck current policy/liveness and remain denied after
retirement; final effects bind the policy answer to unchanged actor/merchant
geometry and re-read reach/LOS/custody after callbacks. Packet comparisons clone
both sides because actual native Vec3 packet fields carry prototypes.

## Broader local test caveat

The complete local driver run reported 1608 tests: 1604 pass, three failures,
one platform skip. The failures are the existing `text-safety.test.mjs:322`
peer-close timing assertion (`server.clients.size` immediately after the client
closes). An untouched `origin/main` worktree independently reproduced that same
failure. The baseline's separate extracted-kit failure was a missing GNU tar in
that probe's PATH, not a merchant result. No test or safety gate was weakened to
hide this. Required PR CI must still pass before landing; local baseline
reproduction is not a green-check waiver.

## Raw native evidence

The adjacent `merchant-native-{positive,policy,stop,deadline,offer}.log` captures
are emitted by the owned fixture. Earlier unsuccessful runs are not substituted
for these assertions. This proof is client/reference conformance, not production
server acceptance or a merchant-economy launch claim.
