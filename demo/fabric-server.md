# Disposable Fabric 26.4 fixture

This is an offline-mode, loopback-only test server, not a production launcher.
It accepts the Minecraft EULA for this disposable fixture. Do not point it at
an existing world. Linux with Python 3 pidfd support, curl (JDK bootstrap), and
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

## One-command creative Deck loop

Use Node 24.12+ and an authorized local v4 harness checkout (including its
controller dependencies and test workspace helpers):

```sh
export AIDE2_HARNESS_V4=/path/to/aide-harness-v4
npm --prefix "$AIDE2_HARNESS_V4/controller" ci
npm --prefix sdk/js run prepare
npm --prefix driver ci
npm --prefix connector ci
npm --prefix minds ci --ignore-scripts
export JAVA_HOME="$(demo/jdk.sh --major 25 home)"
(cd adapter/fabric && ./gradlew --no-daemon check test jar)
./demo/run-fabric-demo.sh --verify
node --test driver/test/verify-live-loop.test.mjs  # fast, no server/dependencies
```

The SDK preparation and reinstall are important after schema changes: the
installed driver's schema must match the adapter, including the 64-block ray.
The verifier does not silently repair schema skew; it fails on disconnect or
invalid long-range state. It uses the real v4 Controller and Message Router;
only the model worker's status response is a protocol fixture. Chat admission
and world actions are real, but this is not evidence of LLM intent grounding.

This is a separate **headless, creative-only** path. It dispatches directly to
`node demo/verify-live-loop.mjs` from the repository root and returns that
process's exit status. `--verify --mode survival` is rejected before startup.
No installed Minecraft world or client is required; it never reaches the
interactive launcher's Docker/token-broker, Minecraft GUI, or macOS PTT code.
`--no-client` and `--no-ptt` are unnecessary in verification mode.

The verifier owns setup and cleanup of the complete disposable stack: the
packaged Fabric 26.4 adapter, the existing `fabric-server.sh` fixture and its
pinned ViaProxy, a connected 1.21.8 test owner, and the real Command Deck. The
owner connects through ViaProxy (`MC_PORT`), not directly to the 26.4 server
(`FABRIC_MC_PORT`). The fixture's conformance defaults are survival/claims-on;
creative verification must explicitly select creative player **and helper**
behavior before exercising the loop. A listening server or an HTTP admission
ACK alone is not a passing live-loop result.

Use the same Linux/Python pidfd, JDK 25, and dependency prerequisites as the
fixture below. This mode is portable across supported headless Linux hosts,
not a claim of macOS fixture support: the existing process-custody implementation
requires Linux pidfds. Keep disposable state outside the checkout and never
publish credentials or whole state directories. The verifier must stop its
owned Deck, owner, ViaProxy, and Fabric processes on failure as well as success;
stop failures must not be reported as a pass.

The non-`--verify` command remains the separate interactive, installed-world
macOS launcher. Its `--rebuild` flag belongs to that path; verification setup is
owned by the verifier rather than that launcher's build/cache logic.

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
