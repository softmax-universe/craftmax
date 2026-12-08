# Fabric adapter (FB-2 work in progress)

Build independently from Paper:

    export JAVA_HOME="$(demo/jdk.sh --major 25 home)"
    (cd adapter/fabric && ./gradlew --no-daemon check test jar)

Pinned toolchain: Minecraft 26.3, Fabric Loader 0.20.1, Fabric API
0.169.0+26.3, non-remapping Loom 1.19.7, Gradle 9.8.0, Java 25.
The included core-lib build emits Java 21 bytecode from the existing core/wire
sources. The distributable is build/libs/craftmax-fabric-adapter.jar, with
private relocated WebSocket, schema-validator, Jackson and SnakeYAML classes.
Fabric API and Loader are host dependencies, not bundled copies.

Configuration is config/craftmax/adapter.properties. Before starting, provision
a private token file (mode 0600), with token-file pointing to it. Defaults bind
only 127.0.0.1:25680. Transport/auth values match the shared endpoint: ws/wss/tls,
token/mtls. TLS paths use tls.key-store, tls.password-file and tls.trust-store.
Never expose an offline-mode disposable development server on a public interface.

The mod is server-only; no client installation or custom packets are required.
/helper claim creates a non-overlapping 32x32 full-height reference plot centered
on the player. /helper spawn <name> creates one Allay per owner. Administrative
open/class/kill/release require native gamemaster permission. Minor is the
persisted default data class. Allay vanilla AI, interaction/duplication and
pickup are fenced only for tagged CraftMax helpers; wild Allays remain vanilla.
Replies go privately to the owner through the shared deterministic demo moderator.
The deterministic moderator is not a production classifier.

Current limitations / required follow-up before claiming FB-2 finished:

- Final native behavior tests and exact-head cold review are still required.
- Existing Paper check/test/jar passed during implementation, and the first
  Fabric check/test/jar passed eight tests. After adding two further tests,
  command registration exposed a missing native registry bootstrap in its test;
  the bootstrap fix has been written but not yet rerun.
- Native Loom runServer boot was exercised on 26.3/Java25: the first attempt
  correctly refused a token with unsafe permissions; the corrected private
  token boot reached an authenticated-endpoint listener on loopback. This is
  a development-classpath boot, not packaged-jar behavior/conformance proof.
- Double chests are conservatively refused, offline work stays off, and the
  full Host SPI, walking bodies, villagers, menus and optional acts are FB-3.
- Strengthen native port/permission/cancellation/schema tests; verify placement
  and container protection hooks, state cadence, equipment count publication,
  helper adoption/unload/death persistence, and packaged mod boot before landing.

Required invariant: no out-of-claim mutation or inventory disclosure, no replay
on disconnect, persisted kill state, owner-only moderated replies, exact shared
wire schemas and no client mods. Suggested mechanisms above are not waivers.
