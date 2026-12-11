# Worker notes
- BQ-3: `evals/build-quality/PAPER.md` owns fixture scope/setup.
- Restart/wake: Deck README; named WAL scope, no custody reset; pending≠terminal.
- Terminal wake test: Node24, `AIDE2_HARNESS_V4=../aide-harness-v4 node --test examples/aide-command-deck/test/terminal-wake.integration.mjs`; PR36 harness. Stop intent/cleanup pending≠terminal.
- Routes: `connector/skill-controller.README.md`; Node≠Paper. Trace: `examples/aide-command-deck/test/trace.test.mjs`; local≠adapter.
- Fabric claims default OFF; boundary fixtures: `enforce-claims=true`. Creative opt-in retains protection. Bubbles: owner-only before spawn, nonpersistent; mocks≠visual proof. HUD: ActionBar packet, not system-chat overlay.
- Profiles: strip metadata, latch revocation, cancel with Stop receipts.
- ExpectedDelta: `connector/README.md`, `connector/test/expected-delta*.test.mjs`.
- Required: `docs/runbooks/build-quality-note-continuity.md#repaired-main-integration-instructions`.
- Required: `docs/runbooks/build-quality-note-continuity.md#worker-relocated-2026-12-11`; relocated verbatim, all remain active.

- CB-4: `minds/design/critique.README.md`; custody abort, four ordered identity-bound PNGs, recorded-only/no drift refresh.
- Creative: live `capabilities.creative === true` skips source/chests only; retain hand/preview/digest/bottom-up support/reach/receipts; survival needs source. Tests: `driver/test/creative-build-source.test.mjs minds/test/build-creative.test.js`.
- SDK hello: plain bad_args retry once/same socket; pose opt-in.
- Clear: `connector/area-clear.README.md`, `--suite optional`; floor before reads/flight, cap/fallback parity. `clearAir`: authorized loaded no-op, not dig authority; recheck during flight. Sparse absence≠air; ≤32 exact receipts.

- Usage: `minds/model-port/USAGE.md` + tests, `driver/test/quickstart-usage-package.test.mjs`; preserve metering/replies/replay, Docker allowlist/writable `/usage`.
- Census: review identities; refresh changed modules only via `node driver/test-support/review-send-site-census.mjs --write-reviewed-snapshot`; tests never refresh.
- FSF: `node --test examples/aide-command-deck/test/fsf-*.test.mjs`; bind before start; opaque wire JSON preserves floats; leases: `fsf-body.md`.
- HUD: Deck `test/{hud-mirror,hud,voice-hud,ui}.test.mjs`, macos-ptt `test/*hud*.test.mjs`; cap48, successful-write events, reconnect/turn fences; Node≠Paper.


- Grounding: admission commits tokens; pin receipt epoch/route/owner/thread; only host shown labels receipts.
- Required: [fixture notes](../../docs/worker-fixture-notes.md).

- Pose: fresh owner-only/OUTLINE, loaded entity index. Pin queued chat socket+Player/menu-view identity through callbacks; release view tokens by identity. Presence epoch retains coalesced quit/return, separate from Stop. Restrictive reply presence+Stop epochs reach native post-moderation display.

## Required invariants

- Required: `project.md`, `judge.md`, `session-gotchas.md`; never repair recordings, reconstruct tapes or pass `notRun`.
- Synthesis: `skills/cogent/README.md`, `connector/ticket-sink.mjs`. Default proof needs act+host objective checks; preserve requiredOps, compound prose refuses pre-effect.
- Security/schema: `docs/adr/001-connector-security.md`; redact credentials, no env logs. Update `spec/v0.1/` schemas/examples/codes together (Node22+/networknt draft2020-12). Product sends require trusted `textSafety`; raw probes use fixture-client. Guard: extracted-kit + `driver/test/text-safety.test.mjs`; review AST before census refresh.
- Boundaries `project.md`; acceptance `judge.md`; setup/resume/unknown-write reconciliation and failure triage: `session-gotchas.md`. Never repair recordings/reconstruct tapes/count `notRun` as pass.
- Skills: `skills/cogent/README.md`; sink `connector/ticket-sink.mjs`. Keep requiredOps; refuse compound prose pre-effect. Default proof: act+host objectives; build/haul world proof. Retrieval≠authority.
- `docs/adr/001-connector-security.md`: redact credentials/no env logs. `spec/v0.1/` schemas/examples/codes together (Node22+/networknt2020-12). Sends need trusted `textSafety`; raw probes: fixture-client. Test extracted-kit + `driver/test/text-safety.test.mjs`; AST review before census refresh.

- Text #71 (policy in `project.md`): shared `~/.craftmax-text-safety`, no tool templates; validate before next()/last-hop, session/body ABA fences. Logical≠wire IDs; click≠revocation lease; `too_late` terminal/no retry. Facts only, live recovery producer, non-demo packs/vocabulary fail closed. `product-owner-wall` pre-effect clarification/receipts/nested core; receive faults latch flush.
- Uncertain POST/transfers/text never retry (`connector/README.md`). Trusted delegation envelope + final admission, durable grants/immediate revocation; preserve parked work, never replay uncertainty (`docs/ideas/wayfolk-owner-delegation.md`).
- Ratchet: `scripts/file_size_ratchet.py`, `CONTRIBUTING.md#source-size-ratchet`; source<=1000/minds500, shrink-only, checker/tests before npm. Install driver/minds/evals; `CRAFTMAX_GATE_BASE`=base SHA. Full: fresh owned Paper/jobs consent. Physical skip only prose; bad refs/unknown paths fail closed. Model faults: trace→prompt/schema/grounding+eval, never regex routing or weakened safety/auth. actionlint; no runner context in job-env.

## Paper, transport and clients

- Paper: `AGENTS.md`, `demo/run.sh [--hold]`; owned cleanup/ports, retain all suites/action deadlines and bounded watchdogs. Tailnet+WHITELIST≠auth; no Git secrets. Conformance `connector-endpoint.mjs` bridges locally; production remote-WSS policy stays. Fabric: `demo/fabric-server.md`.
- Conformance: drain initial state, await RCON before marker; structural comparisons/per-slot reads (SNBT truncates). Paper1.21.8 `lock` lowercase, summons `+0.5`. Separate protection jar. Resolve live inventories after final snapshot/access/deadline gates.
- Kit: tunnels down/unaddressed/unrouted; retain network-none/cap-drop. Sight: predicate-wait; draining misses in-flight states.

- Creative digging: `BlockWorld.breakMillis`=1ms/next tick under `creative-helper=true`; survival guards/timing unchanged. `CreativeDigTimingTest`: config/core cadence≠Paper latency.
- `BlockWork`: tick/post-protection generation/cancel checks; count-only hand edits need `sendEquipmentChange`. TaskRunner `stuck`: monotonic 3s. Give: pure StackSlots.transfer, post-callback inventory rechecks; TransferInteraction skips UI only, not protection; full storage never writes/drops. Collection needs delivery capabilities; close controller before Stop grading (follow renewal).
- Menu: fence window/choices; cancel bottom/shift/number/drop/drag; Stop online/offline. Driver `ws`1s handshake destroys TCP/wakes requests, no retry.
- Opening: persist identity/policy, rotate stop/delegation epochs; clean both latches/reset audit baseline. Retain `CRAFTMAX_CLOSE_EVIDENCE`. Tokens/runtime closure/optional/limit fences: `docs/demo/wire.md`.
- TLS (`OutboxTest`/`SecureEndpointTest`): ordered drain<2s; encrypted replacement blocked despite pongs. Drain/force-close250ms, independent close, one pending ping. NDJSON one line/write + TCP_NODELAY; preserve drain/close tests. WSS: `demo/close-diagnostic.md`; image socket-only EPIPE: `ops/image/PRODUCT.md`.
- Runtime: `connector/runtime/README.md`; arm lease in the ready-consuming turn; retain watchdog/SDK pins.


- Palette: `minds/core/build.README.md`; canonical JSON, frozen RGB/membership/survival. `creative-palette.test.js`, `BuildPaletteTest`, `--suite build`, `scripts/test-palette-packaging.py`.
- Grounding: `minds/README.md`; session+sequence receipts, trusted typed hints/owner aliases only. Text: `minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js`, `evals/{replies,limits}/`; owner-wide reservations/Stop, pre-effect ACK/unsent retirement.
- Programs: `minds/test/{programs,program-owner}.test.js`; floor-cell goto receipts, parse before kit/claim gates, kill/exhaustion latch, reject FIFOs. Learning/privacy/expiry: `minds/programs/LEARNING.md`.

- Required: `docs/runbooks/build-quality-recovery-notes.md`.

- Craft/furnace slots/intents/conservation/writer fencing: `minds/crafting/{README,furnace.README}.md`; empty fuel may burn. AIDE `mc_recipe`: `connector/data/README.md`, offline version-pinned graph; plans use hypothetical stock/stations, never world authority. Low-eye visibility≠action LOS: basement nearest-first cuts, bounded ground inspection for walking occlusion, never blind digs.
- `adapter/recipes.md`: opt-in plain recipes, 2x2/table/stonecutter, detached cooking, coal/charcoal capacity, atomic output≠native furnace parity. `driver/smoke/recipes-paper.test.mjs` on/off; `no_workstation` needs schema+generated declarations.

## Physical and replay acceptance

- Replay: `evals/replay/README.md`, `docs/evidence/replay-aggregate-b6.md`. Census≠execution≠world; all-ID/both-class journals/exact guarded commands, no failed prefixes. Tapes outside Git/artifacts; offline/late-reply fences. Linux/shared lease; pin scene/results/plot/pose/health, final NBT clone. CI ceil(chars/4)+doctor.
- Product: `evals/replies/story-map.json`, `evals/stories/product-*.mjs`. Private AgentSession/both classes; Stop before inference/quotas; receipt/audit/client/world proof, intact corpus, fail-closed capture/restock. Reviewed ask/decline else redirect; numeric `until`, request→envelope, act→result.
- Stories: `evals/test/replay-roof.test.mjs`, `small-jobs-product`, `product-owner-replies`. Roof200: both classes/Paper/fill_area/shown-receipt rate. Pre-effect host/script captures, checkpoints/ACK IDs, parent fsync before effects, late-receipt fences/source assertions; failed/private prefixes≠pass. Retain DirectMindHost/core Stop/replan captures/product text gates.
- `evals/replay/README.md`, `docs/evidence/replay-aggregate-b6.md`: census≠execution≠world pass; all-ID/both-class journals + exact guarded commands, exclude failed prefixes. Private tapes outside Git/artifacts; offline/late-reply fences. World: Linux/shared lease, pinned scenes/results/plot/pose/health, final NBT clone. Check CI ceil(chars/4) budget + doctor.
- Product replay: `evals/replies/story-map.json`, `evals/stories/product-*.mjs`; private AgentSession/both classes, Stop before inference/quotas, receipt/audit/client/world proof, intact corpus, fail-closed capture/restock. Reviewed ask/decline else redirect; numeric `until`, request→envelope, act→result.
- Physical stories: `evals/test/replay-roof.test.mjs`, `small-jobs-product`, `product-owner-replies`. Roof200: both classes/Paper/fill_area/shown receipts. Keep pre-effect host/script captures, checkpoints/ACKs, real parent fsync before effects, late-receipt/source guards and DirectMindHost/core Stop/replan/text gates. Private/failed prefixes≠world pass.
- Guard/team/mine: `minds/core/{guard,team,mine}.README.md`; `claim-fixture.mjs` pins live radius8/bounds. CB-3 encrypted hop: transparent `FaultProxy`, TLS verified. Fresh walking reconnect, whole-cell reach; `--only walk-mine` quarry only. Real visitor exit/re-entry; `helper-guard` pre-effect receipts/late-reply fence; `--run-ready`≠readiness.
- Basement/cargo/mesh acceptance: `project.md`, `minds/core/basement.README.md`; native evidence, no synthetic qualification.
- `connector/README.md`: `--suite wire-log` final-attempt audit equality, uncertainty≠receipt; separate log/endpoint examples. Hour (`#actual-wall-hour-measurement`): `paper:hour`3600s/`verify-hour.mjs`, smoke≠hour; detached durable host/every-exit raw evidence commit/push, not worker lease; no text bypass/retry.

- Ops: `ops/{timeline,inspector,fleet,load,metrics,oncall}/README.md`, `project.md`; trusted journals/digests/native proof.


- Preemption: `connector/owner-preemption.README.md`; cancel goal/tasks → producer fence → terminal Stop → replacement. Proven pre-send text refusals release only their own reservation; uncertain sends retain it. Regress Cancel → same target with a fresh shown receipt.

## Suggested mechanisms

- Pip: outgoing ID-bearing `mc.*`≠notifications; feedback ignores seq, canonicalizes scenario IDs/retains causality. `action-outcome`≠receipt. `transport-closed` once/authenticated generation, not deliberate stop/drain. Suppress only open owned AIDE teardown sockets.
- Pip E2E: `evals/pip-e2e/README.md`; `node --test evals/test/pip-e2e*.test.mjs`. Fixture≠live. Owned host/usage/EULA; after bridge stop, RCON `helper status` disconnected/idle. Publish digests only; no raw traces/keys in Actions.

- Gateway: `connector/gateway/README.md`; `node scripts/test-pack-connector.mjs` (Node24+): isolated package. Keep host links/text ledgers; mirror `cogentGuides` in `docs/cogent-guide.md`.
- Coglet village CI: `coglets/`, `driver/`, `connector/`, `minds/`, `spec/`, own workflow; otherwise manual dispatch. Align Rust caches with `check.py`; local-runtime/SDK qualifier share `host/target`.
- CB-3: `connector/creative-build.README.md`. Validate CB-1 part-label SHA-256 before projection; bind world cells/source/bounds into approval. AIDE cap4096; wire caps unchanged. Paginate receipts; retain failed IDs/fresh recovery. Serialize deliveries; scoped Stop fences successors, bare Stop bypasses held work/full cache. Test connector/driver + owned Paper; pace fixture queries.

- `scripts/check.sh fast|full`; `scripts/check.sh secrets IMAGE.tar`; `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs` (CVEs #212).
- Minds tests: `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`. Villager: offline guard, coordinate-backed directions/citations; validate `packs/demo-town`, run `node --test minds/villager/` and `node evals/villager/run.mjs` (minds deps/offline guard). `CRAFTMAX_ISOLATION_PAPER=1` proves foreign isolation.
- MCP: `driver/test/mcp.test.mjs`, `--suite mcp --suite examples`; real SDK stdio/schema constraints/text gate; close fixture connector before mutation, verify Mineflayer/RCON separately. AIDE/FL-3 + scale: `project.md`, `ops/aide-scale/README.md`; ack≠completion, cgroup includes bwrap children, retain failures/stops.

- Image: `ops/image/PRODUCT.md`; AIDE2/v4 Node24.12, controller lock, dereference pinned links; Paper≠synthetic, socket-only EPIPE.
- Custody: `minds/memory/custody.README.md`. Status/stock bypass accept/drain; synchronous stock only (query also emits state). Reconnect/resume request fresh state. Controls fence epochs/outbox before stop; recheck after reentrant authorization.
- Owner-offline stops every family; explicit resume required. Confirmed cancel releases context, not ledger/IDs; test cross-family successors.
- D1b: six real CLIs, never hash-only refresh. Small-jobs: pre-effect follow/collect/give captures; receive faults latch flush; close fences late receipts.

- Fast-loop: `examples/aide-fast-loop/DAEMON.md`; canonical-spec tests. Reserve owner/body before discovery; concurrent commands (Stop too) refuse/no queue. Idle Stop accepts stale observations. Hash local daemon.
- Clear: `connector/area-clear.README.md`; authorize reads/check generic+op receipts. Allay preflight: hypothetical feet/eye reach+first-hit LOS, not collision alone; rank remaining coverage/elevation/distance, recheck arrival. Creative clear_area only: ≤8 protected cells/tick, steady hover; keep survival timing/per-cell guards/cap96. Paper20x10x20: radius16; reinstall SDK after schema edits.
- Scan: rank air with stone; retain support at cap256.

## Deck voice

- PCM TTS: pre-EOF, ≤2MB, cancel reads on disconnect/deadline, hide provider errors; MP3 buffered. Deck `test/voice-pcm.test.mjs`: offline≠acoustic latency.
- Deck offline: `*.test.mjs`; private v4: `v4.integration.mjs`.

- PCM: forward pre-EOF, ≤2MB, cancel on disconnect/deadline, hide provider errors; buffer MP3. `node --test examples/aide-command-deck/test/voice-pcm.test.mjs`: lifecycle≠acoustics.


- Deck: `test/{progress,inspector,ui}.test.mjs`; counts≠ACKs. Select tab before expanding; only visible Errors read. Self-contained UI/ARIA: README#ui-module-ownership.
- PTT: `examples/macos-ptt/README.md`+tests; smoke≠acoustics. Display-only partials, release-bound chat/≤400ms final; identity/focus fences/no retry. Denied Speech/cloud: WAV≤1MB/server-only keys. Silent reconnect snapshots; loss cancels. Signals/EOF→timed SIGKILL; atomic lock/no blind PID kill.
- Activity: 8 public text/tool events; window-scoped counts, byte truncation, unknown slow-loop counts. Pair Controller/relay; retain repeated tool starts. Tests: deck `test/{activity,ui}.test.mjs`.


- Deck UI ownership/tests: `examples/aide-command-deck/README.md#ui-module-ownership`. Inventory epoch fences live inventory/snapshots/helper ABA, not position-only updates. POST fetch/body timeout65s is uncertain; never auto-retry.
- PTT: `examples/macos-ptt/README.md`, tests; smoke≠acoustics. Partials display-only until release: ≤1.5s final wait, latest nonempty transcript else same-turn WAV≤1MB; cloud uses WAV. Fence late callbacks/focus/permission. No retry; server-only keys. Silent reconnect snapshots; loss cancels turns. Signals/EOF + timed SIGKILL; atomic lock, no blind PID kill.
- Activity: eight public text/tool events; window-scoped builder counts, explicit byte truncation, unknown slow-loop counts. Pair Controller/relay, retain repeated starts. Deck `test/{activity,ui}.test.mjs`.
- Deck: `connector/paper/command-deck.md`; Node24.12+, `AIDE2_HARNESS_V4`. Pin thread/body/owner; no shadow hello/turn lock. Recorded Pi≠world.
- Voice: deck README; server-only keys/pinned chat/opt-in replies/no replay. Fence cancel/late audio/permission by response ID; close tracks/context. Mute audio-track `enabled` after late permission too, independent of TTS/jobs. Pip completed-turn gate consumes ignored IDs≠acoustic privacy. `outcome.mjs` inner status owns stream/boot code/note chips; RPC/follow≠completion.

- CB-5: `adapter/preview.md`; owner-bound revocable approval, scoped cleanup, bare Stop, retained uncertainty; no kit ghosts.
- BQ evidence: `evals/build-quality/README.md`; refused/question may lack a target. Match specified target properties to world state; identifier-only receipts never attest property transitions.
- BQ entrance: inspect recessed planes; sealed frames separate enclosed interior/exterior. Narrow doorway lintels need material below both jamb tops, not ground-level infill or roof-only planes. Guard: `node --test evals/build-quality/test/capture.test.mjs`.

- Deck/World-Memory integration: fresh command queries≠voice prewarm; strip only flat app `landmark` metadata, never receipt-confirmed mutations.
- Deck local-auto: opt-in+marker; custody/presence revokes work; original owner/Stop-epoch cancellation survives presence loss only; no model epochs.

- Homestead: `skills/cogent/README.md`; pure Node tests are not Paper qualification.