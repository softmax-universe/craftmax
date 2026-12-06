---
status: shipped
priority: medium
issue: 35
source: docs/roadmap.md (M1); docs/launch.md
created: 2026-12-04
---

# Wrap coworld-minecraft's Mineflayer body as a second adapter that passes the same suite

- **Tracking issue:** [#35](https://github.com/softmax-universe/craftmax/issues/35)
- **Milestone:** M1, Complete contract and rig ([roadmap](../roadmap.md))
- **Subsystem:** driver
- **Depends on:** [container-ops](container-ops.md)
- **Stories:** US-DEV-08 ([stories](../stories.md))
- **Tests it must make pass:** `T-CONF-client-adapter` ([tests](../tests.md))

## Problem / Motivation

The design's claim is one contract, two adapters: skills run on a Mineflayer player body before the server operator's adapter exists, and the two can't drift. Nothing wraps the existing body in this wire.

## Proposed Design

- `client-adapter/`: a Node process that serves the same endpoint and maps each action to coworld-minecraft's body act of the same name, and body state to `mc.state`.
- Capabilities reported honestly: `moves: walk`, a full player inventory, and whichever optional acts the body has.
- Rules it can't enforce (claims, moderation, kill) are provided by coworld-minecraft's `cogent-guard` plugin on the test server; suites that need a rule the pair can't provide are listed as skipped with a reason, never silently passed.
- Pin coworld-minecraft by commit.

## What Not to Take / Non-Goals

- Shipping this to the server operator or to players.
- Making a player body fly.

## Compatibility slice (Part of #35)

The first slice adds `kind: player`, multi-stack state/query schemas (including a 36-stack example), optional declared `bare_hand_drops: block|vanilla`, and movement/drop scenario choices. Existing allay declarations and one-stack examples stay valid. `npm --prefix driver test` after integrating reference-demo slice 6: 275 tests, 275 pass, 0 fail/skip; `(cd adapter && ./gradlew --no-daemon test jar)`: BUILD SUCCESSFUL, XML totals 273 tests, 0 failures/errors/skips; `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes`: PASS — 93 checks. These are compatibility checks, not evidence of a working client adapter.

## Body bridge slice (Part of #35)

`client-adapter/` imports the actual body/observation modules from a clean checkout at `5effc0c6668f554775ab3b50255d4ef414305e9a`. The port invokes same-name task acts, retains immutable connection-scoped receipts, feeds fresh observations, and waits for executor unwind on stop/disconnect/deadline; failed cleanup quarantines permanently. `driver/spike/client-body.mjs` has four real Paper checks for grounded goto, observed dig plus replay, stop and monotonic timeout, with independent owner/RCON views. It is NOT a wire endpoint or a guard/conformance result. Reproduction and exact API limits: [bridge runbook](../../client-adapter/README.md).

Remaining after the body bridge: endpoint and verified wire-result mapping; cogent-guard integration; shared player identity/all-slot inventory/fullness, physical pickup and protection callbacks; six required suites; unchanged fetch-a-block example against both. The later suite-policy slice below supplies the printed checked-in skip list.

## Transport slice (Part of #35)

`client-adapter/endpoint.mjs` provides an authenticated, literal-loopback-only WebSocket listener, strict shared schema validation, 64 KiB frames, ping liveness, immutable connection-scoped replay and serialized session replacement. Cleanup failure/timeout permanently fences admission; in-flight callbacks must unwind before a new session is created. An optional post-result hook publishes fresh state after original/replayed responses. `node --test driver/test/client-endpoint*.test.mjs`: 17 tests pass, including a subprocess running all nine unchanged shared connection tests with a synthetic no-body session. This is transport proof, not a body endpoint, guard integration or any acceptance-box completion.

## Partial session slice (Part of #35)

`client-adapter/session.mjs` connects the transport to the pinned real-body bridge
for coordinate goto, dig, stop and three query variants, with schema-checked
player/walk/36-slot state. Fresh arrival and explicit visible-air post-effects,
not promise settlement, control success. Task reservation, stop/close unwind,
conservative failure mapping and a shared outer deadline are regression-tested.
The opt-in `driver/spike/client-wire.mjs` passes six actual authenticated-wire
checks with independent RCON/observer effects. Its synchronous inline LAB policy
is NOT cogent-guard/claim enforcement. Containers, follow/reply, real protection,
fullness policy and the shared player rig remain open; no acceptance box is cleared.
See the [session runbook](../../client-adapter/README.md#partial-real-body-wire-session).

## Suite-policy slice (Part of #35)

`driver/conformance/config.client.json` now names an exhaustive checked-in
`client-skips.json`: six required suites stay enabled and fifteen optional suites
have explicit reasons. The runner prints that exact list before test execution.
It rejects missing classifications, duplicate/unknown suites, empty reasons and
any attempt to skip a required suite; `--suite` cannot override the policy.
New shipped suites force a policy update rather than silently losing coverage.

`npm --prefix driver run conformance -- --config conformance/config.client.json --plan`
prints `selected suites (6)` and `policy skips (15)`, matching the manifest; it
explicitly says no suites executed. Runner sentinel tests exercise all six
selected files and propagate failures; the transport-only no-body test also
uses this runner for the nine shared connection checks and labels it a subset.
These are report/dispatch checks, NOT player-body or guard acceptance. The client
config is a planned endpoint template, not a launcher or working fixture. The
six-suite run and unchanged dual-adapter fetch-a-block remain open.

## Limited placement slice (Part of #35)

The partial wire session now maps `mc.place` to the pinned real body for dirt,
stone and cobblestone. Fresh air/reach/grounding/nonoverlap/support-face preflight
avoids upstream automatic approach/step-aside. Success additionally requires
observed_effect, a fresh matching target, one own-inventory item consumed and
stationary actual position. Other placement items and mismatching explicit faces
remain unsupported; this is not a full placement or guard implementation.

The opt-in `CRAFTMAX_CLIENT_WIRE_SMOKE=yes COWORLD_DIR=../coworld-minecraft node
driver/spike/client-wire.mjs` now has seven real Paper checks: the new placement
check independently asserts the block and held-item count through owner packets
and RCON, stable position, immutable replay, and occupied/distant refusals.
Both acceptance boxes below remain open.

## Owner movement slice (Part of #35)

`mc.goto {player}` and `mc.follow` now route only the supplied owner pseudonym
to the UUID-authenticated, loaded owner. Names stay internal; the actual upstream
name lookup is rechecked against the linked UUID and entity ID at submission and
every task frame. Target loss cancels and unwinds rather than redirecting to a
same-name account. Both operations use the real pinned acts with gentle movement.
Goto verifies fresh fractional owner distance. Follow requires the requested soft
duration, `time_up`, fresh nearby same-floor owner and released cleanup; the
original outer deadline and stop still win. The upstream follow tolerance is
`dist + 1`; this slice does not claim the tighter shared movement suite passed.

`CRAFTMAX_CLIENT_WIRE_SMOKE=yes COWORLD_DIR=../coworld-minecraft node
driver/spike/client-wire.mjs` passes ten real Paper checks, including owner-target
goto, actual owner walking, follow duration/replay and deadline/stop unwind.
Authorization remains inline LAB preflight, not cogent-guard or continuous claim
enforcement. Both remaining acceptance boxes stay open.

## Player inventory fixture leaf (Part of #35)

The shared blocks fixture now distinguishes all 36 player storage slots from the
selected hand and armor/offhand. Fullness-refusal scenarios fill every declared
storage slot (the reference allay still has exactly one), without skipping or
changing the expected refusal. Player inventory assertions compare wire/query
and state stack multisets against independent scalar per-slot RCON reads; the
observer checks only the actual selected hand, never inventory[0]. The complete
player lifecycle, physical pickup and server protection remain separate leaves.

- [x] Capability-correct inventory/fullness fixture, not fullness enforcement:
  `node --test driver/test/client-inventory-fixture.test.mjs`: 11 pass, 0 fail/skip;
  `CRAFTMAX_CLIENT_INVENTORY_SMOKE=yes COWORLD_DIR=../coworld-minecraft node driver/spike/client-inventory.mjs`:
  `PASS player inventory fixture: 3 checks` on real Paper with the pinned body.
  The three checks cover distinct-count main/hotbar stacks with equipment excluded,
  36 full stacks, and nonselected deltas plus an empty selected hand with 35 stacks.
  `npm --prefix driver run conformance -- --suite blocks`: 21 pass, 0 fail/skip on
  the reference adapter. This is not the required six-suite client run below.

## Server protection leaf A (Part of #35)

Opt-in `protection:'cogent-guard'` at the body bridge wires the real pinned
plugin's system refusal callbacks into task cancellation, immutable receipts and
executor-unwind fencing. Wire denial is `failed/interrupted`, matching reference
protection-event cancellation, never an invented claim refusal. Guarded dig/place
success additionally waits for an actual inbound target block update: Mineflayer
predicts air locally before the server can refuse a dig. No callback/silence or
upstream observed_effect alone grants success.

`COWORLD_DIR=../coworld-minecraft bash driver/spike/client-guard.sh` passes four
real Paper authenticated-wire checks with independent owner packets/RCON and
fresh guard audits: owner-block denial, real owner trust permitting a new dig
without changing a cached denial, neighbor-block denial despite that trust, and
frozen placement denial/unfreeze permission with exact block/item effects. The
harness builds/installs the clean pinned guard separately, with foreign containers
disabled, and tears down its own isolated server. Scope and reproduction:
[guard runbook](../../client-adapter/README.md#pinned-server-protection-leaf-part-of-35).
This is existing dig/place protection only, not container transfer/protection,
general claims, full-inventory enforcement, six-suite acceptance or the unchanged
dual-adapter example. Both remaining acceptance boxes stay open.

## Player/session lifecycle leaf B (Part of #35)

`client-adapter/player.mjs` owns one spawned Minecraft player and a UUID-linked,
process-salted owner pseudonym. Adapter replacement creates a fresh bridge port
and wire session only after old work releases/unwinds; the pinned body/toolkit is
attached once per Minecraft actor, not re-wrapped on every wire reconnect. Death,
Minecraft disconnect, reset failure and cleanup failure revoke admission rather
than reconnecting or replaying uncertain work. Reset is an explicit disposable
fixture operation, not a wire verb or a production authority.

`driver/conformance/player-fixture.mjs` supplies the shared c/o/r/e/body/data
three-view shape plus connect/disconnect/reset/reconnect and stable in-process
identity. It uses the existing independent inventory/position assertions. The
session optionally advertises `mc.reply` only with a trusted private moderation
and delivery callback; it stays instant during movement, preserves exact shown
text, and waits for delivery unwind on close. Missing delivery stays unsupported.
The real proof uses a single recorded allowed line and a private owner packet,
not a general moderator or a public-chat fallback.

`COWORLD_DIR=../coworld-minecraft bash driver/spike/client-player.sh` passes four
real Paper checks: connect/private identity; reset of position and all36 inventory
with fresh reused IDs; actual movement disconnect/unwind and fresh reconnect;
and private instant reply plus moderation rejection during movement. The pinned
guard is installed separately. `node --test driver/test/client-body-lifecycle.test.mjs
driver/test/client-player.test.mjs driver/test/client-session.test.mjs`: 51 pass,
0 fail/skip. This is lifecycle proof, NOT the required six-suite run, full action
set, general moderation/claims or dual-adapter example. Both boxes remain open.

## Fullness/container leaf C (Part of #35)

The narrow plain-stack player profile now enforces all36 capacity and known
bare-hand drops, exposes real-window view/take/store and physical pickup, and
requires opposite container/inventory deltas or actual collect packets. The
owned `driver/spike/client-items.sh` Paper harness installs the pinned guard and
checks refusal/trust/conservation; reproduction and deliberate unsupported
profiles are in `client-adapter/README.md`. This does not complete shared-six-suite
or unchanged dual-adapter example acceptance; both boxes below stay open.

## Leaf D integration attempt (not acceptance)

`COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh`
now launches a real player fixture and executes the six required suite files.
First real run: **77 tests, 25 pass, 52 fail, 0 cancelled/skipped/todo**, exit 1.
Per-suite counts and every failed test name are preserved in
[`leaf-d-attempt-1.json`](../evidence/client-adapter/leaf-d-attempt-1.json).
Connection passes 9/9; results 1/3, movement 3/5, blocks 12/21, containers 0/38,
and reconnect 0/1. These failures do not satisfy the first acceptance box.

`COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh --example`
executes the existing `driver/examples/move-block.mjs` bytes unchanged against
both endpoints: reference exits 0 with independent block/inventory checks;
client exits 1 at its first `mc.goto` (`failed/no_path`). The common script hash
is `e5940be013bf7b68b4be316855c01ec43b3c2e64a944ac4c03b85e04dd3b20f5`.
The walking fixture cannot reach the script's unsupported airborne target. This
is failed dual-adapter evidence, not a completed example acceptance check.

Outstanding work includes capability-correct scene/target selection (without
weakening assertions), physical dig/drop semantics, container reach/all36 and
component/double profiles, real protection-fixture attribution, moving-owner
follow tolerance, stuck notification, timeout position and disconnect rest state.
The mid-dig target replacement returning `done/broken` also requires investigation
and regression coverage. Fixture LAB authorization remains separate from guard
server callbacks; neither is claimed as the host server's rules.

## Leaf D second attempt (still incomplete)

The real six-suite run now reports **77 tests, 38 pass, 39 fail, 0 skipped**,
exit 1. Blocks pass 21/21, connection 9/9, results 3/3, reconnect 1/1;
movement passes 4/5 and containers 0/38. Exact failed names and counts:
[`leaf-d-attempt-2.json`](../evidence/client-adapter/leaf-d-attempt-2.json).
The mid-dig replacement now actually cancels and preserves the gold block.
A later movement-only run with normalized owner gaze remains 4/5; the moving-owner
tracking bound still fails. Required-suite acceptance remains unchecked.

`COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh --example`
now runs the new `driver/examples/fetch-a-block.mjs` with identical bytes on both
adapters: `reference=0 client=0`, source air / destination dirt / empty storage
verified in three views. SHA256:
`5fa8403adf46e6d1590df4e7ac1d5e7499de932b0630042d12f88076ed27d2f0`.
Actual output: [`fetch-a-block.log`](../evidence/client-adapter/fetch-a-block.log).
It uses ground targets and observes inventory before physical pickup. This is
not a claim that the historical airborne `move-block.mjs` passed unchanged;
that stricter original-example acceptance is conservatively still open.

Local checks: `npm --prefix driver test`: **782 pass, 0 fail/skip**;
`(cd adapter && ./gradlew --no-daemon test)`: **440 tests, 0 failures/errors/skips**;
`PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz`:
**97 checks passed** before this evidence-only note. No final-head hosted CI,
independent approval or merge is claimed. The attempted parallel reference run
was invalidated by native-thread exhaustion (52/77 before shutdown), not passed;
the launcher now bounds JVM CPU pools and physical runs must be serialized.

## Leaf D third working run (acceptance still incomplete)

The final real client run of this working run reports **77 tests, 46 pass,
31 fail, 0 cancelled/skipped/todo**, exit 1: blocks 21/21, connection 9/9,
results 3/3 and reconnect 1/1 pass; movement is 4/5 and containers 8/38.
[`leaf-d-attempt-4.json`](../evidence/client-adapter/leaf-d-attempt-4.json)
records every failed name and tested source hashes. The preceding 44/77 run is
retained separately as attempt 3, not mislabelled as final-head evidence.

Selected-hand evidence now comes from independent selected-slot RCON/observer
reads, not inventory[0]. Capacity scenarios occupy all declared storage and retain
one mutable stack; ground return walks restore container reach after movement.
Foreign drops return opaque `no_item` without dispatch, including when hidden or
inventory-full. No required test is skipped or weakened to manufacture a pass.

Serialized reference regression:
`COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh --reference --suite connection --suite results --suite movement --suite blocks --suite containers --suite reconnect`
reports **77 pass, 0 fail/cancel/skip/todo**, exit 0. Compressed complete client
and reference logs are retained beside the JSON evidence. Local checks:
`npm --prefix driver test`: **882 pass, 0 fail/skip**;
`(cd adapter && ./gradlew --no-daemon test)`: **443 tests, 0 failures/errors/skips**
after installing the newly inherited connector test dependency with
`npm ci --prefix connector`. An earlier missing-`ws` test failure was rerun,
not counted as a pass.

The portable `driver/examples/fetch-a-block.mjs` again runs **byte-identically**
on both endpoints with `--example`: `reference=0 client=0`, independent source
air / destination dirt / empty-storage checks.
Actual operation output is [`fetch-a-block-run3.log`](../evidence/client-adapter/fetch-a-block-run3.log).
This satisfies the common-program dual-adapter example criterion below: no
per-adapter program edits, endpoint-kind branch, RCON action or fabricated pickup.
It does **not** claim that the historical flight-only `move-block.mjs` passed.
The explicit historical staircase experiment remains failed evidence in
[`historical-move-block-attempt-3.log`](../evidence/client-adapter/historical-move-block-attempt-3.log).

The six-suite box must remain open. Pinned follow polling, native withdrawal's
empty-slot-only gate, reference-only container protection callbacks and deliberate
unsupported double/component profiles are documented in
[`unmet-contracts.md`](../evidence/client-adapter/unmet-contracts.md).
No final acceptance approval or merge is claimed.

## Leaf D native-callback/composite attempt (still incomplete)

`COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh`
completed at implementation head `5b9cd2b9d22918642da35af9d8677135f0b39c26`:
**77 tests, 61 pass, 16 fail, 0 cancelled/skipped/todo**, exit 1.
Blocks **21/21**, connection **9/9**, containers **22/38**, movement **5/5**,
reconnect **1/1**, results **3/3**. All sixteen failed test names are retained in
[`leaf-d-attempt-5.json`](../evidence/client-adapter/leaf-d-attempt-5.json), with
its compressed complete TAP log alongside. No required suite was skipped.

Real continuous tracking fixes the moving-owner distance test. Native callbacks
now retain ClientProof's actual identity. Native click-deny take/store and all
open-time replacement cases pass; click-time replacements still fail. Both
halves of a double chest are authorized, and the seeded 100-step conservation
run passes. The all36 inventory one-item withdrawal now succeeds, but its later
partial-pickup assertion still fails. Component transfers remain unsupported;
locked/open/pickup denials, mutation, native kill and slow callbacks also remain
open. These are not a complete acceptance or evidence of production claims.

Independent cold review of that exact head returned REQUEST_CHANGES, not merge
approval. It reproduced a follow-history retention bug after32 follows; the
subsequent bounded-history fix has an explicit40-follow/base-task/fresh-session
regression. That change is not silently included in the earlier physical run.
Local pre-history-fix checks: driver **893 pass**, adapter **443 tests, zero
failures/errors/skips**, doctor **97 PASS**. The six-suite checkbox stays open.

## Leaf D native-custody investigation (still incomplete)

Working-run6 evidence and exact scope: [working-run-6.md](../evidence/client-adapter/working-run-6.md).
Final source checks report **912 driver tests passed**, **443 Java tests with zero
failures/errors/skips**, and **97 doctor checks passed** before the final evidence
commit. Native cursor cleanup, real revocation, open denial and locked-refusal
handling advanced; strict six-suite acceptance is not claimed. Actual cursor and
SHIFT replacement diagnostics duplicate total stock32->64 across player plus live
replacement; actual partial pickup changes RCON counts while observer metadata
stays stale. Complete reproduction and unresolved invariants are in
[unmet-contracts.md](../evidence/client-adapter/unmet-contracts.md). The latest run
logs are preserved without asserting an unverified aggregate or a final-head pass.
The six-suite box remains open; no merge or final approval is claimed.

## Leaf D run7 native transaction / observation work

Source candidate `300498c37c30f42a9738c7eee23442f4cfb5366c` implements
transaction-consistent native replacement, narrow custom-name component fidelity,
authoritative partial-pickup inventory evidence and explicit raw observer recovery.
Reference six-suite regression is **77/77**, unchanged example **reference=0
client=0**, driver **943 pass**, Java **443 tests / zero failures/errors/skips**,
and doctor **97 PASS**. See [working-run-7.md](../evidence/client-adapter/working-run-7.md)
for commands, exact assistance boundaries and retained failures. In particular,
Paper's stale item tracker required a count-free fixture re-publication of the
unchanged actual server ItemStack after genuine observer re-tracking itself sent
stale metadata; this is explicitly not unassisted vanilla observation.

The intermediate real native run was **75/77**, with two actor-cache setup races;
strict packet barriers were added. The frozen-source rerun is **76/77**, exit1,
zero required skips: only `owner-attributed protection slow fences mc.take before
transfer` fails, reopening an empty container instead of unchanged dirt32.
Full TAP and all77 identities are `six-client-final-run7.{json,log.gz}` in the
evidence directory. The six-suite box remains open; this failure is not waived.
No independent final-head approval, complete required CI or merge is claimed yet.

## Leaf D run8 custody fence / remaining follow observation

Source `7cf32ae14b18712704564e21f5926db6e63a9370` completes the strict native
container suite **38/38**, including slow first-click timeout cleanup. The complete
six-suite run is still **76/77**, exit1, zero cancelled/skipped/todo: the independent
owner-client moving-follow bound fails while the preceding RCON bound passes.
Blocks21/21, connection9/9, containers38/38, movement4/5, reconnect1/1, results3/3.
This is not waived or converted into a subset pass; the six-suite box stays open.
See [working-run-8.md](../evidence/client-adapter/working-run-8.md) for exact commands,
source provenance, original-source negative controls and assisted-fixture limits.
Reference six-suite regression77/77, unchanged dual example0/0, driver964PASS,
Java454tests/zero failures/errors/skips, doctor97PASS. Independent cold review found
an unresolved-cursor ownership gap; the source fixes it with permanent fencing
and actual-snapshot prediction rewind, with14/14 reconciliation regressions.
Fresh final-head acceptance approval and required CI/merge remain outstanding.

## Acceptance Criteria

- [x] `npm --prefix driver run conformance -- --config conformance/config.client.json` passes `connection`, `results`, `movement`, `blocks`, `containers` and `reconnect`. Real disposable launcher: `COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh --suite connection --suite results --suite movement --suite blocks --suite containers --suite reconnect` at frozen source `866d1f390622342b73cb3a341c590035c2c7fdee` printed `tests 77`, `pass 77`, `fail 0`, `cancelled 0`, `skipped 0`, `todo 0`, `Client conformance exit=0`. Complete TAP and all 77 unique test identities: `docs/evidence/client-adapter/native-run9.{json,log.gz}`; source hashes: `source-run9.json`. Earlier failed runs remain historical evidence, not passing claims. Native replacement is transaction-consistent fixture assistance; partial-pickup observer refresh republishes the actual unchanged server stack without expected count/item input and requires an incoming metadata packet. Neither is claimed as unassisted vanilla behavior.
- [x] The skipped-suite list is printed and matches a checked-in file. `npm --prefix driver run conformance -- --config conformance/config.client.json --plan` prints twenty `SKIP <suite>: <reason>` lines identical to `driver/conformance/client-skips.json`; real runner dispatch and transport-subset tests verify the same reporting before execution. These are optional classifications; all six required suites ran without skips.
- [x] The same `driver/examples/fetch-a-block.mjs` runs unchanged against both adapters: `COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh --example` reports `reference=0 client=0` and two three-view block/inventory PASS lines. Both executions have SHA256 `5fa8403adf46e6d1590df4e7ac1d5e7499de932b0630042d12f88076ed27d2f0`; actual output is in `docs/evidence/client-adapter/fetch-a-block-run3.log`, repeated at frozen source `866d1f390622342b73cb3a341c590035c2c7fdee` in `docs/evidence/client-adapter/example-run9.log.gz` with the same two hashes and `reference=0 client=0`. The historical `move-block.mjs` remains untouched and is not claimed to pass.
