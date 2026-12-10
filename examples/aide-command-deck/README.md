# CraftMax Command Deck

A self-contained operator/observability sidecar for a prepared AIDE v4 workspace.
Ported from `aide-harness-v4`'s MIT-licensed `craftmax-last` archive (parent of
`afe8a483a8084b9bf029082cc293113ce9a44f56`), with the retired native/shadow-app
routing removed. The harness remains coworld-neutral.

## Required invariants

- Exactly one app (`craftmax`), one live `Aide2Bridge`, and one conversation.
  Deck `chat.send`, `chat.cancel` and `chat.history` are injected using that
  frontend's identity. In-game addressed owner `mc.heard` uses the same identity.
  There is no second `hello`, operator app or fake world capability catalog.
- The local relay requires first-frame token authentication and `aide.2` on the
  exact AIDE endpoints. It is loopback-only, not a hosted platform replacement.
  Internal RPC replies (including histories larger than 64 KiB) are consumed
  before forwarding to the bridge. Pending calls fail on disconnect, never replay.
- `Sidecar.pinThread(thread)` rejects foreign/unpinned message and busy-state
  events with diagnostics. A changed thread requires an explicit deck restart.
- The host pins `CRAFTMAX_BODY` and `CRAFTMAX_OWNER` to observed `h_...` / `p_...`
  identifiers. The helper selector cannot change these identities mid-session.
  Connector schema, capability, pacing, text-safety and adapter moderation remain
  authoritative. Direct controls never use RCON or bypass the Connector.
- HTTP success means local admission, not model completion or world success.
  Chat does not wait for Speaker idle/completion and permits mid-turn steering.
  Direct follow uses `wait_for: "started"` semantics via Connector `onStarted`;
  the observation and terminal adapter receipt are shown separately. Other
  actions also admit immediately and stream their receipts. Never replay an
  uncertain admission. Stop is a distinct action, not a follow renewal.
- Action chips derive their status from the inner Connector/adapter receipt, not
  RPC completion. Only adapter `done` is displayed as done. Rejected, failed,
  stuck and cancelled chips show the result code in red; hover for the note or
  expand for the receipt. Follow observations say started, not done. The strip
  counts active Factory tasks and coglet calls, not successful world actions.
- All rendering is local safe DOM/textContent, including Markdown and capability
  chips. GET `/` hydrates an escaped JSON boot snapshot. Host and Origin must
  match the loopback URL. Never expose the port through a tunnel or proxy.
  Event/error/chat/notice buffers and terminal-builder transcript cache are bounded.

## UI module ownership

Required invariant: `ui.mjs` exports one self-contained `sidecarHTML` document;
no external stylesheets, scripts or module requests are needed. Preserve DOM IDs,
ARIA attributes, text-only rendering and shared stream state when editing views.

Suggested mechanism: edit the focused zero-dependency source-fragment module:

- `ui-styles.mjs`: CSS and responsive layout.
- `ui-chat.mjs`: chat/composer markup, safe Markdown, action chips and chat events.
- `ui-telemetry.mjs`: header/loops/mission, selected-helper state, vitals and actions.
- `ui-settings.mjs`: helper controls, identity, selection and mobile drawer.
- `ui-running.mjs`: coglets, policies, goals and tasks.
- `ui-messages.mjs`: messages, filters, errors and unread badges.
- `ui-dom.mjs`: shared text-only DOM helpers and retained details state.

These modules export `String.raw` strings, not browser-side ES modules. `ui.mjs`
embeds them in the existing order inside a single browser IIFE; script names
resolve in that shared scope. Keep state/stream orchestration in `ui.mjs` and
preserve fragment boundary whitespace. The existing voice modules remain embedded
via `toString()`. Run `node --test examples/aide-command-deck/test/*.test.mjs`.

## Canonical launcher

Use Node >=24.12, a current coworld-neutral checkout of
`softmax-universe/aide-harness-v4`, and the harness's native agent prerequisites
(including its Pi installation and bubblewrap for model runs). Install that
checkout's Controller dependencies once:

    npm --prefix /absolute/path/to/aide-harness-v4/controller ci

Start Paper separately. Stop any existing Connector for this adapter: a second
authenticated adapter connection replaces the first. Join Paper and claim/spawn
the helper normally; obtain the pinned `h_...` / `p_...` IDs from trusted live
discovery, not display names or account UUIDs.

From any directory, run the launcher with your **already configured inference**:

    AIDE2_HARNESS_V4=/absolute/path/to/aide-harness-v4 \
    AIDE_MODEL_CONFIG=/private/path/to/existing-pi-models.json \
    AIDE_PI_MODEL=your-provider/your-model \
    ADAPTER_TOKEN_FILE=/private/path/to/adapter.token \
    ADAPTER_URL=ws://127.0.0.1:25680 \
    CRAFTMAX_BODY=h_observed_body \
    CRAFTMAX_OWNER=p_observed_owner \
    /absolute/path/to/craftmax/examples/aide-command-deck/launch.sh

`AIDE_MODEL_CONFIG` is a caller-owned Pi `models.json` file, not a key or a
Hermes configuration file. It must already contain working provider/model
routing and authentication usable inside the harness's agent sandbox. The
launcher never requests or exports inference keys, provisions a provider, or
prints model-file contents. `AIDE_SPEAKER_MODEL_CONFIG` and
`AIDE_BUILDER_MODEL_CONFIG` may instead select distinct existing Pi files;
each overrides `AIDE_MODEL_CONFIG` for its role. `AIDE_SPEAKER_MODEL` optionally
overrides `AIDE_PI_MODEL` for the fast Speaker. File/JSON checks are not proof of
successful inference or sufficient provider balance.

The launcher automatically runs `npm --prefix driver ci`,
`npm --prefix connector ci`, and `npm --prefix minds ci --ignore-scripts` when
dependencies are missing, manifests/lockfiles changed, or **any file** under
`spec/v0.1` or `sdk/js` is newer than
`driver/node_modules/@softmax/craftmax-client/package.json`. Otherwise it leaves
installed dependencies alone. It creates an ephemeral workspace under
`TMPDIR` (or the OS temporary directory), seeds `registry.json` without the
retired native `craftmax` entry, and builds `coglets.git` using the harness's
supported `pin.mjs` API. Source snapshots dereference the harness's inherited
coglet files; the harness checkout is not modified. Both private model copies
are named `model.json`, mode 0600, inside that mode-0700 workspace.

This entrypoint always owns a fresh workspace; it does not reuse an inherited
`AIDE_WORKSPACE`. SIGINT/SIGTERM is forwarded to its child; exit removes the
owned workspace and its model copies. It does not start Paper, spawn an owner,
change terrain, or stop another process. Abrupt SIGKILL/host failure cannot run
cleanup; remove leftover `craftmax-deck-workspace-*` directories privately.

Before `run.mjs` creates runtime files, opens HTTP/RCON/relay, or constructs a
Controller, it requires **both** explicit model config paths to be readable
JSON objects. Missing Speaker or Factory configuration is fatal: it refuses
the local relay's unsupported `/inference` fallback. It also checks the Paper
WebSocket endpoint's TCP/TLS reachability with a 500 ms deadline, without a
WebSocket/auth handshake that could displace a live Connector. Reachability
does not prove adapter authentication, helper ownership or Minecraft readiness;
the real Connector still verifies those. Failure exits without starting a
Controller; fix the diagnostic and launch again.

With `OPENAI_API_KEY` already present, an optional, nonfatal 1.5-second OpenAI
Realtime model-access check makes no audio or paid generation request. A 401
or 429 appears in the UI diagnostics without blocking text or direct controls.
A quota/credit error specifically says **Voice unavailable: OpenAI credits
exhausted**; a plain rate limit is labeled separately. Provider bodies and keys
are never projected. This lightweight access check cannot guarantee credit
balance or voice quality, and a successful check may still precede an audio
request failing. Without the key there is no provider request.

Open the printed `http://127.0.0.1:25800` URL. `COMMAND_DECK_PORT=0` selects a
free port. The private relay bootstrap is temporary, mode 0600, and never
replaces a caller bootstrap. SIGINT/SIGTERM closes the owned Controller,
bridge, SSE clients and relay.

For an **already prepared, stopped** workspace, use `node .../run.mjs` directly
with `AIDE_WORKSPACE`, `AIDE2_HARNESS_V4`, both explicit
`AIDE_SPEAKER_MODEL_CONFIG` / `AIDE_BUILDER_MODEL_CONFIG` paths, and the same
adapter/identity settings. This lower-level entrypoint performs preflight but
does not install dependencies, copy configs or seed/delete the workspace;
it rejects a retired native `craftmax` registry entry.

The cockpit has a persistent Current Task / Active Goal strip, HP/position/owner
and distance HUD, inventory sync, chat, running work, bus/actions and diagnostics.
At 1440px it is split-stage; at 900px it is compact; below 860px helper controls
move into an opaque focus-trapped drawer with a dismissible backdrop.

Direct reflex controls: Follow owner, Go to observed owner XYZ, Stop, Inventory.
The operation's accepted ID links to streamed outcomes. `/api/history` retrieves
and projects public shared-thread history; it never sends history to the bridge.
Factory observation is read-only and optional when its SQLite store is absent.
Terminal transcript projections are cached; active transcripts remain live.

Optional Paper ActionBar intent: configure both `RCON_PORT` and `RCON_PASSWORD`
in the launcher's environment (`MC_HOST` defaults to `127.0.0.1`). Without both,
the Deck works normally and opens no RCON connection. Keep RCON private; these
are staff credentials, never browser settings. Only `helper hud <pinned-body>`
is sent; direct controls still use Connector. The 150 ms debounce coalesces
updates and sends only changed labels (Factory is polled each second). An active
non-housekeeping Factory task wins over a busy Speaker's intent/latest user
request or activity. Explicit numeric `progress_pct`, `progress_percent`, or
`progress` in 0..100 adds a percentage; no progress is inferred from loop phase.
Registration-memory tasks under `shared/{general,coworlds/<id>}/apps/*.md` and
explicit housekeeping markers are excluded. Idle and graceful shutdown clear
the external label; failed sends retry on the next update, without blocking work.
Face-driven external status takes precedence over Paper's micro-action labels.
The loopback-only `POST /api/voice/hud` hook accepts JSON `{state, text?, turn?}`:
`listening`, `partial`, `sending`, or `clear`. Exact Host and Origin are required;
text is single-line/control-free and the rendered voice label is capped at 64
characters. Voice temporarily overrides task intent, refreshes while PTT is held,
and expires after 3 seconds without updates. Clear or chat/STT admission restores
the latest task intent. The companion supplies an optional opaque turn ID, also
sent in `X-Craftmax-Voice-Turn` on admission, to fence delayed HUD requests.

Fast, dependency-free HUD regression: `node --test examples/aide-command-deck/test/hud.test.mjs`.
Click the phase/elapsed/activity line in the mission strip to open Introspection
inside Chat. It updates from builder sessions and the shared-thread slow loop,
retaining only eight tool events/public summaries per source. Private thinking,
prompts, tool arguments and results are not included in the activity feed.
Builder success/failure counts describe tool receipts in the recorded window,
not Minecraft completion; a truncated byte window is labeled partial. Slow-loop
notices contain starts only, so their completion counts remain unavailable.
The last-event age distinguishes quiet work from recent activity. Elapsed time
is session/task elapsed, not an inferred per-phase duration.

See also [AIDE fast loop](../aide-fast-loop/README.md) for the separate latency
benchmark and its physical-proof boundaries, and [Connector](../../connector/README.md)
for transport/owner-text custody. Do not attach two Connectors to one adapter:
a second adapter connection replaces the first.

## Optional push-to-talk and spoken replies

Required invariants: provider credentials stay on this Node server, never in the
page, SSE, or voice response JSON. Speech transcripts use the same host-pinned
`chat.send` admission as the text composer, not a second app or synthetic
`mc.heard`. HTTP acceptance is not model completion or world success. Audio and
helper reply text are sent to the configured audio provider; obtain consent and
configure its retention before enabling voice. Voice starts Off: nothing records
until you select PTT and hold, or explicitly select Duplex.

Suggested mechanism: set `OPENAI_API_KEY` in the launcher's server environment
(do not put it in argv, browser storage, or a committed file). The deck reuses
`connector/voice/sidecar.mjs`'s OpenAI-compatible multipart STT transport. Without
the key, text controls still work and voice endpoints report unconfigured.
Optional server-only settings:

| Variable | Default |
| --- | --- |
| `VOICE_STT_ENDPOINT` | `https://api.openai.com/v1/audio/transcriptions` |
| `VOICE_STT_MODEL` | `gpt-4o-mini-transcribe` |
| `VOICE_TTS_ENDPOINT` | `https://api.openai.com/v1/audio/speech` |
| `VOICE_TTS_MODEL` | `gpt-4o-mini-tts` |
| `VOICE_TTS_VOICE` | `alloy` |
| `VOICE_TTS_SPEED` | `1.25` (finite number, clamped to `0.5..2.0`) |

Endpoints must be HTTPS and redirects are refused. `POST /api/voice/stt` takes
raw `audio/webm;codecs=opus` or native `audio/wav` (maximum 1 MB), transcribes server-side, and admits a
nonempty transcript of at most 4096 characters through the live chat control.
Its JSON includes `text` and the chat admission receipt. `POST /api/voice/tts`
takes JSON `{ "id": "retained-helper-message-id" }` and returns `audio/mpeg`;
it only speaks retained `cogent`/`assistant` replies in the pinned conversation,
never arbitrary browser-supplied text. Each route allows one in-flight request;
uploads have a five-second deadline and provider calls a 15-second deadline.
MP3 remains the default (also selectable with `"format":"mp3"`) for browser
`<audio>` clients. Add `"format":"pcm"` to stream raw 24 kHz signed 16-bit
little-endian mono PCM as `audio/pcm;rate=24000;channels=1;format=s16le` (no WAV
header). PCM chunks are forwarded as they arrive, with backpressure and no full
audio buffering. Both formats are bounded to 2 MB. Disconnects and the deadline
cancel upstream PCM; partial failures terminate the connection, not a successful
audio EOF. All voice responses are `no-store`.

For a global macOS hotkey inside unmodified vanilla Minecraft, see the
[macOS PTT companion](../macos-ptt/README.md). It uses the same pinned chat
endpoints, not a second adapter connection.

Hold the mic button (mouse/touch), or hold V while outside any editable field.
Release sends one turn; auto-release is ten seconds. V does not steal composer,
search, editable, or modified/repeated key input. WebM/Opus MediaRecorder and
microphone permission on the localhost secure context are required. Unsupported
browsers can keep using text. Blur, hidden page, pointer cancellation, and page
exit discard recordings and stop tracks; release before permission resolves
cannot leave a microphone running. A failed/uncertain admission is never retried
automatically.

TTS starts muted. Click `TTS muted` to opt into new streamed helper replies.
History/snapshots and duplicate messages are silent. Replies play serially
(at most five waiting); mute, new PTT, typed input submission, or Cancel stops
playback and discards late synthesis. Speech received during a voice turn is
not queued over the microphone. Playback failures, including browser autoplay
restrictions, leave the text reply available and show diagnostics.

## Verification and proof boundary

### Full-duplex WebRTC

The Voice selector has Off, PTT, and Duplex modes. Duplex continuously streams
your microphone to OpenAI Realtime with echo cancellation and noise suppression;
the live level meter shows local microphone energy. Spoken replies remain muted
until you opt in with the TTS button. Duplex stays live across blur/tab switches.
Off, page exit, lost mic, or a failed connection releases tracks, peer, data
channel and audio context. There is no automatic reconnect or replay; select
Duplex again to consent anew.

Click `Mic Mute · M` or press M outside editable fields in the focused Command
Deck to toggle the outbound Duplex audio tracks without closing WebRTC or
muting helper replies. The button shows `Mic muted · M` while muted, and this
choice persists across mode/session changes within the page. This is a page
hotkey, not a global Minecraft hotkey; switch back to the deck to use it.

Optional `Wake word (Pip)` (off by default) admits only completed Duplex
transcripts containing the standalone name Pip, case-insensitively, anywhere
in the utterance (for example, “Pip, follow me” or “come here, Pip”). Other
transcripts show `Ignored background speech (wake word: Pip)` in muted text
and are never replayed. PTT/text chat is unchanged. This is a local transcript
admission filter, not an acoustic wake detector: unmuted audio still streams
to the provider. Muting also rejects late transcripts while muted; it cannot
undo a chat turn already admitted.

Required invariant: barge-in interrupts speech, not Minecraft jobs. Server VAD
drives the shared `voice-companion/duplex.mjs` reducer: local playback gain is
zeroed immediately, `response.cancel` targets the speech response ID, and
`output_audio_buffer.clear` discards buffered audio. The barge-in indicator reads
“speech only”; job Stop/Cancel remains a separate, explicit chat/control action.
New helper speech is not started while you speak, and interrupted/queued speech
is discarded. Retained text remains available.

Suggested mechanism: `POST /api/voice/session` with JSON `{"consent":true}`
mints a 60-second OpenAI Realtime ephemeral credential server-side. The exact
configured loopback Origin (including port) and Host are mandatory; absent,
`null`, foreign or alternate localhost Origins are refused. Only the ephemeral
credential enters browser memory for the fixed OpenAI WebRTC SDP endpoint;
the permanent `OPENAI_API_KEY` never does. Duplex uses the fixed `gpt-realtime`
session/`marin` voice from `voice-companion/provider.mjs`, not the PTT endpoint
overrides above. Browser payloads cannot select a provider endpoint or model.

The session has no action tools or autonomous responses. Shared
`voice-companion/turns.mjs` dispatches completed transcripts once via
`POST /api/voice/turn` into the existing live, host-pinned chat control; an
explicit spoken Stop is an ordinary new instruction, not a VAD side effect.
Only new projected helper replies are requested as out-of-band, verbatim speech;
the audio model does not independently execute or confirm helper actions.
Speech generation is model-based, not a deterministic TTS/acoustic guarantee.
The mint credential expires after 60 seconds, while an established deck voice
session lasts at most 15 minutes/256 turns; then select Duplex again. Server
admission is bounded to eight live sessions, with single-use turn IDs consumed
before async chat admission, including failures. `/api/voice/end` revokes the
deck session; closing WebRTC stops the provider stream. All voice routes are
`no-store`, and no permanent credential or provider error body is projected.

### Offline checks

    node --test examples/aide-command-deck/test/preflight.test.mjs examples/aide-command-deck/test/launch-setup.test.mjs
    node --test examples/aide-command-deck/test/*.test.mjs
    npm --prefix connector test
    AIDE2_HARNESS_V4=/path/to/aide-harness-v4 node --test examples/aide-command-deck/test/*.test.mjs
    repopt doctor . --run-probes --quiz

The default suite runs offline real HTTP/WS + real Connector/Aide2Bridge fixtures,
safe-DOM execution tests and redaction/thread/escaping/buffer/cache regressions.
Launcher/preflight unit tests use injected transports/timers/pinning and local
temporary files: no sleeps, Playwright, provider calls, or live Paper required.
Voice tests use mocked STT/TTS/Realtime HTTP transports and browser media/audio
APIs, including VAD speech-only cancellation, once-only transcripts during pending
admissions, delayed permission/session responses, exact Origin, bounds, meter,
mute, serial audio drain, and cleanup controls. They do not prove live provider recognition quality or physical mic/
speaker acoustics, and require no inference credentials or network provider.
Timing assertions measure local chat admission (<15ms) and warmed loopback direct
admission (<50ms), not Speaker inference or Paper completion; host load affects
latency. The opt-in v4 test exercises the actual Controller and message-router
with a fake adapter and no inference. It proves shared history for deck/in-game
owner messages, not live model behavior, physical Minecraft movement or launch
readiness. CI runs the default suite in `driver-unit`.
