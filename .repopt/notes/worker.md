# Worker notes
- GOL01: native arrival/epochs required; classify the online owner on each endpoint and require the staff ACK before spawn. Both-class source-pinned capture: `docs/evidence/reply-filter/d2-227cd94-gol01-public.json`; GOL01 is executable, not measured. MIN03 remains deferred; subset≠full35 readiness. Reject unbound replay.

- Mandatory active instructions: [CI note continuity](../../docs/runbooks/pr86-ci-note-continuity.md#worker). All relocated instructions remain in force.
- Mandatory active instructions: [CI note continuity addendum](../../docs/runbooks/pr86-ci-note-continuity.md#worker-addendum-relocated-from-current-main-integration). All relocated instructions remain in force.
- BQ-3: `evals/build-quality/PAPER.md` owns fixture scope/setup.
- Restart/wake: Deck README; named WAL scope, no custody reset; pending≠terminal.
- Terminal wake test: Node24, `AIDE2_HARNESS_V4=../aide-harness-v4 node --test examples/aide-command-deck/test/terminal-wake.integration.mjs`; PR36 harness. Stop intent/cleanup pending≠terminal.
- Routes: `connector/skill-controller.README.md`; Node≠Paper. Trace: `examples/aide-command-deck/test/trace.test.mjs`; local≠adapter.
- Fabric claims default OFF; boundary fixtures: `enforce-claims=true`. Creative opt-in retains protection. Bubbles: owner-only before spawn, nonpersistent; mocks≠visual proof. HUD: ActionBar packet, not system-chat overlay.
- BQ-3 fixture scope/setup: `evals/build-quality/PAPER.md`. Restart/wake: Deck README; named WAL, no custody reset; pending≠terminal.
- Terminal wake: Node24, `AIDE2_HARNESS_V4=../aide-harness-v4 node --test examples/aide-command-deck/test/terminal-wake.integration.mjs`; pending≠terminal.
- Routes: `connector/skill-controller.README.md`; Node≠Paper. Deck trace: `test/trace.test.mjs`; local≠adapter.
- Fabric claims OFF; fixtures: `enforce-claims=true`. Creative retains protection. Bubbles: owner-only/pre-spawn/nonpersistent; mocks≠visual proof. HUD: ActionBar, not system-chat overlay.
- FD-1: multi-helper mc_reply; prose stays in Deck. Pinned hello uses owned routes; mc_heard uses owner speaker.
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

- Boundaries `project.md`; acceptance `judge.md`; setup/resume/unknown-write reconciliation/triage `session-gotchas.md`. Never repair recordings/reconstruct tapes/count `notRun` as pass.
- Skills: `skills/cogent/README.md`; sink `connector/ticket-sink.mjs`. Keep requiredOps; refuse compound prose pre-effect. Proof: act+host objectives; build/haul world proof. Retrieval≠authority.
- `docs/adr/001-connector-security.md`: redact credentials/no env logs. `spec/v0.1/` schemas/examples/codes together (Node22+/networknt2020-12). Sends need trusted `textSafety`; raw probes: fixture-client. Test extracted-kit + `driver/test/text-safety.test.mjs`; AST review before census refresh.

- Text #71 (policy in `project.md`): shared `~/.craftmax-text-safety`, no tool templates; validate before next()/last-hop, session/body ABA fences. Logical≠wire IDs; click≠revocation lease; `too_late` terminal/no retry. Facts only, live recovery producer, non-demo packs/vocabulary fail closed. `product-owner-wall` pre-effect clarification/receipts/nested core; receive faults latch flush.
- Uncertain POST/transfers/text never retry (`connector/README.md`). Trusted delegation envelope + final admission, durable grants/immediate revocation; preserve parked work, never replay uncertainty (`docs/ideas/wayfolk-owner-delegation.md`).
- `CONTRIBUTING.md#source-size-ratchet` (1000/minds500); `AGENTS.md` behavior rules. Fast: driver/minds/evals deps, exact `CRAFTMAX_GATE_BASE`. Owned Paper/jobs consent; unknown diff physical. actionlint; no runner context in job-env.
- Ratchet: `scripts/file_size_ratchet.py`; checker/tests before npm, shrink-only. Physical skip only prose; bad refs/unknown paths fail closed.

## Paper and adapter

- Mandatory reading before Paper/adapter work: `docs/runbooks/worker-paper-adapter.md`. All relocated safety and acceptance instructions remain active.
- Kit: tunnels down/unaddressed/unrouted; retain network-none/cap-drop. Sight: predicate-wait; draining misses in-flight states.

- Paper setup/cleanup/ports: `demo/run.sh [--hold]`, `AGENTS.md`; retain suite deadlines/watchdogs. Tailnet+WHITELIST≠auth; no Git secrets. Fabric26.4/proxy3.5 CLI: `demo/fabric-server.md`.
- Conformance: await RCON; compare slots individually (SNBT truncates). Paper1.21.8 lowercase `lock`, summons `+0.5`; separate protection jar. Resolve inventories after snapshot/access/deadline gates.
- Creative digging: `BlockWorld.breakMillis`=1ms/next tick under `creative-helper=true`; survival guards/timing unchanged. `CreativeDigTimingTest`: config/core cadence≠Paper latency.
- `BlockWork`: tick/post-protection generation/cancel checks; count-only hand edits need `sendEquipmentChange`. TaskRunner `stuck`: monotonic 3s. Give: pure StackSlots.transfer, post-callback inventory rechecks; TransferInteraction skips UI only, not protection; full storage never writes/drops. Collection needs delivery capabilities; close controller before Stop grading (follow renewal).
- Menu: fence window/choices; cancel bottom/shift/number/drop/drag; Stop online/offline. Driver `ws`1s handshake destroys TCP/wakes requests, no retry.
- Opening: persist identity/policy, rotate stop/delegation epochs; clean both latches/reset audit baseline. Retain `CRAFTMAX_CLOSE_EVIDENCE`. Tokens/runtime closure/optional/limit fences: `docs/demo/wire.md`.
- TLS (`OutboxTest`/`SecureEndpointTest`): ordered drain<2s; encrypted replacement blocked despite pongs. Drain/force-close250ms, independent close, one pending ping. NDJSON one line/write + TCP_NODELAY; preserve drain/close tests. WSS: `demo/close-diagnostic.md`; image socket-only EPIPE: `ops/image/PRODUCT.md`.
- Runtime: `connector/runtime/README.md`; arm lease in the ready-consuming turn; retain watchdog/SDK pins.

## Transport and runtime

- `minds/core/build.README.md`: frozen RGB/membership; survival intact. Tests: `creative-palette.test.js`, `BuildPaletteTest`, `--suite build`, `scripts/test-palette-packaging.py`. Dry: zero `mc.*`/scans; absent/stale stock unknown.
- Grounding: `minds/README.md`; session+sequence receipts, trusted typed hints/owner aliases only. Text: `minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js`, `evals/{replies,limits}/`; owner-wide reservations/Stop, pre-effect ACK/unsent retirement.
- Programs: `minds/test/{programs,program-owner}.test.js`; floor-cell goto receipts, parse before kit/claim gates, kill/exhaustion latch, reject FIFOs. Learning/privacy/expiry: `minds/programs/LEARNING.md`.

## Minds and custody
- Mandatory: `docs/runbooks/build-quality-recovery-notes.md`.
- Required: `docs/runbooks/build-quality-recovery-notes.md`.

- Craft/furnace slots/intents/conservation/writer fencing: `minds/crafting/{README,furnace.README}.md`; empty fuel may burn. AIDE `mc_recipe`: `connector/data/README.md`, offline version-pinned graph; plans use hypothetical stock/stations, never world authority. Low-eye visibility≠action LOS: basement nearest-first cuts, bounded ground inspection for walking occlusion, never blind digs.
- `adapter/recipes.md`: opt-in plain recipes, 2x2/table/stonecutter, detached cooking, coal/charcoal capacity, atomic output≠native furnace parity. `driver/smoke/recipes-paper.test.mjs` on/off; `no_workstation` needs schema+generated declarations.

## Physical, replay, operations and Deck acceptance

- Mandatory reading before physical/replay acceptance, exams, operations/commands, Deck/PTT/voice, CB-3/CB-5, BQ or World-Memory integration work: [active worker instructions](../../docs/runbooks/merge-note-physical-continuity.md#worker-instructions). All relocated safety invariants, exact commands and evidence restrictions remain active; relocation does not qualify recordings, fixtures or partial captures as physical success.
- `evals/replay/README.md`, `docs/evidence/replay-aggregate-b6.md`: census≠execution≠world pass; all-ID/both-class journals + exact guarded commands, exclude failed prefixes. Private tapes outside Git/artifacts; offline/late-reply fences. World: Linux/shared lease, pinned scenes/results/plot/pose/health, final NBT clone. Check CI ceil(chars/4) budget + doctor.
- Product replay: `evals/replies/story-map.json`, `evals/stories/product-*.mjs`; private AgentSession/both classes, Stop before inference/quotas, receipt/audit/client/world proof, intact corpus, fail-closed capture/restock. Reviewed ask/decline else redirect; numeric `until`, request→envelope, act→result.
- Physical stories: `evals/test/replay-roof.test.mjs`, `small-jobs-product`, `product-owner-replies`. Roof200: both classes/Paper/fill_area/shown receipts. Keep pre-effect host/script captures, checkpoints/ACKs, real parent fsync before effects, late-receipt/source guards and DirectMindHost/core Stop/replan/text gates. Private/failed prefixes≠world pass.
- Guard/team/mine: `minds/core/{guard,team,mine}.README.md`; `claim-fixture.mjs` pins live radius8/bounds. CB-3 encrypted hop: transparent `FaultProxy`, TLS verified. Fresh walking reconnect, whole-cell reach; `--only walk-mine` quarry only. Real visitor exit/re-entry; `helper-guard` pre-effect receipts/late-reply fence; `--run-ready`≠readiness.
- Basement/cargo/mesh acceptance: `project.md`, `minds/core/basement.README.md`; native evidence, no synthetic qualification.
- `connector/README.md`: `--suite wire-log` final-attempt audit equality, uncertainty≠receipt; separate log/endpoint examples. Hour (`#actual-wall-hour-measurement`): `paper:hour`3600s/`verify-hour.mjs`, smoke≠hour; detached durable host/every-exit raw evidence commit/push, not worker lease; no text bypass/retry.

- Ops: `ops/{timeline,inspector,fleet,load,metrics,oncall}/README.md`, `project.md`; trusted journals/digests/native proof.


- Preemption: `connector/owner-preemption.README.md`; cancel goal/tasks → producer fence → terminal Stop → replacement. Proven pre-send text refusals release only their own reservation; uncertain sends retain it. Regress Cancel → same target with a fresh shown receipt.

## Suggested mechanisms


- Gateway guides also mirror `docs/cogent-guide.md`; Village out-of-scope changes require manual dispatch. Packaging/CI rules above remain binding.
- CB-3: `connector/creative-build.README.md`. Trusted preview/digest/lease approval, paginated receipts; saturated-cache Stop reserve. Failed IDs retained, bounded fresh recovery. Serialize deliveries; Stop bypasses held work. Test connector/driver and owned Paper build; fixture queries paced.
- Gateway: `connector/gateway/README.md`; `node scripts/test-pack-connector.mjs` (Node24+): isolated package. Keep host links/text ledgers; mirror `cogentGuides` in `docs/cogent-guide.md`.
- Gateway: `connector/gateway/README.md`; Node24 `scripts/test-pack-connector.mjs`. Preserve host links/text ledgers; mirror cogentGuides.
- Coglet village CI: `coglets/`, `driver/`, `connector/`, `minds/`, `spec/`, own workflow; otherwise manual dispatch. Align Rust caches with `check.py`; local-runtime/SDK qualifier share `host/target`.
- CB-3: `connector/creative-build.README.md`. Validate CB-1 part-label SHA-256 before projection; bind world cells/source/bounds into approval. AIDE cap4096; wire caps unchanged. Paginate receipts; retain failed IDs/fresh recovery. Serialize deliveries; scoped Stop fences successors, bare Stop bypasses held work/full cache. Test connector/driver + owned Paper; pace fixture queries.

- `scripts/check.sh fast|full`; `scripts/check.sh secrets IMAGE.tar`; `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs` (CVEs #212).
- Minds tests: `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`. Villager: offline guard, coordinate-backed directions/citations; validate `packs/demo-town`, run `node --test minds/villager/` and `node evals/villager/run.mjs` (minds deps/offline guard). `CRAFTMAX_ISOLATION_PAPER=1` proves foreign isolation.
- MCP: `driver/test/mcp.test.mjs`, `--suite mcp --suite examples`; real SDK stdio/schema constraints/text gate; close fixture connector before mutation, verify Mineflayer/RCON separately. AIDE/FL-3 + scale: `project.md`, `ops/aide-scale/README.md`; ack≠completion, cgroup includes bwrap children, retain failures/stops.

- D1b: six real CLIs, never hash-only refresh. Small-jobs: pre-effect follow/collect/give captures; receive faults latch flush; close fences late receipts.

- Clear: `connector/area-clear.README.md`; authorize reads/check generic+op receipts. Allay preflight: hypothetical feet/eye reach+first-hit LOS, not collision alone; rank remaining coverage/elevation/distance, recheck arrival. Creative clear_area only: ≤8 protected cells/tick, steady hover; keep survival timing/per-cell guards/cap96. Paper20x10x20: radius16; reinstall SDK after schema edits.
- Scan: rank air with stone; retain support at cap256.

## Deck voice

- Mandatory active instructions: [Deck cap continuity](../../docs/runbooks/pr86-worker-deck-cap-continuity.md). All relocated instructions remain in force.
- PCM TTS: pre-EOF, ≤2MB, cancel reads on disconnect/deadline, hide provider errors; MP3 buffered. Deck `test/voice-pcm.test.mjs`: offline≠acoustic latency.
- Deck offline: `*.test.mjs`; private v4: `v4.integration.mjs`.



- Deck UI ownership/tests: `examples/aide-command-deck/README.md#ui-module-ownership`. Inventory epoch fences live inventory/snapshots/helper ABA, not position-only updates. POST fetch/body timeout65s is uncertain; never auto-retry.
- PTT: `examples/macos-ptt/README.md`, tests; smoke≠acoustics. Partials display-only until release: ≤1.5s final wait, latest nonempty transcript else same-turn WAV≤1MB; cloud uses WAV. Fence late callbacks/focus/permission. No retry; server-only keys. Silent reconnect snapshots; loss cancels turns. Signals/EOF + timed SIGKILL; atomic lock, no blind PID kill.
- Activity: eight public text/tool events; window-scoped builder counts, explicit byte truncation, unknown slow-loop counts. Pair Controller/relay, retain repeated starts. Deck `test/{activity,ui}.test.mjs`.
- Deck: `connector/paper/command-deck.md`; Node24.12+, `AIDE2_HARNESS_V4`. Pin thread/body/owner; no shadow hello/turn lock. Recorded Pi≠world.

- CB-5: `adapter/preview.md`; owner-bound revocable approval, scoped cleanup, bare Stop, retained uncertainty; no kit ghosts.
- BQ evidence: `evals/build-quality/README.md`; refused/question may lack a target. Match specified target properties to world state; identifier-only receipts never attest property transitions.
- BQ entrance: inspect recessed planes; sealed frames separate enclosed interior/exterior. Narrow doorway lintels need material below both jamb tops, not ground-level infill or roof-only planes. Guard: `node --test evals/build-quality/test/capture.test.mjs`.

- Deck/World-Memory integration: fresh command queries≠voice prewarm; strip only flat app `landmark` metadata, never receipt-confirmed mutations.
- Deck local-auto: opt-in+marker; custody/presence revokes work; original owner/Stop-epoch cancellation survives presence loss only; no model epochs.

- Fabric epochs match Paper; snapshot fallback is observation-local; only owner Stop rotates stop_epoch.
- Homestead: `skills/cogent/README.md`; pure Node tests are not Paper qualification.