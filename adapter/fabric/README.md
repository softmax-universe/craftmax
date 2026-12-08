# Fabric server adapter (Allay v1 / FB-2)

Build independently from Paper:

    export JAVA_HOME="$(demo/jdk.sh --major 25 home)"
    (cd adapter/fabric && ./gradlew --no-daemon check test jar)

Pinned toolchain: Minecraft 26.3, Fabric Loader 0.20.1, Fabric API
0.169.0+26.3, non-remapping Loom 1.19.7, Gradle 9.8.0, Java 25.
Loom 1.19.7 requires Gradle >=9.8. The included core-lib build emits Java 21
bytecode from the existing core/wire sources. The distributable is
build/libs/craftmax-fabric-adapter.jar, with private relocated WebSocket,
schema-validator, Jackson, SnakeYAML and their additional private dependencies.
Fabric API and Loader are host dependencies, not bundled copies.
The wrapper launcher and distribution are pinned to Gradle 9.8.0. The bootstrap
accepts only a matching JDK with a usable javac, not a runtime-only Java install.

Install that jar and Fabric API on a dedicated Fabric 26.3 server. The mod is
server-only: vanilla 26.3 clients need no mods, packets or resource packs.
Configuration is config/craftmax/adapter.properties. Before starting, provision
a private token file (mode 0600), with token-file pointing to it. Defaults bind
only 127.0.0.1:25680. Transport/auth values match the shared endpoint: ws/wss/tls,
token/mtls. TLS paths use tls.key-store, tls.password-file and tls.trust-store.
Never expose an offline-mode disposable development server publicly.

/helper claim creates a non-overlapping 32x32 full-height reference plot centered
on the player. /helper spawn <name> creates one Allay per owner; dismiss removes
it. /helper status and help describe availability. Administrative open/class/
kill/release require native gamemaster permission. Minor is the persisted default
data class. Allay vanilla AI, interaction/duplication and pickup are fenced only
for tagged CraftMax helpers; wild Allays remain vanilla. Tagged bodies enforce
[AI] names and hold one stack. Helpers only work while the owner is online in
the same dimension; /helper away off is the only MVP away mode.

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
and container snapshots are rechecked before effects. Double chests authorize
both halves (claim, reach, visibility, locks, obstruction and native use veto),
with stable vanilla slot ordering and post-callback topology/content fencing.
Spectator/adventure owners cannot authorize native block or container work;
this MVP conservatively requires Survival or Creative mode.
Unresolved loot tables are refused before slot reads (which would generate loot).
Containers with stacks above the wire's 64-item cap are refused without disclosure;
stores never grow a slot above 64. Native chest obstruction includes sitting cats.
The richer pluggable host SPI, walking bodies, villagers, menus and offline/optional
acts belong to FB-3. Other protection mods must subscribe to these standard Fabric
events; the MVP does not emulate every possible mod's custom mixin policy.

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
Allay/client conformance. The full disposable fixture and 26.3 owner connectivity
are FB-4; do not label unit/mock or startup evidence as that conformance gate.
