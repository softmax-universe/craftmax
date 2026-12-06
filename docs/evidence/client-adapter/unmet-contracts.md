# Leaf D: historical strict-native contract investigations

## Run9 supersession

Frozen source `866d1f390622342b73cb3a341c590035c2c7fdee` completed the
required six-suite real Mineflayer run: 77 tests, 77 pass, zero failures,
cancellations, skips or todo, exit 0. See `native-run9.json`, its full compressed
TAP, and `source-run9.json`. This includes the strict moving-owner bound and all
38 container cases. Transaction-consistent native replacement assistance and
count-free observer tracker refresh remain explicit disposable fixture contracts,
not general unassisted vanilla guarantees. Historical failures below are retained
without relabelling their source or erasing their measured outcomes.

## Historical investigation (through run8)

This is failed integration evidence, not acceptance or a waiver. Required
invariant: all six required suites run on the real Mineflayer actor with actual
packets/effects, exact item conservation, actual callback attribution, and input
release before reuse. No provider, production deployment, dirty upstream patch, fabricated
result or required-suite skip is permitted. Suggested mechanisms may change:
adapter-owned composites are allowed; the clean pin is not a ban on composites.

## Current run8 status

At source7cf32ae the complete native run is76/77, with all38 container tests
passing, including the slow callback. The one remaining failure is the strict
independent owner-client moving-follow bound; the preceding RCON bound passed.
See `working-run-8.md` and `native-final8.{json,log.gz}`. The older custody and
tracker investigations below are retained history, not assertions that every
previous failure is still open. A separate repeated real three-view follow
diagnostic records both packet-cache positions and actual RCON positions without
widening the3.6 bound or manufacturing observations.

## Reproduce

Use clean coworld-minecraft `5effc0c6668f554775ab3b50255d4ef414305e9a`
with `npm --prefix ../coworld-minecraft/bot ci`, then:

    COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh

Only a complete 77/77 with exit 0 establishes client acceptance. Subset runs,
unit tests, diagnostic reproduction and the reference adapter do not.

For isolated native-custody hazard reproduction, not conformance acceptance:

    COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh --native-custody-diagnostic

The diagnostic uses the same disposable Paper/pinned guard and actual native
clicks. Its success means a defect was reproduced, not that a suite passed.

## Click-time replacement is not solved by SHIFT

ProtectionFixture.replace clones a block inventory, removes/recreates the block,
and restores the clone. The native server menu still references the detached
inventory during default processing of that same click. The unchanged strict
replacement tests require five items transferred and exact total conservation.

Real cursor-click diagnostic: original chest 32 dirt; native PICKUP_ALL produces
cursor 32 and an empty old menu; live replacement still contains 32. Closing the
window returns 32 to the player while the live block retains 32: total 64 from 32.
Real SHIFT diagnostic: MOVE_TO_OTHER_INVENTORY produces player 32, no cursor,
empty old menu and live replacement 32, again total 64. RCON and native menu/player
snapshots independently establish these effects. Callback actor is ClientProof.
No post-action inventory injection or fake callback was used.

A different client click mode therefore does not itself bind the native menu to
the replacement. A no-op probe consuming the one-shot callback, cancelling or
removing the replacement hazard from the fixture, reporting success after a
mismatch, or deleting the extra items is not unchanged replacement acceptance.
No safe client-only commit/rebind mechanism has been established. Native server
transaction assistance would be a different explicit server contract, not an
implicit authorization to modify the clean upstream or weaken assertions.

## Partial-pickup world state and observer packets disagree

Actual native player starts with 63 dirt and all other 35 storage slots full.
One physical pickup changes RCON player count 63 -> 64 and drop count 3 -> 2.
There is no collect animation, and the independent observer still reports drop
metadata count 3 after settling. The acting client's drop metadata also stays 3.
The strict capacity test requires both real remainder 2 and observer count 2.
Inventing a collect event or overwriting either observer cache would mask this
native-server observation discrepancy. Current code conservatively refuses when
it cannot establish opposite player/drop effects from actual packet evidence.
A genuine remainder metadata delta is supported and independently unit-tested;
entity disappearance alone remains insufficient proof.

## Implemented, still subject to complete acceptance

Continuous GoalFollow tracks the live authenticated owner; real native callbacks
retain ClientProof rather than Owner attribution; both double halves are scoped.
Actual merge-space withdrawal uses lower-level native clicks. The actor uses the
pinned upstream Mineflayer factory/postinstall fixes; native-owner.mjs leaves the
measured observer's owner.mjs hash unchanged (no historical evidence rewrite).

Vanilla locked refusal is decoded from its actual unsigned action_bar compound
translation, never timeout or player chat. Native open/pickup denials now notify
the restricted actor after actual event cancellation. Native kill revokes the
actual actor in the disposable policy latch, not the unrelated reference helper.
Native passive pickup denial remains armed until operator clearance; the actor
walks away before that policy is cleared, preventing an unrequested next-tick
pickup. Reference callback behavior remains separate.

A corrected or cancelled first cursor pickup is returned through a genuine click
to its original empty source only after authoritative settlement and only when
container custody has not been replaced. An unsent optimistic continuation is
rewound from actual server frames before cleanup. Unsettled clicks fence reuse.
A cold review found match-then-correction bursts were missed; the subsequent fix
retains the click expectation through every full snapshot and refreshes cleanup
from the latest actual frame. That later fix is not silently included in earlier
physical-run evidence. Component transfers remain unsupported rather than
inventing or discarding metadata. These remaining engineering gaps are distinct
from the concrete native replacement and observer discrepancies above.

The byte-identical fetch-a-block.mjs satisfies the common example criterion.
The untouched historical move-block.mjs is still a non-claim. The six-suite
acceptance box stays open; no final acceptance approval or merge is authorized.
