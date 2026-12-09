# Worker notes
- Deck boot Stop: `test/native-stop-races.test.mjs`; CI `factory-companion.yml` runs native restart+Paper.
- Native Deck: optional body, owned routes/prefixes, fenced voice/HUD; Deck `test/{native-helper-selection,multi-helper,owner-services}.test.mjs`.
- SDK hello: plain bad_args retry once/same socket; pose opt-in.
- FSF: `fsf-body.md`, `test/fsf-*.test.mjs`; bind pre-start, preserve floats/epochs, no replay. Mutations reserve until terminal/Stop/body.gone; Follow60s. Transport loss retains uncertainty; reads release. Inventory pins route/epoch/seq, traces owned routes. Paper HUD needs exact shown; validate IDs early.
- BQ-3: `evals/build-quality/PAPER.md`; restart preserves named WAL/custody; pending≠terminal. Owner uses ended protocol; RCON test owns port/reporter.
- Fabric claims OFF; fixtures: `enforce-claims=true`. Creative retains protection. Bubbles: owner-only/pre-spawn/nonpersistent; mocks≠visual proof. HUD: ActionBar, not system-chat overlay.
- FD-1: multi-helper mc_reply; prose stays in Deck. Pinned hello uses owned routes; mc_heard uses owner speaker.
- Profiles: strip metadata, latch revocation, cancel with Stop receipts.
- ExpectedDelta: `connector/README.md`, `connector/test/expected-delta*.test.mjs`.
- Required: `docs/runbooks/build-quality-note-continuity.md#repaired-main-integration-instructions`.
- Required: `docs/runbooks/build-quality-note-continuity.md#worker-relocated-2026-12-11`; relocated verbatim, all remain active.

- CB-4: `minds/design/critique.README.md`; custody abort, four ordered identity-bound PNGs, recorded-only/no drift refresh.
- Creative: live `capabilities.creative === true` skips source/chests only; retain hand/preview/digest/bottom-up support/reach/receipts; survival needs source. Tests: `driver/test/creative-build-source.test.mjs minds/test/build-creative.test.js`.
- Clear: `--suite optional`; recheck after probes/before move (`AreaApproachWorkTest`); loaded clearAir is no dig authority, recheck mid-flight. Sparse absence≠air; ≤32 exact receipts.

- Usage: `minds/model-port/USAGE.md`, `driver/test/quickstart-usage-package.test.mjs`; preserve metering/replies/replay, Docker allowlist/writable `/usage`.
- Census: review AST/import/call deltas; refresh changed modules with `driver/test-support/review-send-site-census.mjs`.
- HUD: Deck `test/{hud-mirror,hud,voice-hud,ui}.test.mjs`, macos-ptt `test/*hud*.test.mjs`; cap48, successful-write events, reconnect/turn fences; Node≠Paper.

- Grounding: commit tokens on admission; pin receipt epoch/route/owner/thread; host marks shown.
- Required: [fixture notes](../../docs/worker-fixture-notes.md).

- Pose: fresh owner-only OUTLINE/loaded index. Pin queued socket+Player/menu-view through callbacks; identity-release tokens. Presence epoch retains quit/return, separate Stop; both reach native post-moderation display.

## Required invariants

- Boundaries `project.md`; acceptance `judge.md`; setup/resume/unknown-write reconciliation/triage `session-gotchas.md`. Never repair recordings/reconstruct tapes/count `notRun` as pass.
- Skills: `skills/cogent/README.md`; sink `connector/ticket-sink.mjs`. Keep requiredOps; refuse compound prose pre-effect. Proof: act+host objectives; build/haul world proof. Retrieval≠authority.
- `docs/adr/001-connector-security.md`: redact credentials/no env logs. `spec/v0.1/` schemas/examples/codes together (Node22+/networknt2020-12). Sends need trusted `textSafety`; raw probes: fixture-client. Test extracted-kit + `driver/test/text-safety.test.mjs`; AST review before census refresh.

- Text #71 (policy in `project.md`): shared `~/.craftmax-text-safety`, no tool templates; validate before next()/last-hop, session/body ABA fences. Logical≠wire IDs; click≠revocation lease; `too_late` terminal/no retry. Facts only, live recovery producer, non-demo packs/vocabulary fail closed. `product-owner-wall` pre-effect clarification/receipts/nested core; receive faults latch flush.
- Never retry uncertain POST/transfers/text (`connector/README.md`). Delegation: trusted envelope/final admission, durable grants/immediate revocation, preserve parked work (`docs/ideas/wayfolk-owner-delegation.md`).
- Ratchet: `scripts/file_size_ratchet.py`, `CONTRIBUTING.md#source-size-ratchet`; source≤1000/minds500/shrink-only. Install driver/minds/evals; `CRAFTMAX_GATE_BASE`=base SHA. Full: fresh owned Paper/jobs consent; only prose skips physical, bad refs/unknown paths refuse. Fix model traces/prompts/schema/grounding/evals, not regex or weaker safety/auth. actionlint; no runner in job-env.

## Paper, transport and clients

- Kit: tunnels down/unaddressed/unrouted; retain network-none/cap-drop. Sight: predicate-wait; draining misses in-flight states.
- Paper 26.4 migration: Java25/Gradle9.8, API `26.4.build.53-alpha`; `docs/evidence/paper-26.4-upgrade.md` records partial proof and the unpublished owner-bridge prerequisite. Keep historical evidence unchanged; compilation/native boot is not physical qualification.
- `demo/run.sh [--hold]` owns cleanup/ports; register cleanup before join, JDK before export; watchdog40m catalog/15m others, retain suites/deadlines. Nonloopback needs tailnet+WHITELIST≠auth. State `$CRAFTMAX_STATE/paper/plugins/CraftmaxAdapter`; homedir≠HOME, no secrets in Git. Viewer1.33.0≠Paper1.21.8. Fabric `demo/fabric-server.md`: proxy compression off (login race).
- Conformance: drain initial `mc.state`; await first RCON response before marker, compare structurally, read slots individually (whole-inventory SNBT truncates). Paper1.21.8 lowercase `lock`, integer summons center `+0.5`. Separate protection fixture `./gradlew jar`, never bundle in `craftmax-adapter.jar`. Resolve live inventories after final snapshot/access/deadline gates (tile replacement trap).
- `core/BlockWork`: recheck each tick/after protection callbacks with generation/cancel fences; count-only hand edits need `sendEquipmentChange` (63→64). `stuck`: TaskRunner 3s monotonic, not ticks. Give: pure StackSlots.transfer, recheck both inventories post-callback; TransferInteraction skips only helper-click UI, not protection; full owner storage never writes/drops. Product collection requires delivery capabilities; close controller before grading Stop (follow renewal).
- Menu: NBT name=`{type:"string",value:...}`, nullable HashedSlot `window_click.cursorItem`; fence window/choices, cancel bottom/shift/number/drop/drag; local Stop online/offline. Driver `ws`1s handshake destroys TCP/wakes requests, no retry.
- Opening restarts Paper: restore `open all` via fresh RCON before cleanup; canonical UUID cohorts. Retain phase/time/status/signal/error/output; `CRAFTMAX_CLOSE_EVIDENCE` logs. Kill/release clean both latches; pre-action audit baseline. Villager tokens echo; close runtime on transport/kill/policy replacement. Optional composites: `docs/demo/wire.md#optional-composites` owns bounds/deadlines/claim-visible reads; native commits/skips same tick, required give separate. Limits: idempotency before admission, audit refusals, full UTF-8 caps.
- TLS (`OutboxTest`/`SecureEndpointTest`): ordered drain<2s; encrypted replacement blocked despite pongs. Drain/force-close250ms, independent close, one pending ping. NDJSON one line/write + TCP_NODELAY; preserve drain/close tests. WSS: `demo/close-diagnostic.md`; image socket-only EPIPE: `ops/image/PRODUCT.md`.
- Connector/mesh: `connector/{README.md,runtime/README.md}`. `test_host_turn.py`: checkpoints, no timer/SDK/watchdog changes. SIGUSR1 stops/reaps; persist durable kill/cancellation. `poll_child` masks polls only, restores in `finally`, checks detachment; never mask DB/fsync/queues/waits or swallow `TimeoutExpired`; test locked `_poll`/`send`, EOF stderr. String hold IDs; revoke after fresh-generation health, no drain cancellation; ready lease≤grant + post-fsync fence. Expiry test: admit early, fsync entered<expiry≤released.
- Faults arm at `mc.state.task`; separate dedup/replay tests, live proxy controls/close tracking. Restart: force-load plots, jitter1–2s→2–4s (hello reset), recovery10s/no replay; rotate delegation epoch and story traces before SDK cap.
- Client transport/lifecycle/native profiles: `client-adapter/README.md`; enforce replay/permanent-quarantine/ownership/native-evidence fences. Scalar RCON: `inventory[0]`≠selected hand. Survival `client-adapter/survival-skills.md`.

- Paper: `AGENTS.md`, `demo/run.sh [--hold]`; retain deadlines/watchdogs. Tailnet/WHITELIST≠auth; no Git secrets. Fabric26.4/proxy3.5: `demo/fabric-server.md`. Await RCON; compare slots (SNBT truncates). Paper1.21.8: lowercase `lock`, summon `+0.5`, separate protection jar; gate inventory by snapshot/access/deadline.
- Creative digging: `creative-helper=true` → `BlockWorld.breakMillis` 1ms. `CreativeDigTimingTest`≠Paper.
- Blocks: Paper `mc.place.state` overrides facing. Fabric/client refuse it before effects. Paper `nearest_blocks` requires `include_state:true` for properties. Run `block-states-paper.test.mjs` on disposable survival and creative Paper with matching `CRAFTMAX_CREATIVE_HELPER`.
- `BlockWork`: tick/post-protection generation/cancel checks; count-only hand edits need `sendEquipmentChange`. TaskRunner `stuck`: monotonic 3s. Give: pure StackSlots.transfer, post-callback inventory rechecks; TransferInteraction skips UI only, not protection; full storage never writes/drops. Collection needs delivery capabilities; close controller before Stop grading (follow renewal).
- Menu: fence window/choices; cancel bottom/shift/number/drop/drag; Stop online/offline. Driver `ws`1s handshake destroys TCP/wakes requests, no retry.
- Opening: persist identity/policy, rotate stop/delegation epochs; clean both latches/reset audit baseline. Retain `CRAFTMAX_CLOSE_EVIDENCE`. Tokens/runtime closure/optional/limit fences: `docs/demo/wire.md`.
- TLS (`OutboxTest`/`SecureEndpointTest`): drain<2s; replacement blocked despite pongs; force-close250ms/independent close/one ping. NDJSON line/write+TCP_NODELAY, retain tests. WSS: `demo/close-diagnostic.md`; EPIPE: `ops/image/PRODUCT.md`.
- Runtime: `connector/runtime/README.md`; arm lease in the ready-consuming turn; retain watchdog/SDK pins.

- `minds/core/build.README.md`: frozen RGB/membership; survival intact. Tests: `creative-palette.test.js`, `BuildPaletteTest`, `--suite build`, `scripts/test-palette-packaging.py`. Dry: zero `mc.*`/scans; absent/stale stock unknown.
- Grounding: `minds/README.md`; session+sequence receipts, trusted typed hints/owner aliases only. Text: `minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js`, `evals/{replies,limits}/`; owner-wide reservations/Stop, pre-effect ACK/unsent retirement.
- Programs: `minds/test/{programs,program-owner}.test.js`; floor-cell goto receipts, parse before kit/claim gates, kill/exhaustion latch, reject FIFOs. Learning/privacy/expiry: `minds/programs/LEARNING.md`.

- Required: `docs/runbooks/build-quality-recovery-notes.md`.

- Craft/furnace slots/intents/conservation/writer fencing: `minds/crafting/{README,furnace.README}.md`; empty fuel may burn. AIDE `mc_recipe`: `connector/data/README.md`, offline version-pinned graph; plans use hypothetical stock/stations, never world authority. Low-eye visibility≠action LOS: basement nearest-first cuts, bounded ground inspection for walking occlusion, never blind digs.
- `adapter/recipes.md`: opt-in plain recipes, 2x2/table/stonecutter, detached cooking, coal/charcoal capacity, atomic output≠native furnace parity. `driver/smoke/recipes-paper.test.mjs` on/off; `no_workstation` needs schema+generated declarations.

## Physical and replay acceptance

- `evals/replay/README.md`, `docs/evidence/replay-aggregate-b6.md`: census≠execution≠world pass; all-ID/both-class journals + exact guarded commands, exclude failed prefixes. Private tapes outside Git/artifacts; offline/late-reply fences. World: Linux/shared lease, pinned scenes/results/plot/pose/health, final NBT clone. Check CI ceil(chars/4) budget + doctor.
- Product replay: `evals/replies/story-map.json`, `evals/stories/product-*.mjs`; private AgentSession/both classes, Stop before inference/quotas, receipt/audit/client/world proof, intact corpus, fail-closed capture/restock. Reviewed ask/decline else redirect; numeric `until`, request→envelope, act→result.
- Guard/team/mine: `minds/core/{guard,team,mine}.README.md`; claim fixture pins live radius8/bounds. CB-3 transparent FaultProxy/TLS. Fresh walking reconnect/whole-cell reach; walk-mine quarry only. Real visitor exit/re-entry, helper-guard pre-effect receipts/late-reply fence; run-ready≠readiness.
- Basement/cargo/mesh acceptance: `project.md`, `minds/core/basement.README.md`; native evidence, no synthetic qualification.
- `connector/README.md`: `--suite wire-log` final-attempt audit equality, uncertainty≠receipt; separate log/endpoint examples. Hour (`#actual-wall-hour-measurement`): `paper:hour`3600s/`verify-hour.mjs`, smoke≠hour; detached durable host/every-exit raw evidence commit/push, not worker lease; no text bypass/retry.

- Ops: `ops/{timeline,inspector,fleet,load,metrics,oncall}/README.md`, `project.md`; trusted journals/digests/native proof.

- Preemption: `connector/owner-preemption.README.md`; cancel→producer fence→terminal Stop→replacement. Pre-send refusal releases own reservation only; uncertainty retains. Regress Cancel→same target/fresh shown.

## Suggested mechanisms

- Pip: outgoing ID-bearing `mc.*`≠notifications. Feedback ignores envelope seq; canonical IDs retain causal links. Local `action-outcome`≠receipt. Count transport-close once/authenticated generation except deliberate stop/drain; suppress only open owned AIDE teardown sockets.
- Pip E2E: `evals/pip-e2e/README.md`; `node --test evals/test/pip-e2e*.test.mjs`. Fixture≠live. Live needs owned host/usage/EULA; after bridge stop, `helper status` must be disconnected/idle (RCON corroborates). Publish digests only, no raw traces/inference keys in Actions.

- Gateway: `connector/gateway/README.md`; Node24 `scripts/test-pack-connector.mjs`. Preserve host links/text ledgers; mirror cogentGuides.
- Coglet village CI: `coglets/`, `driver/`, `connector/`, `minds/`, `spec/`, own workflow; otherwise manual dispatch. Align Rust caches with `check.py`; local-runtime/SDK qualifier share `host/target`.
- CB-3: `connector/creative-build.README.md`; validate CB-1 part-label SHA-256 pre-projection; bind cells/source/bounds into digest/lease approval; bound recovery. AIDE cap4096/wire unchanged. Paginate receipts/retain failed IDs/fresh recovery. Serialize deliveries; scoped Stop fences successors, bare Stop bypasses held work/full cache. Test connector/driver+owned Paper; pace queries.

- `scripts/check.sh fast|full`; `scripts/check.sh secrets IMAGE.tar`; `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs` (CVEs #212).
- Minds tests: `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`. Villager: offline guard, coordinate-backed directions/citations; validate `packs/demo-town`, run `node --test minds/villager/` and `node evals/villager/run.mjs` (minds deps/offline guard). `CRAFTMAX_ISOLATION_PAPER=1` proves foreign isolation.
- MCP: `driver/test/mcp.test.mjs`, `--suite mcp --suite examples`; real SDK stdio/schema constraints/text gate; close fixture connector before mutation, verify Mineflayer/RCON separately. AIDE/FL-3 + scale: `project.md`, `ops/aide-scale/README.md`; ack≠completion, cgroup includes bwrap children, retain failures/stops.

- Image: `ops/image/PRODUCT.md`; AIDE2/v4 Node24.12, controller lock, dereference pinned links; Paper≠synthetic, socket-only EPIPE.
- Custody: `minds/memory/custody.README.md`. Status/stock bypass accept/drain; synchronous stock only (query also emits state). Reconnect/resume request fresh state. Controls fence epochs/outbox before stop; recheck after reentrant authorization.
- Owner-offline stops all families; explicit resume required. Confirmed cancel releases context but retains ledger/IDs; test cross-family successors.
- D1b: six real CLIs, never hash-only refresh. Small-jobs: pre-effect follow/collect/give captures; receive faults latch flush; close fences late receipts.

- Clear: `connector/area-clear.README.md`. Authorize reads/generic+op receipts; hypothetical feet/eyes/first-hit LOS; rank coverage/elevation/distance, recheck arrival. Finite endpoints after NO_PATH; stop on reach; Fabric real/hypothetical policy agrees. Creative clear_area≤8 protected cells/tick+hover; survival timing/guards/cap96 intact. Paper20x10x20:radius16; reinstall SDK post-schema.
- Scan: rank air with stone; retain support at cap256.

## Deck voice

- PCM pre-EOF ≤2MB; cancel reads on disconnect/deadline, redact provider errors. MP3 buffered. `test/voice-pcm.test.mjs`≠acoustic latency.

- Deck `test/{progress,inspector,ui}.test.mjs`: counts≠ACKs. Select tab before expanding; only visible Errors read. UI/ARIA: README#ui-module-ownership.

- Native Deck: README, `test/native-*.test.mjs`; release/`CRAFTMAX_INIT=1`. Node≠Paper/acoustics. Final Stop pins owner/route; reconnect drops old inventory.
- Native Paper: guest state ≤16 KiB, receipt ≤8 KiB with truncation marker. Full action trace. Prose proof needs adult custody and committed observation. Cold WAMR setup may time out.

- Inventory epochs fence snapshots/helper ABA; position updates preserve custody. POST timeout65s uncertain; never auto-retry.
- Voice: Deck README; pinned chat/server keys/opt-in/no replay; response-ID/late audio/permission fences, close tracks/context. Mute track `enabled` after late permission, independent TTS/jobs. Consume ignored Pip IDs≠privacy. `outcome.mjs` inner status owns chips; RPC/follow≠completion.
- PTT: `examples/macos-ptt/README.md`+tests; smoke≠acoustics. Partials display-only; release≤1.5s/latest nonempty else same-turn WAV≤1MB (cloud WAV). Fence callbacks/focus/permission; no retry/client keys. Silent reconnect/loss cancels. Signals/EOF+timed SIGKILL; atomic lock/no blind PID kill.
- Activity: 8 public text/tool events, windowed counts/byte caps/unknown slow loops, pair Controller/relay and repeated starts. `test/{activity,ui}.test.mjs`.

- CB-5: `adapter/preview.md`; owner-bound revocable approval, scoped cleanup, bare Stop, retained uncertainty; no kit ghosts.
- BQ evidence: `evals/build-quality/README.md`; refused/question may lack a target. Match specified target properties to world state; identifier-only receipts never attest property transitions.
- BQ entrance: inspect recesses; sealed frames divide inside/outside; narrow lintels need material below both jamb tops, not ground infill/roof-only. Guard: `node --test evals/build-quality/test/capture.test.mjs`.

- Deck/World-Memory: fresh command queries≠voice prewarm; strip only flat app `landmark` metadata; keep receipt-confirmed mutations.
- Deck local-auto: opt-in+marker; custody/presence revokes work. Only original owner/Stop-epoch cancellation survives presence loss; no model epochs.

- Homestead: `skills/cogent/README.md`; Node tests≠Paper qualification.
- Deck: retain model drafts across SSE/saves; sanitize IDs; rejoin never resumes work.
- Fabric/Paper epoch parity; observation-local snapshot fallback. Only owner Stop rotates stop_epoch.
- Cogent: `examples/cogent-e2e/EVIDENCE.md`; offline≠Paper.