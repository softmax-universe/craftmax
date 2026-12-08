# Disposable Fabric fixture (FB-4, work in progress)

This is an offline-mode, loopback-only test server, not a production launcher.
It accepts the Minecraft EULA for this disposable fixture. Do not point it at
an existing world. Python 3, curl (JDK bootstrap), and Java 25 are required.

    export JAVA_HOME="$(demo/jdk.sh --major 25 home)"
    (cd adapter/fabric && ./gradlew --no-daemon check test jar)
    npm --prefix driver ci
    demo/fabric-server.sh up
    eval "$(demo/fabric-server.sh env)"
    npm --prefix driver run conformance -- --config conformance/config.fabric.json --suite connection --suite bodies --suite results --suite movement --suite blocks --suite sight --suite talk --suite kill --suite reconnect --suite containers --suite pointing --suite limits --suite opening
    demo/fabric-server.sh down

`env` emits credentials: evaluate it locally, never capture it in CI logs.
`status` shows processes/ports without credentials. `wipe` stops both processes
before deleting only marked fixture server/proxy directories. Downloads/secrets
are retained. The default state is `$XDG_CACHE_HOME/craftmax/fabric-server`
(or `~/.cache/craftmax/fabric-server`). Set `CRAFTMAX_STATE` for isolation.
Keep state outside the checkout: it contains disposable credentials and world
data, which must not enter source checkpoints. CI uses `$RUNNER_TEMP` and uploads
only explicitly named logs, not the state directory or generated properties.
Override the four distinct loopback ports with `MC_PORT` (25865, proxy),
`FABRIC_MC_PORT` (25866, direct vanilla 26.3), `RCON_PORT` (25875),
`ADAPTER_PORT` (25880). Use `FABRIC_XMX` to bound heap (default 2G).

Fabric installer 1.1.2, loader 0.20.1, API 0.169.0+26.3, and ViaProxy 3.4.14
are SHA-256 pinned in `fabric-server.py`. All cached artifacts are rechecked.
ViaProxy includes ViaBackwards; Mineflayer stays unmodified at 1.21.8. No files
under `client-adapter/` are changed. Direct players use vanilla 26.3.
The Fabric config opts into `minecraft.end_client_ticks`: Mineflayer 4.39
omits the 1.21.8 `tick_end` packet, while 26.3 rejects multiple position
packets in an unfinished client tick. The owner wrapper frames real outgoing
movement, including teleport responses. Physics and observation plugins stay
enabled; primary and secondary conformance owners use the same config-aware
factory. Paper keeps its existing default (no extra tick framing).

Required invariant: all thirteen named suites execute and pass against the
real packaged Fabric adapter, including owner/world/audit views. Neither unit
tests, server startup, nor a successful protocol handshake establishes this.

Current evidence / remaining work:

- Real packaged Fabric 26.3 plus pinned proxy booted, with all four loopback
  ports open. Existing Fabric `check test jar` passed locally.
- The tick-end bridge was physically tested with both Owner and Stranger:
  normal forward controls moved them 6.46 and 6.68 blocks respectively, with
  matching native RCON/client positions and server-observed look rotation.
  Both stayed connected after movement; neither disabled physics.
- The complete thirteen-suite run executed 105 tests: 10 passed, 95 failed,
  zero skipped/cancelled. First real dig/place conservation passed; most later
  tests cannot reach their assertions because repeated claim is rejected.
  This is a failed acceptance result, not thirteen-suite approval.
- Fabric rejects repeated `/helper claim` instead of returning Paper's
  idempotent response; dismissal, class UUIDs, opening syntax/status and helper
  name policies also need explicit fixture/native compatibility work.
- Fabric FB-2 does not implement `mc.pickup` or install a `cmprotect` fixture.
  The unchanged containers suite requires both; the config does not claim they
  exist. Implement genuine native fixture callbacks, never fake their replies.
- A fresh rerun reproduced 105 tests / 10 pass / 95 fail / no skips. A separate
  authenticated native probe confirmed `mc.pickup` returns `unsupported`,
  `cmprotect status` is unknown, and repeated claim replies `claim already exists`.
  In the same probe, normal owner controls moved 3.449990690142749 blocks with
  identical client and RCON coordinates, without a kick. Shutdown then verified
  both owned processes stopped and all four ports closed.
- Integer vanilla teleport coordinates are centered (e.g. `0` becomes `0.5`);
  use explicit decimals when a probe requires exact integer coordinates.
- The CI job deliberately runs all thirteen suites and is expected to fail
  until these gaps are resolved. Do not merge this work-in-progress as green.

Offline fixture safety tests: `python3 demo/test_fabric_server.py` (including
isolated concurrent cache writers and real owned child shutdown/record-write
failure cleanup; nine tests). Owner framing regression:
`node --test driver/test/owner-physics.test.mjs`. These are not physical
conformance evidence. Native prerequisite remediation belongs in the adapter
slice; no native implementation or assertion waivers are included here.

## Native prerequisite handoff

Required invariant: preserve every behavioral assertion in all thirteen suites,
including actual native protection callbacks, inventory conservation, out-of-claim
refusal and staged opening. Mock callbacks or advertised-but-unimplemented pickup
do not satisfy the gate.

Suggested mechanism: route native remediation to the adapter slice, then consume
its merged jar and rerun the command above. In particular:

- `FabricRuntime.java` advertises ten ops without pickup; `containers.test.mjs`
  requires pickup as well as view/take/store, including randomized conservation.
- The specification assigns the disposable protection-fixture mod to FB-3;
  FB-4's containers acceptance already requires that mod. FB-2 alone is therefore
  insufficient for this acceptance target.
- `FabricState.claim` rejects repeats and creates 32x32 claims, while shared
  fixtures expect repeatable setup and a boundary at x=8. Merely accepting the
  error text would hide, not resolve, the claim-boundary mismatch.
- Named dismissal, UUID-only class/opening commands and asynchronous RCON
  command responses need explicit adapter/fixture compatibility work, preserving
  the underlying lifecycle, permission, validation and persistence assertions.

The blocker is native capability/fixture compatibility, not owner protocol login.
The CI gate remains intentionally failing until these prerequisites are met.
