# Fabric server adapter (full-contract parity / FB-3)

Build independently from Paper:

    export JAVA_HOME="$(demo/jdk.sh --major 25 home)"
    (cd adapter/fabric && ./gradlew --no-daemon check test jar)

Pinned toolchain: Minecraft 26.4, Fabric Loader 0.20.1, Fabric API
0.169.3+26.4, non-remapping Loom 1.19.7, Gradle 9.8.0, Java 25.
Loom 1.19.7 requires Gradle >=9.8. The included core-lib build emits Java 21
bytecode from the existing core/wire sources. The distributable is
build/libs/craftmax-fabric-adapter.jar, with private relocated WebSocket,
schema-validator, Jackson, SnakeYAML and their additional private dependencies.
Fabric API and Loader are host dependencies, not bundled copies.
The wrapper launcher and distribution are pinned to Gradle 9.8.0. The bootstrap
accepts only a matching JDK with a usable javac, not a runtime-only Java install.

Install that jar and Fabric API on a dedicated Fabric 26.4 server. The mod is
server-only: vanilla 26.4 clients need no mods, packets or resource packs.
Configuration is config/craftmax/adapter.properties. Before starting, provision
a private token file (mode 0600), with token-file pointing to it. Defaults bind
only 127.0.0.1:25680. Transport/auth values match the shared endpoint: ws/wss/tls,
token/mtls. TLS paths use tls.key-store, tls.password-file and tls.trust-store.
Never expose an offline-mode disposable development server publicly.

`mc.spawn_entity` is advertised only in creative-sandbox. It accepts the passive
animal allowlist, count 1..8 and integer coordinates at a free grounded cell
inside native protection/claim policy and within 64 horizontal / 32 vertical
blocks of the helper. Receipts retain admitted entity IDs and positions; a partial
admission is not proof that every requested animal spawned. Product skill
`spawn_entity` routes through the native Minecraft catalog; retired Flightdeck JS
orchestration is not restored.

`mc.claim_subzone` coordinates multiple owned helpers with disjoint named inclusive
AABBs. It fences sibling mutations, not players/other owners, and never grants
claim permission. Limits: 16 zones/body, 96 cells/axis, 32768 cells/zone.
Use `{name,min:{x,y,z},max:{x,y,z}}` or `{name,release:true}`; same-box retries
are idempotent, duplicate names/overlap return `subzone_conflict`. Reservations
release on terminal area build, Stop, disconnect or body loss. Block writers also
leave a conservative one-cell shell around sibling zones to avoid immediate native
attachment updates across a boundary; leave space between concurrent parcels.
Container transfers check both double-chest halves, including after callbacks.
These soft reservations do not isolate arbitrary world simulation (redstone,
fluids, gravity or player changes). See wire.md.

Claims are OFF by default (`enforce-claims=false`): helpers may work throughout
the loaded world without `/helper claim`, subject to native world bounds, border,
protection callbacks and any registered host claim policy. Only explicit
`enforce-claims=true` enables the reference plot restriction. In that mode,
/helper claim creates a non-overlapping 16x16 full-height reference plot centered
on the player; repeating the exact claim is idempotent and never moves it.
An explicit `profile=creative-sandbox` instead defaults to a 128x128 plot
(`claim-radius=64` blocks per side of the anchor). Only that profile accepts a
`claim-radius` override (integer 8..4096); conformance, multiplayer and unset
profiles retain radius 8 regardless of the override. The radius is host policy,
not persisted authority: returning to conformance immediately restores 16x16
bounds for saved anchors. Selection clipping, roaming and overlap checks use
the same radius; full world height and native protections are unchanged.
The loopback demo forwards `CRAFTMAX_CLAIM_RADIUS` (default 64) and keeps its
existing `enforce-claims=false` policy, so nearby loaded-world work is unfenced.
Large clears still use bounded area batches and normal reach/navigation checks.
The disposable fixture may opt into `demo-overlapping-claims=true` for its
two-owner opening scene; this is false by default and is not an exclusive
production claim policy. With enforcement enabled, online movement has a 16-block roam margin; block and
container mutations remain restricted to the plot itself.
/helper spawn [name] [allay|golem] creates one helper per owner by default. Set
`max-helpers-per-owner=2` (or any positive integer) in adapter.properties before
startup to raise the per-owner cap, shared across allays and golems. Invalid caps
fail startup closed. Persisted unloaded/missing helpers count toward the cap;
lowering it never deletes existing helpers. `dismiss [name]` removes a helper;
the name is required when the owner has several. One owner's helper names are
distinct: a bare spawn takes the first unused approved name and a duplicate is
refused. Staff `kill`/`release <name>` act on every helper with that name. The demo launcher forwards
`CRAFTMAX_MAX_HELPERS_PER_OWNER` to this property (default 1 for the conformance
fixture, 8 for `scripts/demo-coglet.sh` / the creative-sandbox profile; an explicit
value such as `=1` always wins).
/helper status and help describe availability. Administrative open/class/
kill/release/hud require native gamemaster permission. Minor is the persisted default
data class. Allay vanilla AI, interaction/duplication and pickup are fenced only
for tagged CraftMax helpers; wild Allays remain vanilla. Tagged bodies enforce
[AI] names and hold one stack. Away work is off by default; see the opt-in policy below.

Replies are private owner system messages through the shared deterministic demo
moderator. This hook is mandatory but is not a production classifier. Claims,
kill state, player data classes and opening policy persist under config/craftmax.
Restored claims require explicit integer coordinates; malformed snapshots fail closed.
Dismiss also retires unloaded/missing helpers; later-loaded tagged orphan Allays are
discarded, so an interrupted spawn cannot permanently occupy the owner's slot.
Late orphan removals wait until end-of-tick, outside native entity tracking traversal,
and recheck record ownership, tags and removal state; unload drops pending candidates.
Recovery is explicit: `/helper dismiss <name>` retires missing or unloaded records
before replacement. Startup never guesses that an unseen UUID is lost: its chunk
may simply be unloaded. The spawn refusal explains the recovery command.
An unreadable safety snapshot or failed audit locks/refuses work rather than
silently unlocking. actions.jsonl records terminal receipts.

Native access also checks owner-attributed ServerLevel.mayInteract (including
vanilla spawn protection), including the placement support and post-callback
rechecks. Fabric callbacks do not replace vanilla authorization.
Native break operations invoke Fabric's owner-attributed BEFORE break veto;
placement invokes the block-use veto at the supporting face; container view and
transfers invoke block-use before disclosure or mutation. A non-PASS use result
fails closed. Native locks and canOpen also apply. Callback custody, block/hand
and container snapshots are rechecked before effects. Passive ground falling and
private replies also retain the originating socket, registered body identity and
monotonic cancellation generation across host callbacks; kill/release or rollout
exclusion/restoration cannot renew a pending effect's authority. Double chests authorize
both halves (claim, locks, obstruction and native use veto), with reach and
visibility checked at the addressed half,
with stable vanilla slot ordering and post-callback topology/content fencing.
Spectator/adventure owners cannot authorize native block or container work;
this MVP conservatively requires Survival or Creative mode.
Unresolved loot tables are refused before slot reads (which would generate loot).
All half-claim callbacks finish before the callback-free native lock/loot pass;
later-half policy changes cannot bypass an earlier half's final native checks.
Containers with stacks above the wire's 64-item cap are refused without disclosure;
stores never grow a slot above 64. Native chest obstruction includes sitting cats.
Other protection mods must subscribe to these standard Fabric events or the
FabricContainerEvents veto phases; the adapter cannot emulate every mod's custom mixins.

## Creative sandbox and Face projection

`creative-helper=true` advertises `capabilities.creative=true`: block placement
uses valid non-air block IDs without consuming stock or requiring solid support,
and digging completes on the next task tick. Creative clearing/replacement includes
block entities; air and negative-hardness blocks remain refused for digging. Native
protections and callback custody still apply. Survival inventory/timing remains the default.
`mc.place state` accepts native block property suffixes (`[facing=north,half=top]`)
or matching full IDs (`minecraft:oak_stairs[facing=north]`), up to 512 characters.
Unknown/duplicate properties, invalid values, mismatched IDs and NBT fail with
`bad_args`; no command or block-entity data is accepted. Explicit properties
override neighbor-derived defaults; this is single-cell placement, so door halves
and bed parts must be placed separately.
`require-owner-online=false` removes the online/away-budget work gate; it does not
fabricate a native protection actor after a cold offline start, bypass kill/opening/
transport policy, or deliver replies to absent owners.

Staff may project volatile status with
`/helper hud <bodyId> [--mood idle|listening|thinking|revising|working|snag|done] <text>`,
or clear it with `clear`. External Face status wins over action status, then idle.
The owner receives full text in the ActionBar and a private, non-persistent,
Unicode-safe head TextDisplay (at eye +1.25, at most 28 code points/two lines).
Automatic action bubbles remain for up to 20 ticks after work ends so short gaps
between operations reuse the display; sustained idle hides it. Explicit Face status,
Stop, disconnect and privacy teardown do not wait for this grace window.
Listening faces nearby owner eyes; thinking/revising bounce
and spin only while idle, around a fixed collision-safe anchor. Active tasks never
share cosmetic motion. Stop, disconnect, absence and retirement clear the projection.
Display entities do not obstruct placement; real bodies still do.

## Conformance remediation

`jar` also builds `build/libs/craftmax-fabric-protection-fixture.jar`. Install it
only on disposable conformance servers alongside the adapter and Fabric API.
It provides operator-only `cmprotect <mode|status>` and genuinely registers
pre-commit `FabricContainerEvents.OPEN`, `TRANSFER`, and `PICKUP` listeners.
These are explicit owner-attributed adapter transfer callbacks, not invented
vanilla player menu clicks. Other host mods can subscribe too. Each container
half is authorized; every callback is followed by live topology/content/hand,
owner, transport, kill and deadline validation. Equal native tile replacement
is accepted only with equal snapshots, and the commit resolves the live tile
again rather than writing detached inventory. The fixture is never shaded into
the production adapter jar.

`mc.pickup` selects actual visible, claim-contained drops within radius eight,
requires the helper itself inside the strict mutation claim (not its roam margin),
respects native pickup delay and target ownership, preserves item components,
fills at most the helper's one stack, and commits only after pickup callbacks
and revalidation. Vanilla collection stays disabled. Tagged Allays use exact
equipment equality so count-only changes reach ordinary tracking clients.
Drop position, world, target, delay and components are rechecked after all host
callbacks; one candidate's callback cannot authorize a moved earlier candidate.
Fully consumed drops receive an empty native stack; vanilla discards them on its
next tick, so synchronous unload listeners cannot interrupt the multi-drop commit.
The fixture's replacement-position receipt is asserted with
`fixtures.container_protection.replacement_position=true` in the Fabric config.
Callback order is addressed-half first, independently of vanilla inventory order.

Indexed helper chunks are persisted and restored using separately owned,
transient chunk tickets, not global force-load flags. Tickets expire after a
crash and are removed on shutdown. Restoration requires an online same-world
owner and current kill/opening eligibility; an offline unload does not renew it.
Offline work has separate capped retention. Owner-only clicks, stick box selection,
claim clipping and one-shot instruction consumption use genuine server input.
Reconnect, kill, opening, world change and owner absence clear selection.
Player world changes clear synchronously through AFTER_PLAYER_CHANGE_LEVEL, so
leaving and returning within one tick cannot retain a region. Spawn publishes
one authoritative body before native insertion; synchronous ENTITY_LOAD adoption
must not replace its runner or announce it twice.
After task/protection and state-snapshot age-policy callbacks, publication and
chunk persistence recheck current body/roster custody; dismissed helpers cannot
emit stale state or resurrect. Region clipping includes the native maximum Y.

The FB-4 owner bridge opts into `minecraft.end_client_ticks`: primary and secondary
owners use the same configured factory with normal Mineflayer physics. It frames
movement with actual tick-end packets and encodes generic entity-use as native
point-use for currently tracked targets. ViaBackwards 26.1 intentionally drops
old generic INTERACT (vanilla clients also send INTERACT_AT); Mineflayer does not.
The bridge changes only input encoding, never observation caches or server reach,
claim or protection checks. The default Paper owner path remains unchanged.
The demo moderator includes the shared reference `badword` refusal control,
alongside its existing deny words and link filter, for both owner classes.
Transport close cancels work before sending a private resting notice only to
online owners of visible helpers; stale close callbacks do not affect replacements.
Administrative class/opening commands accept online names or canonical UUIDs;
RCON returns only after server-thread execution and response publication.

Required invariant: every unchanged assertion in the thirteen Allay suites must
pass on the real packaged Fabric fixture. Unit tests and successful startup do
not establish that acceptance. Suggested mechanism: use FB-4's pinned
`demo/fabric-server.sh` and config, installing both built Fabric jars and setting
`demo-overlapping-claims=true` only in that disposable fixture. Do not skip suites
or advertise capabilities that are absent.
The deadline test compares the exact floor cell of independently read native
XYZ with wire XYZ, then checks client agreement, stationarity and task-slot reuse;
a floored unit cube is not contained by a radius-1.5 sphere.

All endpoint work marshals through MinecraftServer.execute. A small shared
Endpoint.connected(session) query exposes transport custody without duplicating
wire logic: replacing/closing a socket invalidates old native work even before
the queued lifecycle callback cancels it. Reconnect never resubmits work. Per-body
state publication reuses core StateCadence and the endpoint's advertised limit.
Stop respects kill/opening/safety latches; only the owner-away gate permits Stop.
Repeated opening/kill policy commands publish lifecycle events only on eligibility
transitions. Owner-only `/msg`, `/tell` and `/w` helper whispers are intercepted
before vanilla player-target resolution and fenced to the originating connection;
unrelated player commands remain vanilla. Replies to absent owners refuse with
`no_owner_online` without bypassing kill or opening policy.
An occluded owner stays online in state, but their position is omitted until visible.
Offline/other-dimension owners receive status only, with empty world observations.
Pointing uses the current eye/view ray, collision shapes and no fluids.

Verification includes native Minecraft item/block/container types on mocked
server ports (claims, native use/break vetoes, callback snapshot fences, conservation,
thread guard, pending-work disconnect, persisted kill), commands, persisted state,
JDK selection/platform URLs, and shaded-jar-only schema loading/packaging checks.
Native unit item stacks need VanillaRegistries.createWorldLookup and
BuiltInRegistries.DATA_COMPONENT_INITIALIZERS.build(lookup), applying each pending
component set after Bootstrap (see NativePortTest).
A disposable real dedicated server was also booted with the packaged jar, completed
an authenticated hello and audited an unknown-body refusal; console kill persisted
and clean shutdown exited zero. This is startup/transport proof, not physical
Allay/client conformance. The full disposable fixture and 26.4 owner connectivity
are FB-4; do not label unit/mock or startup evidence as that conformance gate.

## Host integration

External server mods may call FabricHostIntegration.register(CraftmaxHostSpi)
during their server initializer, before SERVER_STARTED. Alternatively implement
FabricHostProvider and list its fully qualified implementation class in
META-INF/services/com.softmax.craftmax.adapter.fabric.FabricHostProvider.
Declare a dependency on the craftmax mod so its API is available; do not bundle
another copy of its core classes. Programmatic registration wins over discovery.
Duplicate registration, multiple discovered providers and registration after
startup fail closed. The bundle replaces all five hooks; null hooks use core's
conservative defaults, not the demo defaults. With no provider the reference
claims, deterministic moderator and persisted minor/adult classes remain active.

ClaimPolicy and AgeClassProvider receive the authenticated owner's UUID string;
claim world IDs are dimension identifiers such as minecraft:overworld. Moderator
is used for private replies, menu text and NPC speech. Unknown age classes become
minor; policy exceptions deny claims/drop text. KillSwitchListener runs only after
the latch is persisted and affected tasks cancelled. Listener failure is reported
without undoing the latch. CraftmaxFabric.handoff(helper, source, target) invokes
MeshBridge only on the server thread for an eligible idle body. It never retries,
spawns a destination or deletes the source. The host must implement mesh custody.
Automatic border crossing is not implied and handoff is not advertised as a wire act.

## Golems, villagers and menus

Golems use a persistent half-scale vanilla IronGolem as the authoritative body,
with six vanilla quartz BlockDisplay parts. A display spawn failure leaves the
scaled IronGolem visible. Displays are disposable, recovered without duplication,
and removed on dismissal/unload/shutdown; tracking callbacks defer rig disposal
until end-of-tick. Movement uses bounded supported cardinal routes and swept
collision/claim checks, never a flying shortcut or unattended native AI path.
Arrival checks include supported points where the requested sphere intersects a
cell corner, not just cell centers; an elevated goal never causes an air snap.

Golems advertise nine cargo stacks: vanilla main-hand equipment plus eight
component-preserving reserve slots in the persistent Fabric attachment
craftmax:golem_reserve. Attachment registration runs during mod initialization,
before entity NBT loads. Native save/restart and helper re-adoption retain all
slots; host-owned mesh custody must carry both vanilla equipment and Fabric
attachments with the entity, not just the wire inventory summary. CraftMax does
not provide automatic mesh replication. Allays still have exactly one slot.
Queries/state report every occupied stack; store/place select the requested
material from reserves without replacing unrelated equipment. Transfers move at
most 64 items, merge only identical native components, and fence the entire cargo
and container after protection callbacks. Digging uses free reserve capacity.
Snapshot and attachment values are detached; no process-local cargo cache can
override a reloaded entity.

Staff can enroll NPCs with /villager spawn <name> <x> <y> <z> [mobile] and remove
loaded enrolled NPCs with /villager clear. Tagged native villagers persist normally.
Their default bounds are x/z -32..32, y 48..96; configure villagers.min-x/min-y/
min-z/max-x/max-y/max-z before starting (maximum extents 128/64/128). Legacy
stationary NPCs refuse villager.move; mobile NPCs use the same ground router.
villager.look resolves nearby enrolled bodies and authenticated player IDs.
No client mod is required. Ordinary villagers retain vanilla behavior.
Staff may set an online player's opaque quest context with
/villager quest <player-name> <JSON object>. Snapshots are limited to 8192
characters, 32 top-level keys and depth 16, and are removed on quit/clear.
Nested values are passed in villager.clicked without exposing a runtime quest-write
act; every event gets a detached snapshot. Invalid replacements leave the prior
context unchanged.

Right-clicks suppress vanilla trades/item interactions and emit villager.clicked
for the main hand only. Responses must match the villager, player, single-use
click token and originating connection identity. Expiration uses System.nanoTime,
not wall-clock time. Configure villagers.window-ms (100..30000, default 3000),
villagers.speech-radius (1..32, default 16), and villagers.scripted-line. Expired
unanswered clicks use moderated scripted fallback; reconnection cannot answer old
clicks. Quit/kill removes outstanding authority. Local speech always uses minor
moderation, even if every current listener is adult. All NPC actions are audited.

menu.open renders a vanilla 27-slot chest UI with adapter-owned Stop at slot 26.
Choices bind to inventory identity, body, owner and transport session, not client
item data. Drag/shift/number-key/drop and bottom-inventory mutations are inert.
Choices emit menu.chosen once; a stale socket disables job choices while the local
Stop button remains effective. Kill and rollout exclusion permanently invalidate
old choices, even after release/reopening. A replacement runtime connection closes
all old views; socket loss alone retains local Stop. A wire mc.stop closes that
body's old menu.

## Away and optional acts

/helper away on|off persists consent. away.max-seconds defaults to 300 (maximum
86400) and away.max-actions to 100 (maximum 10000). Budgets use a monotonic clock;
toggle/reconnect cannot replenish an offline episode. Only owner return does.
An in-flight final admitted action may finish, but elapsed time still fences its
commit. Offline construction after restart refuses until the owner returns: no
protection actor is invented. Retained native owner attribution still passes all
claim, native protection and callback snapshot checks. Adapter-private expiring
chunk tickets retain eligible work, and are released on cap/kill/shutdown.

Set optional-survival-acts=true to advertise the survival ports, including
mc.vein_mine. Vein mining performs sequential native timed digs through the
ordinary protection, cargo and callback fences. It uses 26-neighbour connectivity,
a Chebyshev radius of at most 8 and a maximum of 64 blocks. It never loads chunks,
reads hidden material or navigates to remote ore: every selected cell must pass
the current body reach/visibility checks. This is bounded local mining, not
unlimited automatic excavation. Default survival acts remain disabled.

Set optional-area-acts=true to advertise mc.collect, mc.clear_area, mc.fill_area
and mc.blueprint. The default is false and unadvertised acts are refused. These
use shared core AreaWork and the same protected Fabric block primitives, inventory,
96-cell bounds and task slot; no bulk writer bypasses callbacks or deadlines.

The independent build also emits build/libs/craftmax-fabric-protection-fixture.jar.
Install it only on disposable conformance servers alongside the adapter. Its
operator-only /cmprotect modes are off/status, open-deny/click-deny,
open-replace/click-replace, open-replace-other/click-replace-other, mutate, kill
and slow. It subscribes to real container OPEN/TRANSFER veto phases and is never
bundled into the production jar. FB-4 owns the complete client conformance run.
