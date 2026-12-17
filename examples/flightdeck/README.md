# Flightdeck: resident daemon client

`node examples/flightdeck/run.mjs` now serves only the observability/voice UI.
Set `COGLET_DAEMON_URL=http://127.0.0.1:25801` explicitly; there is no JS
runtime fallback, model call, receipt commit, retry, watchdog or scheduler.
`COMMAND_DECK_PORT` defaults to 25800. Bind remains numeric loopback only.

Start the native daemon separately (see [its contract](../coglet-companion/README.md)):

```sh
bash examples/coglet-companion/build.sh --release
BIN=examples/coglet-companion/target/release/craftmax-coglet-companion
# Bootstrap is explicit and approved, never performed by Flightdeck.
"$BIN" --init --approve-bootstrap /path/to/fresh-state
"$BIN" --daemon /path/to/fresh-state 127.0.0.1:25801
# In another terminal:
COGLET_DAEMON_URL=http://127.0.0.1:25801 node examples/flightdeck/run.mjs
```

Required invariant: only daemon SSE ingress populates chat, memory, build-plan,
spend and event panels. Unknown cost stays null, not zero. Command acceptance
is not world completion. Pause/Stop cancel; Resume opens new admission, not
checkpoint restoration. Fabric Stop requires the explicit helper body ID.
The daemon must own its Fabric connection (`CRAFTMAX_FABRIC_URL` and
`ADAPTER_TOKEN_FILE`); Flightdeck never opens another adapter connection.

The current daemon snapshot contains PID/revision only. Panels have no historical
hydration; reconnect and `stream.gap` visibly mark incomplete history. There is
no Last-Event-ID/replay contract. Live events are bounded to 128 rows per panel.
Chat shows committed `face.say`/`speech.speak_chunk` actions; an `llm.complete`
request is telemetry, never a trigger for JS inference. This slice does not add
missing daemon autonomous model/Factory execution.

Voice is browser speech-recognition input (PTT or continuous, where supported)
forwarded as the daemon's typed `voice` text command. Browser speech synthesis
reads daemon speech actions; no API key, WebRTC provider session, prewarm or
JS model router is used. Browser ASR may use the browser vendor's speech service;
check browser privacy settings. Unsupported browsers retain text input.
Continuous recognition ends when the browser ends it; no automatic restart.

Offline integration: `node --test examples/flightdeck/test/daemon-flightdeck.test.mjs`.
These tests execute the served inline UI against a transport fixture using the
real HTTP proxy, and explicitly do not claim live model or acoustic proof.

## Softmax.app / Babybear push-to-talk

Requires a Softmax.app build with the paired conversation transport (coglet
`8839e93e6a1271146d37e45f49d1ae3198e91fdd` or later, including the loopback-only
transport fix), not token-only pairing.
Build the upstream helper on the same Mac as the app and Flightdeck:

```sh
# In that coglet checkout:
cargo build --locked -p softmax-hub-link --bin softmax-conversation-bridge
# In CraftMax, with the resident daemon already running:
SOFTMAX_DEVICE_ID=<device identity from Softmax Settings> \
SOFTMAX_BRIDGE_BIN=/absolute/coglet/target/debug/softmax-conversation-bridge \
COGLET_DAEMON_URL=http://127.0.0.1:25801 node scripts/softmax-pip.mjs
```

Paste the printed JSON into Settings > Connections > Pair router. Hold Right
Option for final on-device voice transcription, or use conversation Send.
The pinned upstream bridge owns QUIC and native speech/face delivery; Flightdeck
only maps its HTTP presentation contract onto the resident daemon. Both services
remain loopback-only. Restarting the bridge rotates its ephemeral identity;
replace the saved pairing. The launcher closes only its presentation bridge/UI,
never the resident daemon. Old/offline pairings fail rather than falling back.

`/api/stream?turn_id=ID` subscribes before `/api/chat` accepts the companion
`{text,turn_id,source}` envelope. Each subscription gets a fresh daemon correlation;
only that turn's live committed `face.say` and `face.mood` actions are projected.
Snapshot/history/sibling replies are never spoken. A terminal `product.report`
ends speech; long-running work is bounded by the upstream 60-second transport
limit. Cancellation/disconnect closes presentation requests but does not claim
to undo accepted Minecraft work: use the existing daemon Stop control to stop it.
Commands and WAV STT retain the existing `/api/command` and `/api/voice/stt`
facade; native Softmax supplies final ASR text, not WAV or partial transcripts.

Offline HTTP test: `node --test examples/flightdeck/test/softmax.test.mjs`.
Real native transport test (Linux or macOS, no microphone required): build both
upstream bins, set `SOFTMAX_HELPER_BIN` and `SOFTMAX_BRIDGE_BIN`, then run
`node --test examples/flightdeck/test/softmax-native.test.mjs`. This proves native
QUIC/helper pipes and target HTTP mapping against a daemon fixture, not physical
Minecraft, microphone recognition, speaker acoustics or macOS UI delivery.

## Release gate

Build the pinned companion, install `scripts/smoke-coglet` dependencies and
Chromium, then run `PLAYWRIGHT_USE_BUNDLED=1 node scripts/smoke-coglet-demo.mjs`.
This exercises a real Rust/Wasm daemon, chat and final voice admission, controls,
SSE event/spend projection, UI reconnect and durable daemon reopen. The speech
recognition device boundary is authored; it is not acoustic or live-model proof.
The retired JS orchestration engine and its legacy launch fixtures are deleted.
