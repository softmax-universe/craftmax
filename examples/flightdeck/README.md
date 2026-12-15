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

## Historical fixture documentation (not the active launcher)

The former composition is retained under `test-support/legacy-launch.mjs` solely
to qualify existing Minecraft adapters during the third migration slice. It is
not imported by `run.mjs`. The material below documents that fixture, not the
resident daemon UI. Legacy smoke/demo automation is not daemon acceptance.

# CraftMax Command Deck

A self-contained operator/observability sidecar for the native Coglet host.
`run.mjs` composes Connector, FSF ingress/body leases, the native Minecraft
product Wasm planner/catalog and committed Face output. No external
Controller, relay, workspace registry or orchestrator database is used.

## Required invariants

- One Connector, pinned owner and Deck thread. HTTP and addressed in-game owner
  chat enter the same native product; model results are inputs, never direct acts.
  Only committed guest effects reach FSF or Face. Local/uncertain transport
  outcomes cannot continue planning as if Minecraft succeeded.
- `Sidecar.pinThread(thread)` rejects foreign/unpinned message and busy-state
  events with diagnostics. A changed thread requires an explicit deck restart.
- The host pins `CRAFTMAX_OWNER` to an observed `p_...` ID. Set `CRAFTMAX_BODY`
  to an observed `h_...` ID to choose the starting helper, or omit it to select
  the first live owned helper. The roster shows only owned helpers on current
  routes. Change the lock while idle or prefix chat with a helper name to address
  it once. Each helper retains separate native state and lease identity.
  Connector schema, capability, pacing, text-safety and adapter moderation remain
  authoritative. Direct gameplay controls use the Connector.
- HTTP success means local admission, not model completion or world success.
  Chat admits immediately while idle; concurrent turns are explicitly refused,
  not silently queued or replayed. Controls stream their actual receipts. Never replay an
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

## Core concierge and turn latency

Build `bash examples/coglet-companion/build.sh --release` before running Deck
or `node --test --test-concurrency=4 examples/flightdeck/test/*.test.mjs`.
Flightdeck uses the same pinned native companion for `--flight-primitives`:
Coglet owns Fast prompt bounds, exchange history, clarification/Slow decisions,
one read-only factory-summary hop, admission and four-milestone latency ledger.
The Minecraft adapters project owner pose/goal, model-port requests and surface
rows only. Stop, owner/route fencing, moderation and final effect admission stay
in their existing Minecraft paths. The ledger is process-local, not recovery
or world-completion evidence; missing provider samples remain null. Idle owner
turns start a neutral Face acknowledgement if Fast is still pending at 250ms (also covering
Fast timeout/fallback); Face delivery never gates Slow and remains fenced by
Stop and helper custody. Creative reach recovery uses a radius-1 goto and retries
the unchanged action once, without relaxing adapter visibility or protection.

## Model-switch custody

Required instruction relocated verbatim from `.repopt/notes/worker.md` at b5f4183b92578ddbd93dd3f3af3b82d8d237165e; remains active:

- Deck models: reserve relay admissions until call.start; hold Speaker calls through reload/rollback readiness. Track all busy threads. Deck `test/{settings,relay}.test.mjs`.

## Architectural planning skills

The native `memory/skills` catalog exposes `expand_build_brief`,
`compose_site_plan` and `refine_build_details`, with category/tags and input/output
schemas in the Skills inspector. Factory source changes use the ordinary native
product build/restart path; this projection does not grant an execution bypass.

Required invariant: architectural briefs are advisory, never stock, claim,
visibility or completion evidence. The Slow planner is instructed to select a
brief/site skill on round one before placement, query unknown support silently,
then select a finishing pass after shell receipts. Explicit owner requirements
(including roofless builds) override aesthetic defaults. No keyword intent router
or location/material questionnaire is added.

Suggested mechanism: `expand_build_brief {}` creates a timber/stone default with
six material roles, framed 1×2 entrance, articulated roof, windows, porch and
furnishings. Optional style, palette, dimensions, facing, interior and roof refine
it. The observed owner-scoped World/Profile projection is passed at turn admission;
remembered materials/preferences remain advisory. `compose_site_plan` accepts
`zone_names` (landmark followed by 3–6 secondary zones), emits disjoint footprints
including overhangs, connecting paths, planting, lighting and work order. Without
an observed `{x,floor_y,z}` anchor it emits relative offsets only. Native results
persist across planner rounds and appear under Thought as a readable Build Plan;
skill selection is visible in Active Recall. Finishing checklists never mark cells
as placed; only normal adapter receipts can do that.

Offline coverage: `cargo test --locked --manifest-path
coglets/minecraft-product/Cargo.toml` and `node --test
examples/flightdeck/test/*.test.mjs`. Authored decisions prove policy and
projection, not live-model adherence or the appearance of a Paper build.

## Face presence

[Face presence & narrator](face-presence.md) projects live phases and bounded
milestones into the HUD pill, optional head bubble and Deck chat.

## Session trace

GET `/api/trace` returns `{thread,body,entries}` for the pinned session. GET
`/api/trace?format=md` renders the same interleaved observations as a compact
transcript. Both share the overview endpoint's exact loopback Host/Origin guards
and `no-store` policy. The header's Copy trace button copies Markdown; denied or
unavailable clipboard access displays selectable text locally, never HTML.

The trace retains at most 500 entries and 512 KiB of serialized entry JSON;
oversize payloads are explicitly omitted, and existing `sanitize` redacts secrets
before retention. Sequence and timestamp reflect observation order, not peer
clocks (history backfill retains its original message time separately). Repeated
unchanged history/task polls do not append new entries. Restart clears the trace.

Command `dispatch-attempt` is a pre-admission Connector observation, not proof of
execution. The later result retains its actual `source`: only `adapter` is an
authoritative receipt. Local disconnect/refusal never invents mutation counts.
Changed/skipped counts come only from adapter evidence arrays; missing evidence
is unknown, not zero. Duration measures observed dispatch-attempt to outcome.
The launcher observes every pinned-body Connector path, not only Controller bus
calls, and records `hud.update` after successful HUD RCON transport. This is
operator diagnostics, not a persistent audit or a proof of player-visible HUD.

Fast pure-Node coverage: `node --test examples/flightdeck/test/trace.test.mjs`.

## UI module ownership

The sidecar serves the Deck document and pinned Coglet Inspector modules from
the same loopback origin. The Inspector renders topology, coglet fields, Bus
events, Memory, Work, Factory, and Fast/Slow prompts. CraftMax supplies scoped
projections and adds causal highlighting to shared Bus event rows. The Minecraft
KB browser, Build Plan, gaze grounding, live chat and voice remain CraftMax panels.

- `ui-styles.mjs`: CSS and responsive layout.
- `ui-chat.mjs`: chat/composer markup, safe Markdown, action chips and chat events.
- `ui-telemetry.mjs`: header/loops/mission, selected-helper state, vitals and actions.
- `ui-settings.mjs`: helper controls, identity, selection and mobile drawer.
- `ui-running.mjs`: pinned Currently Working On summary and persistent right-pane tabs (Memory, Build Plan, Factory, Coglets & Bus, Prompts). Task details show goal, activity, progress and unique milestones; raw loop diagnostics and prompt layers live in persisted, initially closed Developer Details. Only the active panel scrolls; tab summaries remain in tooltips and badges update off-tab.
- `ui-build.mjs`: display-only union of helpers sharing the same build turn and owner, hydrated through `build_plan.collaborators` and updated by voxel deltas. Receipt states remain unchanged and steering always uses the selected body's original plan, never the union.
- Owner-facing inspection omits JSON export buttons without changing pinned upstream modules. Vitals use one compact line; Memory search opens from its persistent magnifier toggle. Chat retains one live HUD slot per helper instead of appending status history.
- `ui-messages.mjs`: messages, filters, errors and unread badges.
- `ui-dom.mjs`: shared text-only DOM helpers and retained details state.

The CraftMax fragments share the browser controller in `ui.mjs`.
`ui-inspector.mjs` projects Deck data into the shared Inspector. Its scope tracks
the server session, owner and selected helper. Publish only the sidecar's
sanitized projection.

The hash pin in `scripts/coglet-ui-observer-upstream.json` covers both the Inspector
and the modules used by Pip's observer. Run
`node scripts/sync-coglet-ui-observer.mjs` to check local bytes, or pass a Coglet
checkout as its sole argument to restore the pinned files from Git. Runtime
loads the checked-in copies.

Run `node --test examples/flightdeck/test/*.test.mjs` for Deck regressions.
With the browser setup from the Pip observer workflow, run
`node --test scripts/smoke-coglet/{audit,inspector}.browser.test.mjs`
for the Chromium checks.

## Suggested setup mechanism

Use Node 22+, the release companion built with
`bash examples/coglet-companion/build.sh --release`, and an owned Paper adapter.
See the companion README for the pinned Rust/WASI build prerequisites. The
launcher never starts Paper, spawns an owner or changes terrain during setup.

From the CraftMax root:

    npm --prefix connector ci
    npm --prefix driver ci
    npm --prefix minds ci --ignore-scripts
    export CRAFTMAX_STATE_ROOT=/private/persistent/native-deck
    export CRAFTMAX_INIT=1 # explicit fresh-only bootstrap; omit after first launch
    export LLM_MODEL=your-configured-model
    # OPENAI_API_KEY is supplied by your host's existing credential route.
    # OPENAI_BASE_URL may point at your existing OpenAI-compatible model gateway.
    export ADAPTER_TOKEN_FILE=/private/path/to/adapter.token
    export ADAPTER_URL=ws://127.0.0.1:25680
    export CRAFTMAX_BODY=h_observed_body # optional starting helper
    export CRAFTMAX_OWNER=p_observed_owner
    node examples/flightdeck/run.mjs

Open the printed `http://127.0.0.1:25800` URL. `COMMAND_DECK_PORT=0` selects a free
port. Join Paper and claim/spawn the helper normally. Obtain IDs from
trusted live discovery (not display names or account UUIDs). SIGINT/SIGTERM closes
the native companion, FSF bindings, HUD, Connector and SSE clients. Existing
native state is reopened, never deleted/reset after an uncertain failure.

If the companion reports that the retained product guest differs from the
bundled revision, stop the helper in Minecraft and shut down Flightdeck.
Keep the prior state directory. For an upgrade, start Flightdeck with
`CRAFTMAX_STATE_ROOT` pointing to a new directory and `CRAFTMAX_INIT=1`,
then omit `CRAFTMAX_INIT` on subsequent launches. The fresh deployment starts
with its own history and does not resume work from the previous deployment.

Settings → Models offers Fast/Slow/Factory selections from the host catalog
`CRAFTMAX_MODELS` (comma-separated), with optional
`CRAFTMAX_{FAST,SLOW,FACTORY}_MODEL` overrides. Choices persist privately in
`CRAFTMAX_STATE_ROOT/models.json`; `/api/models` never accepts keys or endpoints.
Fast handles tiny owner prompts and concierge speech, Slow plans Minecraft actions,
and Factory drafts skills. Face is not an independent model selection: legacy
`face` settings are ignored and legacy `native-face` requests use Fast.
Settings apply only to later model calls, not in-flight replies.

Face answers flow to chat/SSE and existing PTT/Duplex TTS. Optional RCON HUD sync
(`RCON_PORT`, `RCON_PASSWORD`) delivers only the player's PTT subtitles to ActionBar
and the adapter's owner-private TextDisplay bubble; no Minecraft acts use RCON.
Fast test: `node --test examples/flightdeck/test/native-launch.test.mjs`.
Real Wasm composition: `node examples/coglet-companion/product_smoke.mjs`.
These offline proofs do not claim live inference, acoustic or rendered Paper proof.

## Build consent, World-Memory and operator controls

The Deck runs only on the native Coglet host (`run.mjs`). Launch it locally with `scripts/demo-coglet.sh`.

### Factory patch API

Send JSON to `POST /api/factory/patches` with the exact Deck Origin while the
selected helper is live and idle. Supply a draft or request Factory-generated
planner guidance from the configured Factory model.

```json
{"generate_skill":"goto"}
```
```json
{"kind":"memory","target":"journal","op":"add","summary":"Record a local journal note","payload":{"text":"The east path ends at a spruce gate."}}
```

A skill `update` draft takes `payload.guidance` and applies advisory guidance
to the next planner prompt for the selected product session. The installed skill,
operation and argument contract remain fixed. A journal `add` commits the exact
text to the selected helper's native Memory index. Code promotion and other
unbound operations return rejected receipts. The Factory panel shows the
process-local proposal audit and settlement. The journal is separate from the
episodic timeline and prompt recall.


For trusted local creative/Command Deck sessions only, explicitly set
`CRAFTMAX_AUTO_APPROVE_BUILD=1` before launch to grant standing build consent
for the pinned owner. Off by default: other launchers and the normal connector
retain exact ghost-preview approval. The opt-in catalog instructs the builder
to use `approval: "local-auto"` with `mc_build` after the owner asks in chat/voice;
this marker is local policy, not a preview receipt. It starts a typed stock-backed
job immediately, not free creative inventory. Native claim, protection, reach,
support and stock checks still apply; the bounded controller planning envelope
is not a discovered claim or terrain map. Owner offline/identity changes, Stop,
body replacement and bridge/route changes revoke the lease. Stop cancels through
the controller; other direct controls are refused during a build. Poll
`mc_build_status`: only `done:true` means all cells are verified.

The loop strip attributes builder actions to FACTORY and Speaker/slow-loop
actions to SLOW, including `mc.fill_area`/`mc.build` aliases. FAST is reserved
for direct reflex/read routing, never a claim that a build finished in <50ms.

The cockpit has a persistent Current Task / Active Goal strip, HP/position/owner
and distance HUD, inventory sync, chat, running work, bus/actions and diagnostics.
At 1440px it is split-stage; at 900px it is compact; below 860px helper controls
move into an opaque focus-trapped drawer with a dismissible backdrop.

Optional persisted World-Memory (disabled unless `CRAFTMAX_WORLD` is set):

    export CRAFTMAX_WORLD=private-server-overworld
    # Optional; defaults to $AIDE_WORKSPACE/world-memory, NOT temporary relay storage.
    export CRAFTMAX_WORLD_MEMORY_DIR=/private/persistent/craftmax-world-memory

The host must supply a stable world/dimension identity and change it when changing
worlds; the adapter does not currently attest this identity. Never infer it from
model text or coordinates. Files are keyed by world + pinned owner (not helper),
written mode 0600, and survive Deck restarts. Different owners/worlds use separate
files; an invalid or mismatched file refuses startup rather than leaking context.
Do not reuse the same identity for different worlds or run concurrent writers.

The app adds `data.blackboard` alongside `data.owner` in `mc_state` for the pinned
helper only: the last 10 confirmed builds and up to 32 explicitly taught facts,
with bounded nearby/gaze candidates. It is advisory, never fresh visibility or
build/clear authority. Optional envelope `landmark:{name,kind}` on `mc_build`,
`mc_blueprint`, `mc_fill_area` and `mc_clear_area` names a structure; metadata is
stripped before native validation/transport. Typed builds record one job landmark
from confirmed placed/already-correct cells, including honest partial outcomes;
direct composite receipts update memory and confirmed clears shrink/remove builds.
`mc_remember {body,name,fact,at?:"here"|"gaze"}` is a local-only tool restricted
to the live pinned helper/owner. Use it only for explicit owner teaching; without
`at` it pins a fact, `here` uses the cached owner cell, and `gaze` requires a native
block target (never a ray estimate). No spatial database or Minecraft protocol
changes are involved. Native owner snapshots, action guards and preview approval
remain authoritative. Memory write errors surface as `world-memory-write-failed`
bridge status; no action or chat is retried because of a memory error.

Direct reflex controls: Follow owner, Go to observed owner XYZ, Stop, Inventory.
The operation's accepted ID links to streamed outcomes. `/api/history` retrieves
and projects public shared-thread history; it never sends history to the bridge.
Factory observation is read-only and optional when its SQLite store is absent.
Terminal transcript projections are cached; active transcripts remain live.

Model selection lives in the native model panel (`native-models.mjs`, `POST /api/models`).

Fast model/UI regression (no Paper or inference):
`node --test examples/flightdeck/test/native-launch.test.mjs examples/flightdeck/test/ui.test.mjs`.

Optional Paper ActionBar subtitles: configure both `RCON_PORT` and `RCON_PASSWORD`
in the launcher's environment (`MC_HOST` defaults to `127.0.0.1`). Without both,
the Deck works normally and opens no RCON connection. Keep these staff
credentials private in the launcher environment. The subtitle path sends
`helper hud <pinned-body>`. The action bar is blank when idle:
helper tasks, thoughts, movement, completion and Face replies never fill it.
On PTT key-down it immediately shows `🎙️ ▌`; partial speech fills `🎙️ words ▌`.
While PCM STT finalizes after key release, empty sending shows `🎙️ …` rather than blank.
The final transcript shows `🎙️ words` for 3.5 seconds, then clears to blank,
including after chat admission/client cleanup. New PTT input supersedes that hold.
Labels are sanitized, Unicode-safe and capped at 48 characters including the
microphone/cursor. Stalled listening/partials expire after three seconds; clients
refresh while held. Browser SpeechRecognition supplies optional live previews;
server STT still owns admission (browsers without it show listening then final).
Helper presence remains in the browser's roster/mission diagnostics, not the HUD.

The loopback-only `POST /api/voice/hud` hook accepts JSON `{state, text?, turn?}`:
`listening`, `partial`, `final`, `sent`, legacy `sending`, or `clear`.
Exact Host and Origin are required. The companion/browser supplies an opaque turn
ID, also sent in `X-CraftMax-Voice-Turn` on admission, to fence delayed HUD requests.
The same sanitized payload is mirrored once, ephemerally, as a `voice.hud` SSE
frame (no id, no chat, no snapshot retention) so Flightdeck shows a
`macos-ptt · Right ⌥` badge and the live partial words above the composer. The
preview never becomes a chat turn; it clears on `clear`, on chat admission, on a
snapshot/reconnect, or after 3.5 s without updates.

Look-and-Talk: on PTT key-down the prewarm `mc.query {what:'owner'}` records
`owner_snapshot.entity`. An unprefixed voice turn routes to that body only if it
is one of this owner's live helpers and the sample is fresh (<=30 s, taken no
earlier than 2 s before the press); a spoken name prefix always wins, and foreign,
non-helper, null or failed samples fall back to the selected helper. The selection
and Stop/cancel scope are unchanged.

The SLOW cell and mission strip show receipt-driven block progress for clear,
fill, blueprint, place, dig and collect. Planned blocks are the denominator;
only confirmed changed blocks count toward completion (a terminal receipt may
remain below 100%). Unknown plans display “progress unknown”, not success.
Running, Messages, Errors and Helper Vitals live in the collapsed top inspector.
Expand it with the toolbar button, drag the horizontal separator, or focus the
separator and use arrows/Home/End or Enter. Chat stays live below every tab;
short viewports can scroll the workspace to reach the composer.
Fast Node checks: `node --test examples/flightdeck/test/inspector.test.mjs`
and `node --test examples/flightdeck/test/progress.test.mjs`.

Successful HUD writes publish `hud.update` (`{text, source, at}`; source is
`voice` or `clear`) and project the text into `status.hud`. Command Deck
shows the current label in telemetry and compact `HUD · <text>` chips in Chat.
Identical labels, including refresh/reconnect writes, do not add duplicate chips;
clear is an empty string in the event and appears as `HUD · clear`. Failed writes
do not publish a displayed label. This mirrors the external HUD label, not
Minecraft micro-action status or proof that a player saw it.

Fast, dependency-free HUD regression: `node --test examples/flightdeck/test/hud.test.mjs`.
Click the phase/elapsed/activity line in the mission strip to open Introspection
inside Chat. It updates from builder sessions and the shared-thread slow loop,
retaining only eight tool events/public summaries per source. Private thinking,
prompts, tool arguments and results are not included in the activity feed.
Builder success/failure counts describe tool receipts in the recorded window,
not Minecraft completion; a truncated byte window is labeled partial. Slow-loop
notices contain starts only, so their completion counts remain unavailable.
The last-event age distinguishes quiet work from recent activity. Elapsed time
is session/task elapsed, not an inferred per-phase duration.

See also [Connector](../../connector/README.md)
for transport/owner-text custody. Do not attach two Connectors to one adapter:
a second adapter connection replaces the first.

## Local helper spawning

Set `CRAFTMAX_DECK_SPAWN=1` in the Deck launcher environment alongside
`RCON_PORT` and `RCON_PASSWORD`. Use an adapter WebSocket on the literal loopback address and
`MC_HOST=127.0.0.1` (the default) or `MC_HOST=::1` for RCON on the same server
host. Set `flightdeck-spawn: true` in Paper's adapter config or
`flightdeck-spawn=true` in Fabric's `adapter.properties`, and restart the
server and Deck. The Paper and Fabric demo launchers write the server opt-in
when started with `CRAFTMAX_DECK_SPAWN=1`. Set `max-helpers-per-owner` above the
current fleet size (`CRAFTMAX_MAX_HELPERS_PER_OWNER` with the demo launchers).
The owner pinned by `CRAFTMAX_OWNER` must be online with a selected live helper
so the Deck can read its authenticated owner state and capacity advertisement. Set
`CRAFTMAX_INIT=1` when the native Deck should initialize state for newly
spawned helpers and automatically switch to them.

**+ Helper** accepts Allay or Silicon Golem. The optional name is 1–16 ASCII
letters or digits and must be on the server's approved list. Leaving it blank
uses the first approved name. The Villager card is disabled because the
reference villager commands create unowned fixtures. The console hook resolves
the exact pinned wire owner, matches the adapter hello nonce and selected
helper's presence epoch, and applies native spawn policy, including capacity
consumed by unloaded helpers. The browser sends an exact-Origin JSON POST with
`kind` and optional `name`. Disabled or refused requests return
`403 spawn_unavailable`.

The Deck waits for a matching owned `body.appeared` from the authenticated
adapter before confirming the request. An owner presence change revokes a
pending spawn confirmation or target lock, including a quick logout and rejoin
that still appears online. The normal fleet stream supplies the new pill.
If confirmation expires, the Deck reports an unconfirmed request. Check the
live roster or server before requesting another spawn.

Run the fixtures with `node --test examples/flightdeck/test/helper-spawn.test.mjs`.

## Memory navigation and search

Click a Memory graph node to open its tab and focus search. The shared Memory
browser searches collapsed entry text within the active tab or across Timeline,
World & Builds, Skills, Profile and Updates. Copy selected section exports the
original sidecar projection.

The Minecraft KB graph node opens the Minecraft KB browser and focuses its
search form. The browser queries the bundled Java 26.4 reference through the
offline KB routes. References and remembered context are advisory.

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
| `VOICE_STT_LANGUAGE` | `en` (ISO-639-1 hint sent to STT; empty disables). Near-silent WAV captures (RMS < 0.003) return an empty transcript without calling the provider. |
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

Voice transcripts (including Duplex) and `/api/chat` turns with `source: "voice"`
carry per-turn Speaker guidance: 1–2 short, natural sentences, a direct
acknowledgement plus action or necessary clarification, without spoken IDs or
numeric coordinates. Typed chat is unchanged. This is model guidance, not an
enforced sentence limit or evidence of a measured latency reduction.

PTT key-down also sends a best-effort `POST /api/voice/prewarm` with empty JSON
`{}`. Exact loopback Host and Origin are required. The endpoint returns `202`
admission immediately, coalesces an in-flight read-only `mc.query owner` (two-second
deadline), and lets the adapter publish fresh owner/gaze state through normal
`mc.state` notifications. It does not admit chat, interrupt jobs, retry a miss,
or certify that state is fresh; recording and STT never wait for prewarm.

For a global macOS hotkey inside unmodified vanilla Minecraft, see the
[macOS PTT companion](../macos-ptt/README.md). It uses the same pinned chat
endpoints, not a second adapter connection.

Hold the mic button (mouse/touch), or hold V while outside any editable field.
Release sends one turn; the hold ceiling is 30 seconds (recording is bounded to
2 MB, a 5-second countdown shows in the last 5 s, and the key/pointer must be
physically released before PTT re-arms). While `Voice: PTT` is selected one muted
microphone track stays warm (`track.enabled=false` between holds) so the first
syllable is not clipped by a cold `getUserMedia`; it is stopped on `Voice: Off`
and `pagehide`. V does not steal composer,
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

    node --test examples/flightdeck/test/*.test.mjs
    npm --prefix connector test
    repopt doctor . --run-probes --quiz

The default suite runs offline real HTTP/WS + real Connector fixtures,
safe-DOM execution tests and redaction/thread/escaping/buffer/cache regressions.
Voice tests use mocked STT/TTS/Realtime HTTP transports and browser media/audio
APIs, including VAD speech-only cancellation, once-only transcripts during pending
admissions, delayed permission/session responses, exact Origin, bounds, meter,
mute, serial audio drain, and cleanup controls. They do not prove live provider recognition quality or physical mic/
speaker acoustics, and require no inference credentials or network provider.
Timing assertions measure local chat admission (<15ms) and warmed loopback direct
admission (<50ms), not Speaker inference or Paper completion; host load affects
latency. CI runs the default suite in `driver-unit`.
## Episodic Narrative Memory (`memory/timeline`)

The Fast Loop observer (`episodic-timeline.mjs`) diffs consecutive `mc.state` ticks and helper action receipts into a
bounded rolling timeline (default 100 entries, `CRAFTMAX_TIMELINE_LIMIT`): owner walking, explicit observed block changes,
gaze fixations (>= 2 s), helper actions, owner/Pip chat and presence. Rapid repeats coalesce into one summary entry
(walk 20 s, dig/place 15 s, gaze/action 30 s windows) so there is no 1 Hz spam. State persists under
`CRAFTMAX_STATE_ROOT/episodic-timeline/<sha256(owner,body)>.json` (atomic, 0600). `outcome.mjs` is fixture-only, so receipts are read locally.

Slow Loop recall: the native planner prompt gains a `recent_timeline` field (oldest first, with `ago_s`) so "what
happened recently?" is answered from observed facts only. It is advisory memory and never grants Minecraft authority.

Flightdeck: `/api/overview` carries `memory["memory/timeline"][body]`, SSE emits `memory.timeline`, and the Memory
panel shows narrative rows with expandable timestamps and a section JSON export. The coglet also appears in Coglets & Bus as a Memory node.

memory/world build registry (`build-registry.mjs`): completed `mc.fill_area`/`mc.place`/`mc.clear_area`/`mc.blueprint` adapter
receipts are recorded by the host (not the model) per owner under `<state>/build-registry/`: name, inclusive bounds, center,
floor_y, materials, doorway/notes, timestamp. Each change emits `memory.world` (`{timestamp, coglet:'memory/world', action,
summary}`) which feeds the Memory panel's update log, and the planner prompt gains a `world_memory` field (Slow L4) so the
helper knows its own structures without re-exploring. Bounds are advisory and never action authority.

## Memory panel tabs and Update Log

The Memory panel is organised in tabs, each with a color-coded count pill: Timeline, World & Builds, Skills, Profile
and Updates (selection persists in localStorage; arrow keys move between tabs). Skills render as one auto-collapsed
`<details>` row per skill (operation pill, name, installed/verified badge); expanding shows Version, Description,
Args schema and Verification. `memory-updates.mjs` diffs consecutive read-only projections per body (timeline, world,
skills, profile) into a bounded chronological log, exposed as `memory["memory/updates"]` and shown on the Updates tab
(timestamp, target memory coglet, summary and diff). It records observed mutations only and grants no
recall/write/action authority. DOM check: `node scripts/smoke-coglet/memory-ui.mjs [screenshot.png]`.

## Coworld World-Memory / Skill-Memory bridge

`coworld-memory.mjs` builds `memory.command` events for Coglet's coworld-scoped
Memory guest (`coglets/memory`, FSF-2/FSF-5). It is a trusted-local helper and
confers no authority; the embedding supplies host-authenticated Connector data
and the `deliver` path (labels and prior writes are not permission).

- `observeState(mc.state params)`: incremental voxel diffs from `data.scan`/`data.near`
  (air is explicit emptiness), chunked to 256 voxels, plus a ground-plane estimate.
  The local mirror advances only after the guest commits.
- `recordReceipt({id, op, result})`: only `done` receipts with `evidence.changed`
  become `verified_world` writes pinned to the action id; placements add one
  representative `agent_block` attribution per receipt. All changed voxels remain
  in the occupancy diff; attribution does not add a per-voxel guest replay loop.
- Native boot indexes CB-1 cow/castle-tower/tree declarative drafts, the CB-2
  palette, CB-3 controller metadata and the Cogent skill pack (digest-only; no loader).
  Confirmed `mc.blueprint` receipts also index bounded reusable relative voxel data.
  Indexed drafts do not approve a revision, promise stock or authorize placement.
- `onOutcome` (ExpectedDelta `stall_detected`) and `noteProgress` (goal watchdog)
  write `set_aside`; `lookupSkills` filters set-aside skills and falls back to a local
  index if the guest is unreachable. A CAS conflict fails the write and resyncs.

NativeProduct coalesces authenticated Paper state into the compiled `coworld`
guest, records adapter receipts, injects lookup results into planner context and
excludes set-aside actions from live admission. Boot restores the scoped safety
snapshot before indexing; observations remain advisory, not visibility grants.

Offline: `node --test examples/flightdeck/test/{coworld-memory,native-coworld}.test.mjs` (<2s).
Native qualification: build the release companion, then run
`node --test examples/flightdeck/test/coworld-native.test.mjs` (real Wasm + reopen; no Paper/live-model claim).