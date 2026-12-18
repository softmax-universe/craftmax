# Disposable Fabric 26.4 fixture

This is an offline-mode, loopback-only test server, not a production launcher.
It accepts the Minecraft EULA for this disposable fixture. Do not point it at
an existing live world as state; snapshot imports copy backups only. Linux with Python 3 pidfd support, curl (JDK bootstrap), and
Java 25 are required; unsupported process-handle platforms fail closed.
Run from the repository root:

    export JAVA_HOME="$(demo/jdk.sh --major 25 home)"
    (cd adapter/fabric && ./gradlew --no-daemon check test jar)
    npm --prefix driver ci
    demo/fabric-server.sh up
    eval "$(demo/fabric-server.sh env)"
    npm --prefix driver run conformance -- --config conformance/config.fabric.json --suite connection --suite bodies --suite results --suite movement --suite blocks --suite sight --suite talk --suite kill --suite reconnect --suite containers --suite pointing --suite limits --suite opening
    demo/fabric-server.sh down

Always run `down`, including after failed tests. `env` emits credentials: evaluate
it locally, never capture it in logs or run it under shell tracing. `status` shows
processes/ports without credentials. `wipe` stops both owned processes before
deleting only marked fixture server/proxy directories. Downloads and secrets are
retained; use `wipe` before `up` when a fresh world is required.

## Advisory perception and container memory

Fabric `mc.state` may include `perception`: visible terrain hazards and POIs
within ten blocks (cached for 30 ticks, invalidated after a two-block move or
dimension change), up to three nearby cliff columns with at least three blocks
of drop, and fresh visible hostile mobs, light, sky access and oxygen. Unloaded
or failed terrain reads set `failed`; an empty list is not a safety guarantee.
These optional fields may be omitted to preserve the negotiated frame cap.

`container_memory` is last-observed, owner/dimension-scoped inventory information,
not live stock or permission to access a container. It updates only after a
validated view or committed transfer, deduplicates the two halves of a chest,
and attaches up to 40 characters of adjacent visible standing/wall sign text as
`signLabel`. It persists atomically in the adapter state directory's
`containers.json`, capped at 128 records per owner and 1,024 overall. It does not
read unopened inventories or bypass current protection, reach or visibility.
Unit/native-port mock tests cover these observations; they are not physical-world
acceptance evidence.

## Verified installation cache

Fresh fixture directories are seeded from `~/.cache/craftmax/fabric-downloads`
(or `$XDG_CACHE_HOME/craftmax/fabric-downloads`). Minecraft 26.4 `server.jar`,
`fabric-server-launch.jar`, and every Fabric loader library have source-controlled
SHA-256 pins. A warm cache skips the installer and all installation network I/O;
API and ViaProxy downloads also reuse their existing verified cache entries.
The JDK and adapter builds must already be available for an entirely offline demo.
This removes installation latency, not JVM/world-generation startup time.

On a cold/incomplete cache, a shared lock serializes the pinned installer in a
private staging directory. All output is verified before publication; only JARs
are cached, never worlds, secrets or fixture configuration. The generated launcher
has its ZIP metadata normalized to fixed timestamps/order before checking its pin
(the installer embeds the current time). Fixtures receive independent file copies.
A checksum mismatch fails closed without redownloading or starting the server.
Inspect and remove only the exact corrupt cache file named in the error before
retrying with network access. Updating Minecraft/loader requires updating the
complete `FABRIC_FILES` graph, not trusting a generated checksum manifest.

Offline regressions: `python3 demo/test_fabric_server.py InstallCacheTests`.

## Local demo

The AIDE Harness V4 Deck loop was removed. Run the native Coglet demo with `scripts/demo-coglet.sh` (see the root README).

## Populated worlds and snapshot copies

The low-level fixture defaults to `CRAFTMAX_WORLD_PRESET=flat` (seed 1,
structure-free stone platform) for deterministic conformance. The interactive
Fabric `scripts/demo-coglet.sh` defaults to `populated`; `--smoke`, CI and Paper
keep `flat`. An explicit preset wins. Populated uses normal terrain, structures,
and seed `8624896`; set `CRAFTMAX_WORLD_SEED` to a signed 64-bit seed to explore
another scene. World generation varies by Minecraft version; use a snapshot for
an exact known scene. Paper does not support these new world options.

To explore a CoWorld backup without touching its source:

    CRAFTMAX_WORLD_SNAPSHOT=/var/backups/minecraft-api/world.tar.gz scripts/demo-coglet.sh
    CRAFTMAX_WORLD_SNAPSHOT=/path/to/stopped-backup/world scripts/demo-coglet.sh

Use a consistent stopped-server copy or completed backup, not a directory being
written by a running server. Only world data is copied (no server plugins,
credentials or configuration). Archives may contain world contents directly or
one enclosing path such as `world/` or `backup/server/world/`; exactly one
`level.dat` is required. `.tar` and `.tar.gz` are supported. Traversal, absolute
paths, links and special files are rejected. All `session.lock` files are omitted
from the disposable copy. `level.dat`, including seed/spawn, is copied verbatim;
the target Minecraft version may upgrade that copy, never the source. Back up
newer-version worlds rather than attempting to downgrade them.

Imports require a fresh `$CRAFTMAX_STATE/fabric/world`; an existing destination
is refused, not replaced. The interactive launcher always creates fresh state;
low-level users must select new state or explicitly `wipe` before reimporting.
Snapshot settings take precedence over the preset and seed override.

On non-flat joins, vanilla `spreadplayers` finds a dry surface within 32 blocks
of the owner's current position (the world's spawn or saved player position),
then checks air clearance around Pip’s adjacent spawn before claiming/spawning.
Up to eight candidate surfaces are tried without editing obstacles; helper spawn
refusals are reported and never retried. No Y coordinate is assumed and no
blocks are placed/cleared. If no safe surface exists, setup fails before claim or
helper creation; move to dry land and rerun `demo-coglet-setup.mjs --join` with
the run environment. Existing buildings and world spawn metadata are untouched.

## Isolation and custody

The default state is `$XDG_CACHE_HOME/craftmax/fabric-server` (or
`~/.cache/craftmax/fabric-server`). Set `CRAFTMAX_STATE` for isolation. Keep state
outside the checkout: it contains disposable credentials and world data, which
must not enter source checkpoints. CI uses `$RUNNER_TEMP` and uploads only named
logs, never generated properties or the whole state directory.

Override the four distinct loopback ports with `MC_PORT` (25865, proxy),
`FABRIC_MC_PORT` (25866, direct vanilla 26.4), `RCON_PORT` (25875), and
`ADAPTER_PORT` (25880). `env` exports the recorded ports and actual audit path
(`CRAFTMAX_ACTION_LOG`), so config defaults also work with isolated state/ports.
It also exports `CRAFTMAX_SERVER_ADAPTER=fabric`: evaluate these exports after
inherited settings and before owner derivation or setup, so a parent Paper
selection cannot redirect the Fabric player-key lookup or setup commands.
Use `FABRIC_XMX` to bound heap (default 2G).

Required invariant: installation, restart, shutdown and wipe affect only this
marked disposable fixture; no foreign process may be signalled. The launcher
serializes state writers with a file lock, acquires a stable Linux pidfd, then
revalidates recorded identity before signalling. Exit detection and escalation
use that same handle, never a recycled numeric PID. Shared artifact downloads use unique temporary inodes, verify
SHA-256 before atomic publication, and rehash cached files on every use.

## Pinned owner bridge and native fixtures

Fabric installer 1.1.2, loader 0.20.1, API 0.169.3+26.4, and ViaProxy 3.5.0
are SHA-256 pinned in `fabric-server.py`. Java 25 uses `demo/jdk.sh`'s pinned JDK.
Loader 0.20.1 remains the latest stable loader published for 26.4. ViaProxy 3.5.0
renames `--target-address`/`--target-version` to `--backend-address`/`--backend-version`
and `--proxy-online-mode` to `--frontend-online-mode`; the fixture explicitly selects
backend 26.4 (protocol 778), rather than falling back to auto-detection. The new
CLI YAML-decodes values: the version argument includes literal quotes (`'"26.4"'`)
to prevent numeric coercion, and the negative compression threshold uses
`--compression-threshold=-1`.
ViaProxy includes ViaBackwards; the installed Mineflayer remains at 1.21.8.
No files under `client-adapter/` are changed. Real players connect directly to
`FABRIC_MC_PORT` using vanilla 26.4, without a client mod.

The loopback ViaProxy frontend disables packet compression explicitly. In 3.4.14,
compression and login write callbacks can race restoring backend auto-read,
leaving a valid owner stuck in CONFIGURATION until the native 30-second timeout.
This avoids that optional encoding transition; it adds no login retries and does
not suppress protocol errors, disable physics or relax any conformance assertion.

The config opts into `minecraft.end_client_ticks`. The merged owner bridge
frames actual movement/teleport responses with tick-end packets and translates
generic entity-use into native point-use for tracked targets. ViaBackwards 26.1
intentionally drops generic INTERACT; vanilla clients also send INTERACT_AT.
Normal Mineflayer physics and observation plugins stay enabled. All primary and
secondary owners use the shared config-aware factory. Paper keeps its default
path. The bridge changes input encoding, not world observations or native
reach, claim, protection or click attribution checks.

The launcher installs the separately built protection-fixture jar alongside
the adapter and Fabric API. Its operator-only `cmprotect` commands install real
pre-commit callbacks; the production adapter jar never bundles the fixture.
Only this disposable two-owner conformance scene explicitly sets
`enforce-claims=true` and `demo-overlapping-claims=true` to test claim boundaries.
The installed adapter defaults to whole-world work (`enforce-claims=false`).
`replacement_position=true` retains the native replacement-coordinate proof.
See `adapter/fabric/README.md` for the native callback and claim invariants.

## Verification

Required invariant: all thirteen named suites execute and pass on the real
packaged Fabric server with owner/world/audit views, native protection and
inventory conservation. Startup, mock tests and protocol login alone do not
establish acceptance. The CI `fabric-26-4-smoke` job runs the whole command above
with a bounded job timeout and always stops its owned JVMs. It is included in
the required `demo` aggregate without extending the Paper smoke job.

Offline launcher regressions: `python3 demo/test_fabric_server.py`.
Owner bridge regressions: `node --test driver/test/owner-physics.test.mjs`.
These checks cover cache/PID custody and packet framing, not physical acceptance.
Earlier FB-4 runs failed on native prerequisites; the merged adapter remediation
supplies pickup, repeatable claims, command compatibility and genuine protection
callbacks. Do not use those failed prefixes or unit tests as a physical pass.

The headless verifier supervises its entire worker process group with an eight-minute
work deadline. A private IPC-connected teardown child survives CLI disappearance;
SIGINT/SIGTERM or CLI SIGKILL aborts work, terminates its group (ten-second grace),
and stops only the exact owned fixture. Shutdown has a 120-second command budget,
covering both sequential 45-second graceful waits and ten-second escalations; the
worker cleanup deadline is 125 seconds. This remains bounded when Deck startup or
an observation never settles. Nested launch commands remain in the supervised group.
Optional area acts are enabled only in the creative profile. Addressed owner chat
and whispers admit distances through 64 blocks inclusive, not beyond; owner,
same-world, visibility and lifecycle guards remain mandatory.
