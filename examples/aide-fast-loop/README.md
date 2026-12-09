# AIDE fast loop

Public MIT example: Paper 1.21.8 + production Connector/Aide2Bridge + a
protocol-only AIDE 2 reference stub and subscribed Coglet MinecraftRunner policy.
No private harness checkout, container, model, builder or inference key is needed.
This is trusted single-user loopback development tooling, not a hosted service.
A separately provisioned harness can replace the stub through the standard AIDE 2
frontend endpoint; its implementation and model configuration stay outside this repo.

## Start

Prerequisites: Node 22+, npm, git, bash, curl and Python 3. Java 21 and Paper
1.21.8 build 60 are downloaded/checksummed by the existing demo bootstrap.
Clone the public MIT Coglet policy sibling, pinned to the version exercised in CI:

```sh
git clone https://github.com/softmax-universe/coglet.git ../coglet
git -C ../coglet checkout cc69c8be11a5795d4392f2b2be558eb97e962a56
EULA=TRUE node examples/aide-fast-loop/start.mjs --coglet-dir ../coglet
```

`EULA=TRUE` accepts the [Minecraft EULA](https://aka.ms/MinecraftEULA) for the
owned disposable server. The launcher installs dependencies, builds the adapter,
starts Paper, and starts the public Node demo. Join at 127.0.0.1:28665 with a
1.21.8 client, `/helper claim`, `/helper spawn Pip`, then open
http://127.0.0.1:28800. The UI displays a wrapping text-only transcript and
structured follow/stop/dig controls. The stub has no free-form Speaker chat.
Stop is a sequential command here, not an emergency interrupt of concurrent work.

Discovery uses `mc_bodies`, never a synthetic owner ID. Multiple candidates
require `--body h_...` or `--player p_...`. The policy refreshes state/capabilities
and the `mc_state` subscription stays warm; idle keepalive uses production
Connector ping/pong, never helper actions. Unknown outcomes latch the policy:
reconcile before restart, never blindly retry. No durable recovery is promised.

`--attach --state /absolute/server-state` reuses an existing local demo server
and never shuts it down. Match `MC_PORT`, `RCON_PORT`, `ADAPTER_PORT` (defaults
28665/28675/28680). Only one adapter connection can own Paper; do not run another
demo/MCP connection simultaneously. `--skip-build` reuses installed dependencies
and adapter jar. Owned servers stop on exit/error; worlds/logs remain in the cache.

## Attach a separately provisioned harness

```sh
EULA=TRUE node examples/aide-fast-loop/start.mjs \
  --platform-url http://127.0.0.1:8080 \
  --workspace YOUR_WORKSPACE --token-file /absolute/private/harness.token
```

This mode starts/attaches Paper and connects Aide2Bridge to
`/v2/workspaces/{workspace}/aide/2/frontend` using the `aide.2` WebSocket
subprotocol and first-frame authentication. HTTPS is mandatory off loopback.
The token is read in-process, never an argv value or committed file. The harness
must implement the standard binding/presence/hello/pull/subscribe/act protocol.
The app advertises exact operation schemas, `mc_bodies` and `mc_state`; the harness
owns subscriptions, known-command policy, fast-model Speaker, chat UI and telemetry.
Configure model/thinking in that harness, not here. For in-game chat pin BOTH
`--body` and `--player` from trusted live discovery; otherwise chat is disabled.
There is no local stub/UI/policy running alongside the external harness. Its
launcher remains in its own distribution. The generic harness implementation stays outside this example.

## Benchmark: required invariant and proof boundary

```sh
npm --prefix driver ci
npm --prefix connector ci
npm --prefix minds ci --ignore-scripts
node --test examples/aide-fast-loop/*.test.mjs
node examples/aide-fast-loop/bench.mjs --offline --output offline.json

# Fresh owned Paper, fixture player; destructive, never --attach.
EULA=TRUE node examples/aide-fast-loop/bench.mjs --coglet-dir ../coglet --output live.json
```

Twenty samples per operation (60 total) are mandatory; increase with `--samples N`.
Each sample starts at structured policy command entry and includes discovery,
fresh state pulls and the AIDE 2 round trips. The existing `follow-friend` skill
handles follow/stop; a small `dig-block` adapter uses the same receipt-aware
`T.run` primitive and MinecraftRunner. This is not owner-chat ingress latency.
Local/refused/unknown outcomes fail closed; no discarded samples or action retries.

Required invariant: nearest-rank p95 strictly <1000ms per operation. Follow means
command-to-authenticated-task-start: `mc_state.task` must equal the exact wire ID,
body, server and connection generation. Its matching terminal receipt is still
awaited and reported separately, NOT gated: `mc.follow` requires integer seconds
>=1. Stop/dig require terminal adapter `done` receipts. Live dig uses ordinary
dirt (750ms break plus transport); this is not a promise for harder materials.
RCON is setup/grading only, with independent Mineflayer air verification after dig.

Live stub mode waits a full 300 seconds idle, requires zero transport disconnects
and zero received hello catalog digest changes, and checks warm discovery afterward.
The `registration_changed` JSON counter measures catalog digest changes, NOT a full
harness's `registration.changed` events. `builder_wakes=0` is by construction:
there is no builder/model in this reference stub. Neither field is a claim of
full-harness stability. Offline mode uses the same policy, real loopback WS,
production Connector/bridge and wire schema validation against a synthetic adapter;
its 1200ms idle is explicitly labelled and proves neither Paper physics nor
five-minute stability. Endpoint-mode benchmarks are refused: use the harness's
own instrumentation for Speaker/builder/registration telemetry. Model inference
is excluded from all latency gates here.

The retained `live-paper.json` is historical evidence from an earlier, separately
provisioned harness run, not proof that the current public stub launched that
harness. Its exact measurements and provenance are in the PR body. New live output
is labelled `live-paper-protocol-stub`; never substitute offline numbers for it.

## Existing owner-chat benchmark

`launch.mjs` / `benchmark.mjs` / `relay.mjs` / `report.mjs` run the in-repo
[daemon](DAEMON.md), without fetching another repository. Reports record its SHA-256
as `sources.daemonSha256`; retained older reports keep their original provenance.
The fixed glass workload and owner-chat timing boundary differ from the structured
command benchmark above. Do not mix reports.

One command owner per body:
- `start.mjs` / `bench.mjs`: the structured-command `policy.mjs` owns dispatch.
- `launch.mjs` / `benchmark.mjs`: `daemon.mjs` owns owner-chat dispatch; `policy.mjs`
  is not started.
- External-harness mode: provision exactly one policy (the daemon or the skill
  runner), never both for the same body's commands. The daemon uses only the
  harness HTTP policy API; it imports no harness code.

The daemon refuses a second command (including Stop) while one is in flight,
with a clear note and no queue/replay. When idle, Stop works with stale state.

It uses fresh dynamic loopback ports and state under `$TMPDIR`, 20 addressed
owner-chat commands per operation, exact task-start proof for follow, terminal
stop/dig receipts, independent Paper/client air checks for glass, >=300s idle and
>=20 real pongs. Interrupted cleanup is shielded, retried once, and all fixture
ports must close. Evidence refuses overwrite and excludes token/config files.
It does not launch a full harness, Speaker, builder or Coglet runtime.
Regression checks: `node --test driver/test/aide-fast-loop.test.mjs`.