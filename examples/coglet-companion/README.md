# Trusted-local native Factory companion

This executable embeds Coglet's public Rust libraries and runs the **actual
Factory Wasm** through WAMR and `RuntimeService::run_next_database` /
`LocalFactoryGuest::command`. Source is pinned to
`07ac94f5b919dd612309089e67e3b69ee0921106`. It does not launch `cogletd`, widen its
JSON protocol, import upstream test support, use fixture features, or select AIDE.

## Hub turn steps

`CRAFTMAX_HUB_STEPS=1` makes the daemon report, while a Hub conversation turn is
open, each planner call (`plan`), rejected plan (`plan.check` with
`invalid_plan`) and finished operation as a `step` frame: a short operation
code, an optional error code and a duration, with no arguments or text. Set it
only when the Hub has Coglet `07ac94f5` (coglet#2201) or later. An older Hub
fails a turn that sends a step, and a Hub does not say which frames it knows, so
this is off by default. Softmax.app `rc46` predates it.

## Build and package

Prerequisites: Git, Rust **1.100.0** with `wasm32-wasip1`, a C compiler, CMake,
`curl`, `tar`, and Python 3 for the smoke. First build needs crates.io/GitHub:
WAMR's upstream build script fetches a pinned, checksum-verified source archive.

```sh
cd examples/coglet-companion
rustup target add --toolchain 1.100.0 wasm32-wasip1
# Optional offline/local source mirror; cloned, never edited or used in place:
COGLET_SOURCE=/absolute/path/to/coglet bash build.sh
cargo +1.100.0 check --locked
bash build.sh --release
python3 smoke.py --binary target/release/craftmax-coglet-companion
python3 guest_smoke.py
node host_smoke.mjs
# Deployable build: only copy this binary; guest bytes are embedded in it.
bash build.sh --release
# target/release/craftmax-coglet-companion
```

`build.sh` advances a clean cached source clone to the exact pinned revision,
fetching that commit only when absent locally. It refuses tracked or untracked
local edits before changing an existing checkout, and never compiles a fallback
revision if fetch fails. It builds the upstream locked guest, then the separately
locked native executable. `python3 test_build_source.py` exercises fresh, cached,
offline, dirty and missing-pin paths using real local Git repositories without
compiling guests.
Generated source/builds stay in ignored `.source/`, `.build/`, and `target/`.
Guest release builds use size optimization (`opt-level=z`), cross-crate LTO and
one codegen unit to reduce native
load/execution work without increasing any pinned guest budget. Fast's 50ms
wall gate still applies to normal event admission and execution; explicit bootstrap
uses a 1s Fast allowance for cold startup. A passing trial does
not waive intermittent deadline failures or qualify a product cutover.
For bounded setup-only timing after a release build, run
`python3 profile_native.py`. It compiles an isolated probe against the built,
pinned WAMR library and includes the clean upstream bridge unchanged. JSONL
separates runtime initialization, bytecode loading, fresh instance and exec-env
creation for cold, same-lease and A→B→A loads. The remainder includes byte copies,
allocation and eviction. The probe loads raw guest bytes but never executes guest
code, certifies policy admission, or changes the product timer/budgets. Run the
native smokes separately; setup timings are not product acceptance.

No generated fixture or conformance file participates in production. No external
Wasm or daemon path can be supplied at runtime. A rebuilt guest can have a new
code-derived owner; deployment code pins must agree on reopen.

The public `coglet-transform::rewrite` profile at this revision does not admit
`coglet_v0.db`. `src/normalize.rs` therefore adapts the pinned **production**
transform's private NaN canonicalizer (not the test helper). It only normalizes
floating-point producers and preserves imports. Actual Wasm/DB import admission
remains WAMR's responsibility. This does not claim upstream transform/publication
qualification or promotion authority.

## Slow planner JSON mode

The Minecraft guest keeps its `llm.complete` prompt/outbox ABI. Before gateway
admission, the companion translates only `minecraft-planner` requests to
`llm.chat` with `response_format: {"type":"json_object"}` on the existing
OpenAI-compatible HTTP route (including OpenRouter). The prompt and request IDs
are retained; returned `output.text` follows the existing `model.result` path.
Fast concierge, Factory and legacy completion requests are unchanged. No guest
manifest or retained setup migration is needed.

JSON mode requests syntactically valid objects from supporting providers; it is
not semantic Decision validation or a guarantee against truncation, refusal or
an incompatible custom endpoint/model. Existing guest validation still applies.
Slow chat sets explicit cache pricing and a 262144-byte serialized envelope
limit (the guest prompt stays bounded at 124000 bytes). Strict `json_schema` is
not used: it needs a closed skill-argument schema, and encoding open
`build_plan` data in strings would not constrain its braces.
This adds no retry of an uncertain HTTP send and changes no syntax retry budget.
Offline regression: `cargo +1.100.0 test --locked -p craftmax-coglet-companion
model_request --quiet` after building the real embedded guests with `build.sh`.
It uses a loopback HTTP fixture, not a live model or Minecraft server.

## Initialize once

```sh
./target/debug/craftmax-coglet-companion \
  --init --approve-bootstrap /absolute/path/to/NEW-state
```

The explicit flag authorizes only fresh local bootstrap, not an upgrade or
restoration. The state directory **must not exist**. Initialization uses the
Factory library's schema and typed catalog, the public approved-migration API,
and an empty-history-only restore verifier. It installs one trusted-local ticket
source policy before creating the runtime, and commits a real Wasm inspect step.
The output includes the exact migration digest, code hash and owner. Backups and
trial state are retained on success. A failed initialization removes only the
newly created state directory so explicit initialization can be retried; existing
state is never removed or silently reset. Cleanup failures are reported alongside
the original error. There is no default-success replay or migration verifier.

**Product guest setup change.** The Minecraft product guest manifest now also
subscribes to `world.surprise`. The guest's setup is pinned in its WAL, so a
product state directory initialized before this change is refused at reopen
(fail closed, no implicit migration or recreation). Such developer state is
disposable: move it aside and initialize a new state directory with `--init
--approve-bootstrap`. No retained product conversation or world authority is
carried across; the owner simply asks again.

The ticket source has a separate identity from the running Factory owner; using
the same source for initial inspection and runtime inbox wakes causes the pinned
runtime to reject reopen with `recovered source reservation reused`.

## Persistent HTTP/SSE daemon

After explicit initialization, run:

```sh
./target/release/craftmax-coglet-companion --daemon /absolute/path/to/state 127.0.0.1:8099
# Optional direct Fabric/Paper adapter (no Node relay):
CRAFTMAX_FABRIC_URL=ws://127.0.0.1:8765 ADAPTER_TOKEN_FILE=/private/adapter-token \
  ./target/release/craftmax-coglet-companion --daemon /absolute/path/to/state 127.0.0.1:8099
curl -N http://127.0.0.1:8099/api/stream
curl -H 'Content-Type: application/json' http://127.0.0.1:8099/api/command \
  -d '{"op":"chat","turn":"11111111111111111111111111111111","text":"Check my inventory"}'
```

The process keeps one thread-affine Factory DB/WAL owner, cached native guest
engines and Flight primitives in memory. HTTP never launches a per-turn child.
It refuses non-loopback binding, mismatched Host/Origin and bodies over 32 KiB.
Use the printed numeric listen address as the HTTP authority (port 0 selects a
free port). This is a trusted-local API, not a remote authentication service.

GET/POST `/api/settings` reads or patches daemon-local `planner_model`,
`realtime_stt_model`, and `wav_stt_model` overrides (8 KiB request limit).
The response contains `active`, environment-derived `defaults`, nullable
`overrides`, boolean-only `providers` readiness and `{id, available}` `presets`.
Unknown fields and invalid/unavailable model selections return 400; omitted
fields remain unchanged, while null or whitespace-only values restore defaults.
The daemon persists only model IDs in `model-settings.json` using an atomic
private-file replacement. Missing/corrupt settings fall back to defaults.
Updates affect the next planner/transcription request; an in-flight request or
PCM stream keeps its captured selection. Credentials/endpoints stay in the
process environment and never appear in the settings response or file.

GET `/health` returns owner health, PID, revision and paused state. POST
`/api/command` accepts a tagged, unknown-field-rejecting JSON command:

- `chat`, `voice`, `steer`: `turn` (32 lowercase hex) and `text` (1..4096 bytes).
  Voice accepts final ASR text; existing voice session/cleaning RPCs are unchanged.
  Chat/voice commit a product request; steer targets the existing turn.
- `voice_capture`: `turn` (32 lowercase hex). Capture/speech-start fences only
  matching pending concierge voice generations through Coglet barge-in. It
  does not pause admission, cancel the product, or call Fabric Stop; duplicate
  or retired-turn notifications are no-ops. Flightdeck sends it at ASR start
  and speech-start; external voice clients must send it themselves.
- `pause`, `stop`: `turn` and optional `body`. With Fabric configured, `body`
  is required and `mc.stop` is sent directly before awaiting serialized guest
  cancellation. New direct Fabric actions are fenced until `resume` with `turn`.
  Pause cancels the current guest job, not a resumable checkpoint; resume admits
  a new request and never replays cancelled work.
- `guest`: `request` is the existing typed JSONL envelope; this is the explicit
  compatibility path for model results, memory and guest receipts. It retains
  native source/kind/commit validation and trusted-local caller responsibility.
- `flight`: `command` is an existing Flight primitives envelope.
- `fabric_action`: `method` (`mc.*`), `body` (`h_*`), `args` object and
  `deadline_s` (1..60). This dispatches an explicit operator action, not a model
  decision inferred from text. Adapter authorization and world checks still apply.

GET `/api/stream` emits a `snapshot` followed by live `event`, `spend`, `memory`,
`build-plan`, `action`, `fabric.event`, `fabric.receipt` and
`fabric.disconnected` frames as applicable. Native journal usage is real;
unknown dollar cost remains null. The bounded 256-frame broadcast reports
`stream.gap` on slow-reader loss; there is no historical replay or Last-Event-ID
contract. Resynchronize from authoritative guest/world state after a gap.

This slice supplies resident execution and transport, not an autonomous LLM or
cross-guest action scheduler. The caller still delivers model results and
receipts through `guest` and explicitly selects Fabric actions. Neither startup,
reconnect nor process restart automatically dispatches retained effects. Fabric
uses one hello-authenticated WebSocket; disconnect/timeouts fail uncertain work
without reconnect/retry. Real Fabric world acceptance is separate from the
loopback wire integration test.

Run `CARGO_TARGET_DIR="$PWD/examples/coglet-companion/target" cargo test --locked
--release -p craftmax-coglet-companion --test daemon` from the repository root
after `build.sh --release`. Tests exercise real embedded guests, restart, SSE,
controls, direct WebSocket RPC, disconnect and absence of per-turn children.
Existing JSONL and Flightdeck launches remain unchanged.

## Minecraft voice response lifecycle

A committed `face.say` response ends the current conversational turn as soon as
speech is sent. It does not wait for the build's terminal receipt or the old
25-second post-speech idle window. The guest build, goal identity, progress and
Stop fences remain independent; subsequent speech travels as a proactive update.
A mood or planning report alone is not a spoken response. Rapid follow-ups still
enter Fast steering; Slow composes the edited build from the request transcript.
This removes the fixed post-acknowledgement delay, not provider/TTS latency, and
an acknowledgement is never evidence of placed blocks or world completion.

Offline regressions: `cargo test --locked -p craftmax-coglet-companion --bin
craftmax-coglet-companion daemon::face::turn_tests` (after the real guest build)
and `cargo test --locked -p craftmax-minecraft-product --test rapid_build_edits`.
These use authored decisions/Hub framing, not live models or acoustic acceptance.

## In-game chat

When the selected body's owner addresses it in Minecraft chat (`mc.heard`), the
daemon admits the line like typed Deck chat: a new request, or steering of the
active one, grounded on the snapshot captured with the line. Other bodies and
speakers are ignored, and nothing is admitted or queued for later while paused.
Replies take the same path as for typed chat (Deck and Face); they are not sent
back to Minecraft chat through `mc.reply`.

The one exception tells the owner why a line was ignored. If the companion is
paused (also after Stop), or the owner addressed a helper that is not selected,
that helper sends a fixed, moderated `mc.reply` line: press Resume, or pick this
helper in the Deck. No model is called, and Pause and selection stay as they
are. It is sent once per event and at most once every 10 seconds. Delegates and
other speakers get nothing, and one message that also names the selected helper
draws no complaint from the others. The not-selected line waits half a second to
establish that.

## JSONL protocol (private trusted-local process boundary)

Launch `craftmax-coglet-companion STATE_ROOT`. Stdin/stdout are one JSON object
per line, maximum 32,768 input bytes including newline. Only these envelope fields
are accepted; unknown operations/fields are errors. The caller chooses `id`,
which is echoed. Commands are serialized, with no network listener or signing
key. Diagnostics are stderr only. EOF exits. Oversized framing exits nonzero.

```json
{"id":1,"op":"boot"}
{"id":2,"op":"command","ticket":"f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1","command":{"op":"submit","request":{"target":"coglet:1111111111111111111111111111111111111111111111111111111111111111","base":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","goal":"bounded local change","expires_at":1000}}}
{"id":3,"op":"command","ticket":"f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1","command":{"op":"building"}}
{"id":4,"op":"reopen"}
{"id":5,"op":"command","ticket":"f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1","command":{"op":"result"}}
```

Success: `{"id":1,"ok":true,"result":...}`. Failure:
`{"id":1,"ok":false,"error":"..."}`. `boot` opens existing approved state;
`reopen` releases the original owner, reopens DB/WAL and reconciles publication
before checking the application pins. Restart requires an existing DB and WAL and
compares all published DB marker hashes to the public runtime history after
recovery; a missing or valid-but-older WAL is refused, never silently recreated.
This read-only audit is tied to the pinned upstream private marker schema.
A command error drops the owner; subsequent
commands refuse until explicit successful `boot`/`reopen`. An error is never
converted into a success or a new ticket. Boot/reopen failures also remain closed.

The command payload belongs to the upstream Factory application. Ticket IDs are
32 lowercase hex. Replies are **post-COMMIT records**, not provisional guest
returns or inferred work results. Identical mutations reuse immutable inbox
identity and the original receipt; `result` observes current committed state.
Upstream bounds apply (including 1,024 inbox messages and 32 bounded DB steps per
command); there is no silent compaction or rollover.

## Bounded additional guest embedding (increment, not a five-way router)

`build.sh` now also builds and embeds actual upstream Fast (`fast-loop-reference`),
Slow (`fast-loop-work`), Face, and Memory Wasm. Fresh initialization commits one
real WAMR step for each; Memory uses the public immutable inbox boundary and an
empty-corpus query. Existing Factory command/deployment semantics are unchanged.
No external action, LLM request, timer, or provider is dispatched.

After boot, normalized FSF input can be submitted to the **Fast** guest:

```json
{"id":6,"op":"event","guest":"fast","event":{"source":"hub:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","kind":"user.request","seq":1,"logical_time":1,"payload":{"intent":"new task"},"correlation_id":"11111111111111111111111111111111"}}
```

World observations/surprises require source
`surface:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`.
These are the upstream reference bindings, not authenticated remote identities.
The reply contains only committed journal effects, usage, status, and record hash.
The Fast WAL is reopened per operation, preserving its guest replay/custody state;
missing WALs fail closed. Errors latch the enclosing session closed until reopen.
Old Factory-only installations are not implicitly upgraded: event requires a guest
WAL created during fresh approved initialization.

The product guest also refuses a retained WAL whose initial setup differs from
the bundled revision. The supported upgrade is an explicit fresh deployment.
Stop any active helper in Minecraft, shut down its host, and keep the prior
state directory. Run `craftmax-coglet-companion --init --approve-bootstrap NEW_STATE_ROOT`
with a path that does not exist, then point the host to that deployment. For
Flightdeck, set `CRAFTMAX_STATE_ROOT` to a new directory and launch once with
`CRAFTMAX_INIT=1`. Retained jobs and effects are not replayed into the new state.

`python3 guest_smoke.py` uses the release executable and verifies five real
initial guest commits, actual `slow.route` emission, typed Slow `slow.intent`
producing `intent.report` / `slow.start`, and both replay fences after process
reopen. Normal event budgets are retained (Fast has a 50ms wall budget);
debug-native execution can exceed that budget and is not a reason to raise it.

`node host_smoke.mjs` exercises the real Node facade through Fast routing,
an explicitly authored Slow intent, Fast lease acquisition, Slow step and the
committed reference `body.advance` output. It does not dispatch it to Minecraft,
claim the authored plan came from an LLM, or claim Face/Memory event integration.
The bounded Node facade in `../flightdeck/coglet-host.mjs` selects the
release companion (override with `COGLET_BIN`), checks the revision and committed
journals before publishing structured outputs, retains a bounded trace, and
never retries uncertain operations. Its fast offline test is separate from
native evidence. It does not yet replace the Command Deck runtime.

Only trusted-local source/kind pairs are accepted. Slow permits `slow.intent`
and `slow.serving` from the pinned user hub and `slow.control` from Fast;
Fast permits the pinned Slow's `slow.start/step/release/resume/cancel`.
The operator authors plans; raw owner text is never treated as a typed plan.

This is **not yet connected five-guest product routing**: Fast's
`slow.route` carries the original event, whereas Slow accepts planner-authored
`slow.intent` with a typed mission/task reconciliation contract. No reviewed
Minecraft planner/skill binding supplies that translation. The host must not
invent Slow missions or pretend an emitted route was consumed. Face/Memory also
have separate inbox contracts; normalized FSF input to those targets is refused.
Upstream Fast still contains the reference counter policy and fixed body skill
bindings, not a qualified CraftMax policy. No body capability is dispatched.

## Minecraft product composition (separate from reference Fast/Slow)

`coglets/minecraft-product` is CraftMax-owned Rust policy embedded by `build.sh`.
`../flightdeck/native-product.mjs` pumps its committed `llm.complete`
requests through an injected host model port, then delivers completions back to
Wasm. Only installed `minecraft.act` outputs obtain an FSF body lease; the exact
Connector outcome returns to the guest before further inference. Owner-facing
text passes through the real Face guest. There is no canned success reply,
reference `body.advance` dispatch, or model-to-Connector shortcut. Model selection
and credentials remain host-only (`modelPort` injection or the existing live
model adapter/SSE helper); this does not replace Fast/Slow/Face/Factory settings.

```sh
cargo +1.100.0 test --locked --manifest-path ../../coglets/minecraft-product/Cargo.toml
node --test ../flightdeck/test/native-product*.test.mjs
node --test product_smoke.mjs
```

The first two are offline policy/transport checks. The optional smoke uses real
Wasm with an authored model port and fake adapter, not live inference or Paper.
It deliberately retains all guest wall gates: cold Fast bootstrap (and product
admission) can exceed 50ms on this host and fail closed. Such a failure is a
native acceptance blocker, not permission to raise budgets or retry effects.

## Scope and evidence

`python3 smoke.py` executes real init/submit/duplicate/building/trial/result,
DB/WAL reopen, process kill after a committed reply, and exact retained-state
readback. It also checks pre-boot rejection, unknown envelope fields, malformed
tickets, error latching, reinitialization refusal, configuration grant tampering,
and oversized input. It does **not** fabricate a completed task or a `done`
transition. The native host does not dispatch external actions.

This is a bounded embedding, not a production scheduler: bootstrap logical time
is 0 and this interface does not advance it, dispatch timers, run remote workers,
make LLM requests, sign completion certificates, promote code, or provide the
five-guest bridge. `queued`/`building`/`gate_running` are Factory ticket states,
not evidence that a build, gate, Minecraft action, or human approval happened.
Never expose this process to untrusted input as an authenticated ticket service.
## Authenticated recurring inbox increment

The pinned runtime retains the NativeEngine across managed inbox steps when the
schedule, code, budgets and guest-read profile are unchanged. This applies to
Coworld/Memory's authenticated receiver path, not `guests.rs`'s direct-event
cache. Upstream `managed_native_cache_tests` exercises 100 consecutive managed
receiver steps and clean WAL recovery; changed admission inputs still rebuild.
This avoids repeated native engine construction, not a demonstrated WAL replay
fix. Advisory memory timeouts/queue isolation remain outside this pin update.

Face and Memory now use the pinned runtime's existing DeviceHandler receiver,
not fabricated `runtime.inbox` events or per-message trace segmentation. The
trusted-local bootstrap provisions private random instance identities, exact
method grants and signed delegation (24-hour expiry, renewed on open/live
refresh through Coglet’s atomic retained receiver API without reviving revocation),
a signed root code patch, and the explicit per-guest kill switch. The receiver
validates source/event equality, materializes inbox rows/wakes, pauses, and runs
one managed native step while preserving the guest step counter and WAL. It
rechecks the retained code patch, ABI, provenance, manifest grants and kill
switch at execution. No socket, peer listener or public daemon API is added.

The build records the complete pinned tracked source tree using ADR-0035 tree
identity and provenance 2.0. Receiver restarts refuse missing WAL/authority and
unexecuted retained inbox work rather than attributing it to a fresh event.
Same-event managed-step receipt replay returns no redispatchable outputs,
including after restart. The original receipt remains in native custody.

`node host_smoke.mjs` additionally proves real recurring Face
`speech.speak_chunk`, recurring Memory query commits, and same-session/restarted
speech replay fences through Node. `cargo test --release --locked` tests the
native kill gate and admitted-before-executed inbox crash fence. These are still
bounded component proofs, not Minecraft planner/body-dispatch/product-cutover
acceptance. The original Factory DB/WAL composition is unchanged.
### Factory skill admission

Bundled skill pack catalogs and JavaScript bodies are embedded at compile time;
the installed companion does not need its build checkout to load them. Set
`CRAFTMAX_BUNDLED_SKILLS_DIR` to a runtime directory containing `packs/*.json`
and the catalog-ID-relative JavaScript files to explicitly replace the bundled
source. An invalid override fails startup rather than silently falling back.
`CRAFTMAX_SKILLS_DIR` independently selects the writable skill blob/outcome store
(default: `$HOME/.local/share/craftmax/skills`). Digest and schema checks still
apply to embedded and overridden skills.

Factory skill candidates (`js-sandbox-v1` packages under `skills/`) are
validated via `examples/coglet-companion/factory-runtime` (`trialSkill`) and
persisted through the `"skills"` (`memory.wasm`) guest rather than native
product guest events. Offline policy scoring (`gate.score {prediction,trace}`)
uses the pinned coglet-gate crate. Stop/custody fences remain binding across
interruptions, and user requests execute installed skills via `skill.run`.
### Resident product inspection

`GET /api/overview` returns the current authenticated adapter `server_session`,
`status.connected`, native product `status.busy`, latest helper `state`, observed
`bodies`, committed `chat` (`user`/`cogent` roles), `memory.world.builds`, and `native.factory.tasks`.
Unobserved/unavailable data is null. Factory tasks are read from the existing
native database; an empty list means that database was successfully queried.
`GET /api/trace` returns `entries` with durable contiguous `seq`, `kind: action`,
`phase: dispatch-attempt|result`, wire `id`, `op`, `body` and `args` (call target/arguments, args omitted above 4 KiB), `status`, `source`, and `receipt`.
Dispatch attempts sync before adapter I/O. Missing results remain uncertain.

`POST /api/chat` accepts `{ "text": "…", "steering": false }` (4096-byte text
limit). It returns top-level `ok`, `steering`, and `correlation_id` after native
commit. While busy, omitted `steering` selects native steering automatically. For explicit steering use `steering:true` and the active `correlation_id` (omitting
it selects the current active turn). Admission is not completion. All endpoints
use the same loopback Host/Origin and request-size checks as `/api/command`.
Flightdeck forwards their bytes without maintaining runtime state.

The Minecraft product guest's committed model requests now reach the existing
native `coglet-llm` HTTP provider and durable gateway. Set `CRAFTMAX_MODEL_URL` to
an OpenAI-compatible completion endpoint, `CRAFTMAX_MODEL` to its deployment
model, and supply `CRAFTMAX_MODEL_KEY` privately in the daemon environment.
Existing `OPENAI_BASE_URL`, `LLM_MODEL`/`OPENAI_MODEL`, and `OPENAI_API_KEY`
configuration is also supported. The provider accepts HTTPS or numeric loopback HTTP for offline fixtures. No
model configuration means unavailable planning, never simulated success.
Committed `minecraft.act` operations reach the existing Fabric RPC transport;
the original wire result feeds the native guest's receipt barrier. Unsupported
host-local operations remain unavailable. No child processes or uncertain-send
retries are used. Restart recovers native chat and durable wire traces, but never
resumes effects from retained history. Live adapter state must be observed anew.

Offline native/proxy acceptance (no live model or physical Minecraft claim):

```sh
bash examples/coglet-companion/build.sh --release
COGLET_BIN="$PWD/examples/coglet-companion/target/release/craftmax-coglet-companion" \
  node --test examples/flightdeck/test/resident-product.test.mjs
```

The Factory companion CI job runs this after the real guest/native release build.
