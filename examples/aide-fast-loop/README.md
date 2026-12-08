# AIDE fast loop

A local, public/MIT-only Paper 1.21.8 + AIDE 2 + v4 demonstration. Known
structured commands use an always-subscribed Coglet policy; free-form chat uses
v4 Speaker with its own fast model and thinking setting. Factory is not on the
known-command path. This is trusted, single-user loopback development tooling,
not a hosted relay, credential issuer or production deployment.

## Start

Prerequisites: Node 22+, npm, bash, curl, Python 3 and Docker (Linux host
networking). Java 21 is downloaded/checksummed by the existing demo bootstrap.
Clone the public siblings next to this repository:

```sh
git clone https://github.com/softmax-universe/coglet.git ../coglet
git clone https://github.com/softmax-universe/aide-harness-v4.git ../aide-harness-v4
node examples/aide-fast-loop/start.mjs --coglet-dir ../coglet
```

The launcher installs dependencies, builds the adapter and normal v4 image,
starts the disposable Paper server, then starts the production Connector,
Aide2Bridge, v4 Controller/Factory/Speaker and subscribed policy. Starting the
disposable server accepts the Minecraft EULA. It uses an offline-mode server:
keep it loopback-only. Join with a 1.21.8 client at 127.0.0.1:28665, run
`/helper claim` then `/helper spawn Pip`, and open http://127.0.0.1:28800.
Discovery uses the authenticated `mc_bodies` pull, not a synthetic player's ID.
Multiple candidates require `--body h_...` or `--player p_...`; no first-body
fallback. The UI renders a wrapping, text-only transcript.

Set `OPENROUTER_API_KEY` in the launch process for Speaker chat. No model key is
needed for structured buttons or benchmarking. The default Speaker model is
`openrouter/openai/gpt-5.4-mini`; override `AIDE_SPEAKER_MODEL` and
`AIDE_SPEAKER_THINKING=off|low|medium` (default off). `AIDE_THINKING_LEVEL` is
accepted as a launcher alias. Provider credentials cross Docker's stdin, never
its arguments/configuration or a model config file. No credentials ship here.
In-game chat/reply is intentionally disabled: the UI is the input/output surface.

`--attach --state /path/to/server-state` uses an existing loopback demo server
and never shuts it down. Match `MC_PORT`, `RCON_PORT`, `ADAPTER_PORT` to that
server (defaults 28665/28675/28680). Only one adapter connection can own Paper;
stop other demos/MCP clients first. Owned servers are stopped on exit/error;
worlds and logs remain in the printed cache path. `--skip-build` reuses already
installed dependencies, adapter jar and `aide-harness-v4:fast-loop` image.
`DOCKER` can name an executable wrapper (preserve the launch environment if the
wrapper uses sudo); `AIDE_FAST_LOOP_IMAGE` selects a prebuilt image.

Docker runs read-only with dropped capabilities and ephemeral workspace/tmp.
The trusted local v4 sandbox needs outer seccomp/AppArmor relaxation on Linux;
its inner model sandbox remains. Do not use untrusted image/code checkouts.

## Benchmark and the exact acceptance boundary

```sh
# CI: no Paper, no Docker, no model, public sibling policy checkout required.
npm --prefix driver ci
npm --prefix connector ci
npm --prefix minds ci --ignore-scripts
node --test examples/aide-fast-loop/bench.test.mjs
node examples/aide-fast-loop/bench.mjs --offline --output offline.json

# Physical acceptance: fresh owned Paper, fixture player and actual v4 Controller.
node examples/aide-fast-loop/bench.mjs --coglet-dir ../coglet --output live.json
```

Live mode owns a fresh disposable world and a Mineflayer fixture owner. RCON is
only terrain/owner setup and independent world verification; helper mutations
travel through Coglet MinecraftRunner -> v4 event port -> Controller-held AIDE 2
relay -> production Aide2Bridge -> Connector -> Paper. `--attach` is refused for
this destructive benchmark. Keep the fixture owner connected throughout.

Each command is measured from policy command entry, including discovery and
fresh state pulls. Twenty samples per command (60 total) are mandatory; increase
with `--samples N`. The policy uses the existing `follow-friend` skill for follow
and stop; a tiny `dig-block` adapter uses Coglet's same receipt-aware `T.run`
primitive and MinecraftRunner. All decisions refresh state and capabilities;
local dispositions, refusals, missing receipts and unknown outcomes fail closed.
An unknown result latches the policy until the operator reconciles/restarts; no
automatic action retries. This example does not promise durable restart recovery.

Required invariant: nearest-rank p95 is strictly less than 1000 ms for follow
starting and stop/dig terminal completion. Follow start requires a subscribed
`mc_state` observation whose `task` equals the actual sent wire request ID,
bound to the exact body, server and connection generation. The matching adapter
terminal receipt is still awaited and reported separately. Follow cannot
terminate successfully under one second: the public wire contract requires
integer `seconds >= 1`. Do not label start latency as completion or a model SLA.
These gates intentionally exclude model inference; Speaker chat latency is not
claimed to be subsecond.

Live output also requires zero builder process starts after startup and zero
`registration.changed` events during a real five-minute idle window, with zero
transport disconnects. Counters are cumulative Controller observations, not a
bounded UI event history. The initial registration can wake Factory to learn the
app; startup counts are reported separately. Factory stays enabled during the
measurement. Idle uses Connector's production ping/pong, never synthetic helper
actions. Warm pulls and the live body route are checked after idle. Dig receipts
are checked against an independent Mineflayer block observation.

The no-model startup study can end `blocked` after bounded credential refusals;
that is a non-workable Factory state, not a benchmark action failure. It remains
visible in startup counts. The bridge keeps all request deduplication entries:
the demo fails closed at 90,000 requests and requires restart/reconciliation,
rather than evicting IDs or replaying work. Relay loss also latches the session
unhealthy; automatic reconnect is not evidence of a restored subscription.

Offline mode exercises the same policy, runner, schemas, real loopback
WebSockets, Connector and bridge with an explicitly synthetic adapter/backend;
it does not exercise v4, Minecraft physics, LLMs or prove five-minute physical
stability. Its shortened idle window is labelled in JSON. CI pins its public
Coglet checkout; update that pin only with matching offline/live requalification.
The live JSON includes all raw samples and follow start proof IDs. Keep measured
live numbers in the PR body, not fabricated fixtures or offline latency claims.
