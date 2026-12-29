# Client adapter components (partial #35)

This directory contains the real coworld-minecraft body bridge and an authenticated
loopback WebSocket transport, and a partial real-body wire session. The session
requires an injected synchronous scope callback. Opt-in pinned cogent-guard
integration and its real Paper block proof are documented below. The
[six-suite run](../docs/evidence/client-adapter/acceptance-run9.md) records
the tested revision and fixture dependencies. General claims, moderation and
[target server qualification](../docs/design.md#coworld-minecraft-api) remain separate.

## Reproduce the real-body proof

Use Node 22+, an owned disposable Paper world and an exact clean upstream clone.
Clone private repositories through the token broker, never a persisted token.
From the craftmax repository root, with coworld-minecraft as a sibling:

```sh
git -C ../coworld-minecraft checkout 5effc0c6668f554775ab3b50255d4ef414305e9a
npm --prefix ../coworld-minecraft/bot ci
npm --prefix driver ci
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon test jar)
# Preserve the same state and ports for env/down; isolate them on shared hosts.
export CRAFTMAX_STATE="$PWD/../client-paper"
export MC_PORT=33665 RCON_PORT=33675 ADAPTER_PORT=33680
demo/server.sh up
eval "$(demo/server.sh env)"
CRAFTMAX_CLIENT_BODY_SMOKE=yes COWORLD_DIR="$PWD/../coworld-minecraft" \
  node driver/spike/client-body.mjs
demo/server.sh down
```

The probe refuses non-loopback hosts and requires explicit opt-in. It joins
BodyProof and an independent BodyObserver, resets a narrow test plot, then uses
the upstream `goto` and `dig` acts. RCON only arranges and independently reads
fixtures: it does not apply the tested actions. Four PASS checks prove grounded
arrival in both RCON and observer packets; a real dig's `observed_effect` plus
server/observer air and immutable ID replay; stop/unwind without late walking;
and deadline/unwind without late walking. The empty event log in this action-only
probe deliberately makes no chat, event-stream or protection claims.

## API and fences

- `loadUpstream(COWORLD_DIR)` verifies the exact commit and clean checkout root
  before importing `bot/body.js` and `bot/obs.js`. Run upstream `npm ci` first;
  its lockfile and patches select the actual Mineflayer/pathfinder implementation.
  Loading never fetches dependencies or copies primitives into this repo.
- `createBodyBridge(bot, upstream, observationContext)` requires an already spawned
  Mineflayer bot and the caller's observation event log. It attaches the real toolkit,
  refuses the upstream straight-line fallback if pathfinder fails, and feeds fresh
  session/sequence-tagged observations through `body.advance` while a task runs.
- `bridge.port.run(id, 'mc.goto', args, {deadline_s:10})` strips only `mc.` and invokes
  the same-named body act. Supported task names are goto/follow/dig/place/take/store/
  view_container/pickup; the port does not claim all have wire-valid semantics yet.
  Goto/follow are forced gentle (no terrain digging/building). Instant wire actions are not
  part of this low-level task port.
- IDs are connection-port scoped. In-flight duplicates share one execution; completed
  duplicates replay the first receipt, even with changed args. Each caller receives
  a clone. Construct a new bridge/cache per session; do not evict live-session IDs.
- Cancellation is sent once. Neither `settled/running` nor a terminal receipt with a
  pending executor frees the slot. Stop/close await terminal + released cleanup +
  `unwound` + no running input owner. Failure to unwind within two seconds quarantines
  the port permanently; a new task cannot race delayed client calls.
- A separate monotonic 1–60 s deadline wins over late upstream success, including
  synchronous observation callbacks. Cancellation/deadline expiry before submission
  starts no body act and rejects with a `PortError` carrying the cancellation reason
  (or `deadline`). The first such rejection is cached too. A disconnect ends the session;
  nothing is automatically retried. Observe errors/death also cancel.
- Receipts are upstream data, NOT schema-valid wire results. In particular a skill's
  `done/settled` is not `observed_effect` and is not proof of wire success. The future
  endpoint must enforce claims, exact reach, nonmoving dig/place, full-inventory and
  owner checks, then map verified post-effects and refusal codes. It must not expose
  raw body methods or equate a resolved promise with a world mutation.

Pure scheduler regressions run in `npm --prefix driver test`; they need no upstream
checkout, server, credentials or model. Real-body smoke is currently an explicit
operator command, not a hosted conformance or guard test.

## Authenticated transport (not a wired body endpoint)

`startEndpoint({token, host:'127.0.0.1', port:0, createSession, limits})` from
`endpoint.mjs` resolves to `{url, close}`. It uses the driver's existing `ws`
dependency and shared validators; no additional dependency or network service.
The listener refuses nonliteral-loopback addresses. `token` must come from a
protected file/environment in the eventual launcher, never argv or a committed file.

Only a valid hello can create a session. The supplied async factory returns:

- `act(request)`: the validated complete action request to a result payload.
- `announce(emit)` (optional): publish initial body/state after hello. Save
  `emit(method,{body,data,at?})` for subsequent validated, sequenced events.
- `afterResult(request,result)` (optional): publish fresh state after each
  response, including rate refusal and replay. Never execute refused actions here.
  Arguments are cloned and replay uses the original
  request, not a new action's changed arguments.
- `close()`: cancel and release all input ownership. A new factory waits for
  both this promise and every in-flight callback. Failed or 5-second-expired
  creation/announcement/cleanup permanently fences admission, including late
  completions; restart only after independently disposing the body.

The transport retains up to 4,096 connection IDs (never evicts/re-executes),
limits concurrent callbacks to 64 and peers to 32, validates both directions,
limits frames to 64 KiB and outgoing buffering, and drops silent ping peers.
Hello advertises enforced rolling connection/body action budgets and state byte/
frequency caps, sharing `spec/v0.1/reference-limits.json` with the Java fixture.
Optional `limits` overrides only those four fields (positive integers, state bytes
8192–65536 and frequency 1–20). Refusals are cached `rate_limited` results with
positive `retry_after_ms`; no executor call or queued retry. Replay is free.
The player profile supports at most 36 inventory stacks; its 8 KiB minimum
retains all mandatory fields even with maximum-length resource/task IDs. The
Java allay fixture separately supports 2 KiB (one hand stack).
State emissions are cloned, byte-capped across the complete UTF-8 frame (far scan,
then entities, then near omitted), preserving mandatory observations. They coalesce
to the latest picture per body; `emit` true means accepted, not already sent.
Publication completion starts the next interval. Body removal/close cancels queued
state, and all state is revoked on replacement. The retained body map is bounded.
Invalid action output closes the connection without manufacturing a result.
The endpoint does not implement claims, moderation, inventory or world mutations.
A partial session is supplied below; a general CLI remains intentionally absent
until the server policies and complete action set are wired.

`node --test driver/test/client-endpoint*.test.mjs driver/test/client-limits.test.mjs`
checks limits, replay, 5,000-observation byte caps, coalescing and replacement, plus
all nine unchanged connection tests in a child process. The child uses an
explicit synthetic no-body session which can only return `unknown_body`.
This does not satisfy the client-body connection acceptance or claim any of
its six required suites; it isolates the transport contract for safe integration.

## Partial real-body wire session

`createWireSession({bridge, bodyId, name, owner, authorize})` from `session.mjs`
implements the endpoint factory API. It snapshots validated pseudonym metadata
(`owner: {player,data_class}`) and publishes schema-checked player/walk/36-stack/
vanilla-drop capabilities and observations. It accepts coordinate or owner-target `mc.goto`, owner `mc.follow`,
`mc.dig`, limited `mc.place`, `mc.stop`, and read-only `mc.query` for inventory, nearest_blocks and
entities. Leaf C below adds narrow pickup/container operations. Other actions and clear_path return unsupported.
This restricted operation set does NOT pass the required results suite, which
also expects moderated reply.

Owner movement accepts only the supplied owner pseudonym, never a raw name or
other pseudonym. The initial target must be loaded and visible; names are private
routing hints from authenticated observations. Immediately before submission and
on every task frame the bridge verifies the upstream `bot.players[name].entity`
lookup's UUID and entity ID against the linked owner. Target loss or rebinding
cancels/unwinds; no last-seen fallback or automatic retry is admitted. Goto only
reports success within the wire radius of a fresh fractional owner position; an
upstream success outside that radius is failed, never promoted to arrived.
Follow uses the adapter-owned continuous `GoalFollow` composite over the pinned
pathfinder/toolkit: it tracks the authenticated live owner entity on physics ticks
rather than a snapshot chase plus 500ms sleep. Completion still requires `time_up`
after the requested duration, released input and a fresh nearby same-floor owner.
The wire distance is not widened; real movement-suite evidence is recorded below.
The original hard deadline takes precedence, including cleanup time. Goto/follow
are gentle (no route digging/building). These identity/receipt checks do not add
server-side policy, moderated replies or the complete movement suite.

Mutations require `authorize(request, observation)` to return literal true;
missing/async/truthy policies fail closed, and known rejection codes are allowed.
This callback is a LAB integration seam, not server protection. A preflight
callback cannot enforce a walking route, prevent external changes during a task,
or replace actual cogent-guard callbacks. No production launcher is supplied.
The smoke's inline policy only restricts a disposable plot; it is explicitly NOT
proof of ownership/claims or a real protection-plugin integration.

The session reserves its task slot before observation/policy callbacks. Stop and
close cancel before waiting for executor release. The outer monotonic expiry is
clamped into the existing task port, so time spent before submission cannot buy
extra execution time. Quarantine/errors propagate to transport fencing.

Only fresh actual arrival can yield arrived. Dig needs a matching observed target,
4-block reach, ray visibility, an upstream observed_effect receipt and a fresh
session-tagged explicit air read. `bridge.inspectBlock` reads the selected cell
from Mineflayer and raycasts from the eye; absence from near/view never means air.
No action primitives are copied. Own inventory projection excludes armor/offhand
and container slots, and fails closed if no own inventory is observed. Supply
`controls: {guiOpen:true}` to the bridge observation context for the inventory
view; that is a client inventory-screen state, not fabricated items. The current
fullness/drop and container profile is documented under leaf C below.

Placement is deliberately limited to dirt, stone, cobblestone and obsidian; other items
return unsupported rather than guessing orientation, gravity or item/block aliases.
A fresh visible air target must be within both wire feet reach and upstream eye
reach, the body grounded and nonoverlapping, with a solid support. The bridge
uses the pinned upstream support selector; explicit face mismatches are refused.
This prevents the upstream act's approach/step-aside branches at submission. Success
requires observed_effect plus a fresh matching block, exactly one item consumed
across own inventory slots and unchanged actual position (within .05 blocks), not
just promise completion. This remains a LAB preflight, not continuous server-side
protection; external interference can still fail the action. State/query disclose only the
UUID-linked loaded owner pseudonym, never other raw player names/UUIDs.

With the same owned Paper setup and environment as the body proof:

```sh
CRAFTMAX_CLIENT_WIRE_SMOKE=yes COWORLD_DIR="$PWD/../coworld-minecraft" \
  node driver/spike/client-wire.mjs
```

Ten real-wire checks cover authenticated hello/player state; actual goto; dig plus
server/observer air and immutable replay over a replacement block; two real
inventory stacks plus independent RCON inventory read; stationary dirt placement
with three-view block/item delta, nonwalking refusals and immutable replay; owner goto, actual owner-walking follow, follow deadline/stop; stop/unwind with stable
server/observer position; and deadline/unwind. The token is generated in-process
and never printed or saved. Fixture RCON sets/reads the world but does not perform
the actions under test. This is NOT config.client.json conformance, guard proof or
the unchanged dual-adapter fetch-a-block example. Suite reporting is implemented separately below.

## Optional independent dig view

`secondView: observerBot` adds fresh, exact-cell/dimension confirmation by a
separate client after all existing local dig checks. Defaults and wire are
unchanged. See [contract and owned disposable probe](second-view.md). This is
only the dig subset of #131, not placement custody or full conformance.

## Checked-in suite report (reporting only)

From the repository root:

```sh
npm --prefix driver run conformance -- --config conformance/config.client.json --plan
```

This performs no network access or token reads. It prints the six selected required
suites and fifteen optional `SKIP <suite>: <reason>` lines, exactly matching
`driver/conformance/client-skips.json`. The same report prints before normal test
execution (omit `--plan`), not after inventing a success result. The client config
is deliberately a planned endpoint template: a general launcher, guard and player
fixtures are still missing. Do not point it at the reference adapter and count
that as client conformance. Environment endpoint overrides retain their existing
meaning; they do not select or change this suite policy.

The policy must classify every shipped suite once. Unknown/duplicate entries,
blank/multiline reasons, omitted suites, and skipping any required suite fail
before execution. To enable an optional suite, move it from `skip` to `run` in
the checked-in policy. Explicit `--suite` selection cannot override a skip;
it prints every remaining unselected suite and a `SUBSET RUN` warning. A subset
pass is never full client acceptance. New shipped suites require explicit policy
classification. Reference config still runs every shipped suite by default.

Verification: `node --test driver/test/client-suite-policy.test.mjs driver/test/conformance-runner.test.mjs`
checks report equality, required-suite fences, six-file dispatch with sentinel
tests (not game conformance), failure propagation and reference defaults. The
existing endpoint tests run the unchanged nine connection checks through this
runner with a synthetic no-body session; that is still transport-only evidence.
The optional aggregate `examples` skip does not waive the separate unchanged
fetch-a-block example acceptance below.

## Shared player inventory fixtures (partial #35)

With the owned Paper setup above, run:

```sh
CRAFTMAX_CLIENT_INVENTORY_SMOKE=yes COWORLD_DIR="$PWD/../coworld-minecraft" \
  node driver/spike/client-inventory.mjs
```

This query-only real-body endpoint exercises the same `setInventory`/`inventory`
helpers used by the blocks suite. It proves 36 distinct-count main/hotbar stacks,
all 36 full stacks, and nonselected deltas with an empty hand while 35 stacks remain.
Armor/offhand are real but excluded. Wire query and state are checked against
per-slot scalar RCON paths (no truncated whole-inventory text); a separate owner
observes the selected hand, which need not be inventory[0].
`node --test driver/test/client-inventory-fixture.test.mjs` covers layout validation,
fullness setup and negative controls for omitted/count-changed nonselected stacks
and agreement of wire/state with a wrong server inventory. Fullness-refusal cases
in the shared blocks suite now fill 36 player storage slots or one allay hand.

This is fixture proof only: no client fullness/drop enforcement or general claims. The reusable player lifecycle
fixture below now joins a real player; it is separate from the default reference
`fixture()`. Neither inventory proof alone nor a reference run is client conformance.

## Remaining completion contract

Two acceptance boxes in `docs/ideas/client-adapter.md` remain open; suite reporting is complete:

1. Complete general world-policy/instant-action integration and
   the conformance launcher. The pinned guard block proof below installs
   foreign-container restrictions; integrate the player fixture below with the
   shared suites, all-slot fullness, grounded routes, physical pickup and real protection callbacks.
   Run all six required suites against `conformance/config.client.json`.
2. Done: the checked-in suite policy prints fifteen optional skips with reasons.
   None of connection/results/movement/blocks/containers/reconnect may be skipped.
3. Execute one unchanged fetch-a-block example through BOTH adapter endpoints.

The reference suites currently assume owner-attributed synthetic container windows,
stationary remote pickup and a single hand stack in several cases. A player body's
normal windows/pickup/full inventory must get capability-correct fixtures and genuine
server protection proof, not fabricated inventory or weakened required assertions.

## Pinned server protection leaf (Part of #35)

Required invariant: actual server callbacks decide protection, never a client
heuristic or a successful local prediction. A denial returns `failed/interrupted`
with no changed evidence (the reference `BlockWorld` callback semantics), only
after executor release/unwind. It is not relabeled `not_in_claim`. Cached denials
remain denials after policy changes. Cleanup failure still quarantines permanently.

Suggested mechanism / shipped implementation: pass `{protection:'cogent-guard'}`
as the fourth argument of `createBodyBridge`. Each task subscribes to the pinned
guard's direct `messagestr` system refusals until completion. Known rules only,
anchored syntax, no sender, no player-chat/action-bar lines; raw details/names are
never copied onto the wire. A callback cancels immediately. Silence grants nothing:
dig/place additionally require an inbound `block_change` for the target and expected
state before success. Mineflayer's local `dig` writes predicted air before server
acceptance; neither that update nor upstream `observed_effect` suffices. Missing
confirmation spends the original deadline, not an executor-cleanup budget. A late
refusal can conservatively fail work, never authorize it. The target read/item-delta
checks still apply. Other server plugins are trusted in this disposable fixture;
this is not cryptographic authentication of a plugin message or a general guard API.

Reproduce from a clean upstream checkout at the existing pin, with dependencies
installed as above (Node22, Java21; no provider/model):

```sh
COWORLD_DIR="$PWD/../coworld-minecraft" bash driver/spike/client-guard.sh
node --test driver/test/client-guard.test.mjs driver/test/client-session.test.mjs
```

The shell harness builds the real upstream guard, creates an isolated disposable
Paper state, installs its separate jar and sets `cogents-open-containers:false`,
an explicit cogent/owner roster and dev-human identities. It always stops its own
server on exit; printed state retains logs. Ports default to33665/33675/33680 and
can be overridden together. It does not modify upstream tracked source or the host server servers.
RCON sets up/read-checks fixtures; real human `placeBlock` calls establish ownership
through actual `BlockPlaceEvent`s. The guard's own `/cogenttrust` grants owner access.

Four real authenticated-wire checks pass: owner-block denial with actual guard
receipt and unchanged server/observer block; owner trust permits a NEW dig while
the old denial replays unchanged; that trust still denies a neighbor's block;
freeze denies placement without block/item delta, then unfreeze permits a NEW
placement with an exact one-item delta. Each denial verifies internal cached
`protection_refused` (not merely a generic action failure); fresh guard audit rows
independently confirm `human-block`, `owner-permitted` and `frozen` handlers.

Scope: existing partial wire dig/place and refusal lifecycle only. This guard is
an anti-grief ownership/trust plugin, NOT the reference plot-claim policy. The
injected scope callback remains necessary and is not presented as server claims.
No container wire verbs, full player lifecycle, moderated replies, continuously
claim-clipped routes, full-inventory/drop policy, six-suite client conformance or
unchanged dual-adapter example is claimed. The strict container config is installed,
but real container callback/transfer proof belongs to the container leaf.

## Player lifecycle leaf B (Part of #35)

`createPlayerLifecycle` in `player.mjs` joins one Mineflayer actor through the
existing driver owner client. Pass connection options, `upstream` from
`loadUpstream`, an upstream-compatible `events` log, an authenticated out-of-band
`ownerUuid`, and a synchronous `authorize` policy. The returned `createSession`
can be passed directly to `startEndpoint`; `close()` releases and disposes the
actor. `bodyId` and `owner` are immutable HMAC identities with a process-local
random salt. They remain stable across adapter reconnects/resets in that process,
not across process restarts; no raw account/UUID is put on the wire. Username
matching is never owner authentication. Offline UUID links are only meaningful
inside this controlled fixture; they are not production authentication.

Wire-session ports, caches and observations are fresh after each reconnect.
The underlying pinned body/toolkit is attached once per Minecraft actor because
upstream `createBody` wraps the bot's methods; repeated attachment would stack
stale wrappers. Concurrent attachment, failed attachment and failed cleanup fence
the actor. A stale bridge cannot overwrite a newer session's observation context
or release its ownership. Death/end closes the lifecycle by default. The explicit
[survival orchestration](survival-skills.md) opt-in captures last-live inventory,
unwinds before native respawn and permits a fresh session; it never injects a
respawn command. There is no Minecraft rejoin, uncertain replay or persistent
identity store.

`createDisposablePlayerFixture({...options, disposable:true, reset})` additionally
exposes `reset()`: release the old session, await operator scene setup, then permit
a new session. This is not an advertised operation and adds no Minecraft authority.
`driver/conformance/player-fixture.mjs` composes it into the existing three-view
`c/o/r/e/body/data/initialState` fixture shape. Its `connect`, `disconnect`,
`reconnect`, `reset` and `close` own the corresponding sockets. Reset disconnects
the driver before changing position/inventory; it verifies an empty real player
inventory and ground position before reconnect. Existing `agree`, `serverPos`,
`setInventory` and `inventory` work unchanged. It does not replace the default
reference fixture or launch the six-suite runner yet.

Optional `reply({text,owner,signal})` is a trusted private moderation+delivery
service passed through the lifecycle to `createWireSession`. Only configured
sessions advertise `mc.reply`; other sessions retain unsupported. It must bind the
pseudonym to the authenticated owner, moderate before sending, honor the abort
signal immediately before dispatch, never fall back to public chat, and resolve
only after delivery I/O has unwound. It returns `{shown:text,moderation:'passed'}`
for an exact delivered line or `{code:'moderation_dropped'}`. Other answers never
become success. Delivery errors propagate to endpoint fencing. Replies do not
occupy or cancel the movement slot; close aborts and waits for their unwind,
including services that ignore cancellation. The monotonic original deadline wins
over slow policy/delivery. No model or general moderator is added by this seam.

Reproduce on the clean existing upstream pin, with driver/upstream npm dependencies
installed as above:

```sh
COWORLD_DIR="$PWD/../coworld-minecraft" bash driver/spike/client-player.sh
node --test driver/test/client-body-lifecycle.test.mjs driver/test/client-player.test.mjs driver/test/client-session.test.mjs
```

The shell owns an isolated Paper world and ports34665/34675/34680 (override all
three if needed), installs the pinned guard with foreign containers disabled,
and always stops its server. Four real checks cover private player identity;
reset/empty36 inventory and connection-scoped reused IDs; actual movement
cancel/unwind, stable position and fresh reconnect; and instant private reply
while moving plus rejection. The reply proof deliberately allows one recorded
line, uses trusted targeted `tellraw` as the pinned upstream's RCON chat transport
does for unsigned offline clients, and waits for the owner's actual packet. RCON
is only scene arrangement/independent reads for movement/inventory; it does not
perform the body tasks. This closed-vocabulary fixture is NOT general moderation,
server claims, container policy, six-suite client conformance or the unchanged
dual-adapter example. Both rollup acceptance boxes remain open.

## Fullness, drops and containers leaf C (Part of #35)

`COWORLD_DIR=../coworld-minecraft bash driver/spike/client-items.sh` owns isolated
Paper ports35665/35675/35680 and installs the clean pinned guard separately.
RCON arranges and reads fixtures; only the pinned body performs tested actions.
The player fixture and existing all36 scalar-slot assertions are reused.

The narrow wire profile now admits `mc.pickup`, `mc.view_container`, `mc.take`
and `mc.store`. All share the task slot, original deadline, stop/unwind and
connection replay fences. Single chest/barrel/shulker windows must be within two
blocks and visible/grounded; double chests are refused before opening. The actual
populated transfer window is revalidated before upstream receives it: size27,
plain supported stacks, live target and policy. A single-to-double or component
transition between preflight and transfer refuses before any click. All window
contents come from actual Mineflayer windows, never logs or stash memory. Transfers
need equal opposite real-window/player inventory deltas with no other item delta
or walking. Partial requests are bounded by all36 player slots, material stack
limits and container room. The pinned store primitive handles one matching player
stack per request; the wire reports only that partial count. Plain dirt, stone,
cobblestone and snowballs are supported; component-bearing transfers, other
materials and double chests remain unsupported, not silently normalized.

Bare-hand dirt admission requires room in all36 slots; stone/cobblestone/netherrack
have no vanilla bare-hand drop and need no room. Unknown drop/tool profiles are
unsupported. A successful dig verifies exact inventory plus nearby ground-item
conservation; it never mints a held stack from a block name. Physical pickup walks
through the upstream act, requires actual inbound collect counts plus exact own
inventory gain, and reports the actual selected hand (not inventory[0]). Only a
homogeneous visible loaded drop set entirely within the initial radius eight is admitted;
eye-to-item raycasts reject occluded drops, including during task validation;
unknown/expanding sets are unsupported. The injected LAB policy checks selected
initial drops, not a production continuously claim-clipped route. All pathfinder
movement disables terrain digging, scaffolding, towers and door opening.

A denied native open otherwise leaves Mineflayer waiting forever for windowOpen.
The bridge wraps the original openBlock, removes only that call's newly installed
waiters on cancellation and rejects the wait without emitting a fake game event.
A real guard refusal can safely unwind/reuse the actor; an unconfirmed open
cancelled by stop/deadline/disconnect quarantines it because a late server window
cannot be correlated safely. Restart/dispose that actor, never race new work.

The proof covers full36 dirt refusal, actual bare-hand stone with no drop,
physical pickup, and each of chest/barrel/shulker with server guard denial,
owner trust, real view/take/store, conservation and immutable replay. It also
tests an occluded pickup and real second-window double/component transitions
for take/store with zero click packets and unchanged item counts. Guard audit
flush is asynchronous; the fixture waits for real human-block/container callbacks.
This is a narrow leaf proof, NOT the six required config.client.json suites,
general claims/moderation, all container callbacks, or the unchanged dual-adapter
example. Both rollup acceptance boxes remained open at leaf C.

## Shared conformance and portable fetch program (leaf D WIP)

Install the pinned upstream checkout and its bot dependencies as above, then run:

```sh
COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh
COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh --example
# Regression checks of changed shared scenarios on the reference adapter:
COWORLD_DIR=../coworld-minecraft bash driver/spike/client-conformance.sh --reference --suite blocks --suite results --suite movement --suite reconnect
```

The launcher owns a disposable Paper world with the separately installed pinned
server guard, preserves the real logs and exit code, and tears down its server.
Default ports are 37665/37675/37680; override all three together if needed. JVM
processor pools are bounded to four by default (`CRAFTMAX_TEST_CPUS` overrides).
Run physical harnesses serially on a shared worker to avoid native-thread limits.
Client fixtures require explicit disposable opt-in and publish their actual
Mineflayer endpoint; inherited reference endpoints cannot substitute for them.

`driver/examples/fetch-a-block.mjs` is one wire-only program, executed without
per-adapter edits by `--example`. Give it an existing ground-level dirt source,
an empty supported destination, and an empty inventory. It approaches ground
coordinates, breaks the dirt, queries real inventory, physically picks up a drop
only if needed, and places at the destination. It uses no adapter identity branch,
RCON, provider or model. The harness independently asserts source air,
destination dirt and empty storage through wire, owner packets and RCON. This is
a new portable fetch program; the older airborne `move-block.mjs` stays unchanged
and is not relabelled as working on a walking player.

The shared blocks scenarios now explicitly verify vanilla ground-drop counts
before physical pickup, rather than requiring a fabricated held item. Dig and
place still assert no movement; pickup and its return walk are separate real
wire actions. Walking arrival scenarios use ground targets with the same radius
assertions as flying scenarios. Inbound replacement of a running dig target
latches refusal before the original dig can destroy the replacement. Blocked goto
retains its wire task slot through the original deadline, emits a three-second
no-progress event, and does not resubmit an uncertain task. This does not supply
the unsupported container/component/protection profiles described above.

Current evidence and remaining acceptance: `docs/ideas/client-adapter.md` and
`docs/evidence/client-adapter/`. A passing example is not six-suite acceptance.

## Block truth (offline slice)

`mc.dig` and `mc.place` always require raw inbound target block confirmation,
including when `protection` is unset. Mineflayer's predicted air and a settled
body receipt are not evidence. A corrective non-air target update after an
optimistic dig yields `failed/interrupted`; silence stays pending to the original
deadline. Guard message parsing remains opt-in. This is a single-client server
packet check, not an independent observer or audit proof.

Admission checks eye-to-target-centre distance (4.5 blocks) and collision-shape
line of sight; glass occludes. Placement also requires the pinned support's
actual face to be the first raycast hit within reach. The four-block feet limit
and existing inventory, policy and stationary checks remain in force.

Optional `mc.state.data.evidence` reports `blocks_placed` (confirmed body task
placements), `placed_blocks_present` and `last_placement` (`dimension`, `pos`,
`block`, initially null). The body-local ledger survives wire reconnects, retains
up to 4096 distinct dimension/cell entries and counts each present cell once.
Every report re-reads loaded cells only in their recorded dimension; unloaded,
evicted or other-dimension cells contribute zero, never stale cross-world truth.
The cumulative count and last placement are history, not current presence or
modification authority. The ledger is not persisted across actor recreation.

`npm --prefix driver ci` then `npm --prefix client-adapter test` runs the offline
slice using the real Prismarine collision-shape raycaster and injected inbound
protocol/body events. The existing driver-unit CI job runs it without a new heavy
job. It proves corrective dig failure, glass refusal, support-face reach, removal,
unload and dimension handling through schema-validated wire results/state. It is
not a physical server rejection test, six-suite client qualification, observer
second-view proof, or live-model evidence. Independent observer item 2 remains
out of scope.

## Optional survival profile (partial)

`createPlayerLifecycle({ ..., survivalOps: ['mc.eat'] })` opts in to safe hotbar
food consumption through the pinned body. Defaults advertise no survival ops.
`mc.torch` is independently opt-in and composes a native-fenced pinned placement
with actual target/inventory evidence. `mc.sleep` is independently opt-in for
already-reached owned overworld beds, with native sleep/wake evidence and full
wake cleanup on Stop/deadline/revocation. `mc.explore` independently composes
bounded gentle goto legs with swept native physics/packet claim fences and
ordinary perception only. `mc.harvest` independently composes visible ripe-crop
breaks with empty inventory/hand, stationary native fencing and upstream crop
custody checks. It never grants hidden travel, transfer, pickup or replant authority;
actual native counts are separate from replanting (`replanted:0`). See
`docs/survival-body-ops.md` and `driver/spike/client-harvest.mjs`.
`mc.till_sow` separately opts in to one stationary visible soil cell, hotbar
hoe/seed only, native soil/crop plus seed-loss evidence and no hidden clearing,
travel or inventory transfer. Physical proof: `driver/spike/client-till-sow.mjs`.
`mc.attack` independently composes stationary bare-hand
hostile-only hits, with final native LOS/identity/claim fences and actual own
damage/death evidence, never PVP pursuit or implicit loot pickup. Armed combat,
custom consumable components and smelting remain unsupported. `mc.craft` independently
opts in to plain carried-material 2x2 inventory recipes, with native cursor/grid
reconciliation and actual material/output custody; no table, solver, gathering
or hidden equipment authority. Physical proof: `driver/spike/client-craft.mjs`. Evidence requires inbound native inventory
consumption and physiology, not local prediction or a settled receipt. Policy is
rechecked at native boundaries and throughout the bite; Stop releases use and
waits for actual unwind. See `docs/survival-body-ops.md` for bounds and owned
physical proof. This is not completion of the full survival profile.

### Optional merchant trading

`survivalOps: ['mc.trade']` advertises schema-validated `mc.trade` only when the
native bridge is enabled. `{mode:'list'}` returns the nearest reached visible
villager's actual offers (`index`, effective `give`, `get`, `remaining`). To buy,
send `{mode:'buy',index,times:1,expected:offer}` with the entire observed offer.
Changed terms/sold-out offers refuse; there is no best-price search or navigation.
Success includes an exact synchronized whole-inventory `delta`, not just the
native receipt. Plain bounded stacks, empty hand/cursor/offhand/armor/crafting
slots, ground support and five spare inventory slots are required. Components,
wandering traders, repeated purchases and hidden world/equipment work are unsupported.
Policy, reach, LOS and actor/merchant identity are checked again at every native
effect. Interrupted native trades retire the actor permanently (including motion
and late clicks); an endpoint disconnect is not permission to reuse it. Paper
capabilities and claim rules are unchanged.

Owned disposable proof (clean pinned upstream checkout and Node22+ required):
`COWORLD_DIR=/absolute/upstream bash driver/spike/client-trade.sh`.
Repeat with `--fault=policy`, `--fault=stop`, `--fault=deadline` and `--fault=offer`
for real post-input-autofill interruption tests. Unit/schema/MCP tests run through
`npm --prefix driver test`. See `docs/evidence/client-adapter/merchant-proof.md`.

### Optional gate and portal input

`survivalOps: ['mc.interact','mc.ignite']` independently enables two strict,
stationary native player capabilities (neither is a generic use-item operation):

- `mc.interact {x,y,z,open}` sets an ordinary wooden/nether fence gate. Require an
  empty selected hand and crafting/offhand slots, visible four-block reach and
  native line of sight. Already-matching state returns `changed:0` without input;
  otherwise `changed:1` requires an actual inbound gate state. Opening may reverse
  vanilla gate facing along the same axis. No door, trapdoor, chest or navigation.
- `mc.place` admits carried obsidian alongside dirt/stone/cobblestone using the
  existing support, reach, policy and exact one-item consumption checks.
- `mc.ignite {x,y,z,axis:'x'|'z'}` lights only an overworld 2-wide, 3-high interior
  portal. Coordinates select its bottom minimum-coordinate interior cell. All ten
  non-corner frame cells must be obsidian, all six interior cells air. Use a plain
  hotbar flint-and-steel with at least two durability remaining; no main-inventory
  clicks, arbitrary fire, navigation or portal traversal. Success requires six
  inbound portal cells of the requested axis and exactly one native tool damage.

Required invariant: policy covers the actor, gate or entire frame/interior through
native send; Stop/deadline/disconnect and synchronous callback changes revoke
input. No additional effect is admitted after the one packet. Sent uncertainty or
an interrupted pending native continuation permanently retires the actor, including
late packets and physics, rather than making it reusable after a timeout race.
Normal release preserves resting gravity (zeroing vertical velocity creates an
artificial airborne tick). Paper claim rules and advertised operations are unchanged.
The injected policy and pinned anti-grief guard are not production plot claims.

Suggested mechanism / disposable proof:
`COWORLD_DIR=/absolute/upstream bash driver/spike/client-interact.sh` owns ports
45665/45675/45680, preserves raw logs and cleans up its Paper server. RCON only
arranges/reads fixtures; gate input, frame placement and ignition are native wire
acts. `driver/test/client-survival-interact.test.mjs` covers packet/physics/policy,
metadata and pending-continuation faults; `client-session.test.mjs` covers obsidian
admission and unchanged placement semantics. This leaf is not six-suite player
qualification, generic portal sizes, or production safety acceptance.
