# CraftMax worker notes

Owner: evals/owner/helper-ui.README.md.
Thin Flightdeck: `examples/flightdeck/README.md`; daemon:25801. JS orchestration deleted; historical Deck commands inactive. Transport smoke≠model/world/acoustic/train-readiness proof.
Flightdeck JS orchestration deleted; historical Deck commands inactive.
Commands/limits: `examples/flightdeck/README.md`; demo daemon:25801.
Transport smoke≠autonomous-model/world/acoustic/train-readiness proof.
Thin Flightdeck: `examples/flightdeck/README.md`; daemon:25801. Historical Deck commands inactive. Smoke≠model/world/acoustic/train-readiness proof.
Flightdeck JS orchestration deleted; old Deck commands inactive. Commands/limits: `examples/flightdeck/README.md`; demo owns daemon:25801. Smoke≠model/world/acoustic/train-readiness proof.

Owner: `evals/owner/helper-ui.README.md`.
Flightdeck JS deleted/old Deck inactive. Commands: `examples/flightdeck/README.md`; daemon:25801. Smoke≠model/world/acoustic/train proof.
- Actors: Rust tests; partial escalates, superseded=history. Admission≠terrain/model proof; JS stays deleted.
Boot: `node --test scripts/{demo-coglet,smoke-coglet-boot}.test.mjs`.
Flightdeck daemon UI: README; `test/daemon-flightdeck.test.mjs`.
Actor fixtures: `node --test examples/flightdeck/test/actor-*.test.mjs`.
- Fabric: `adapter/fabric/README.md`; `adapter/body-reflexes.md` (mock≠physical); cache: `demo/fabric-server.md`.
- Coglet #1007 shares retained journal payloads; preserve the 50ms product gate.
- Planner: 32 sequential actions + advisory `build_brief`; valid plans reset invalid retries. Product Cargo + native-product/model/coworld tests. Site/reach stalls retain core primitives; learned retirement intact. Blueprints/knowledge advisory: unknown≠air/support/permission. Mixed slots, isolated harvest. Regen knowledge: connector ci + `scripts/generate-product-knowledge.mjs`.
- Coglet pins: Cargo.toml/Cargo.lock; `scripts/coglet_pin.py`. Verify per CONTRIBUTING.md (R3 Wasm before host).
- Azalea: azalea-owner README.

- Pip: `docs/skills/pip-curriculum/SKILL.md`; independent verifySteer/verifyPivot, adapter-confirmed redirected/continuing blocks, role-tagged repairs, timed idle+terminal Stop, explicit follow cancellation. Reply-only recall exempts action latency; dispatch order survives cancelled-ID reuse.
- Demo world options and copy/spawn invariants: `demo/fabric-server.md#populated-worlds-and-snapshot-copies`. Low-level/CI stay flat; interactive Fabric defaults populated. Imports never overwrite an existing world.
- Model retries: `docs/runbooks/native-model-resilience.md` (offline tests). Planner prompt examples must deserialize as strict `Decision`: action is an object; only args_json is an encoded JSON string. `cargo test -p craftmax-minecraft-product --test output_contract` checks example-to-dispatch parity; it is not live latency proof.
- Native `admission_reply` commits before Slow; external `concierge_reply` is already spoken. Held-provider test: `COGLET_BIN=... node --test examples/flightdeck/test/resident-product.test.mjs` (not live Fabric timing).
- Native owner-follow dispatch: `product_loop/follow.rs` renews only adapter-confirmed five-second legs under the original flight/intent binding. Stop, steering, lost custody or uncertain receipts end renewal. `resident-follow.test.mjs` requires COGLET_BIN (loopback, not physical Fabric proof).
- Fabric mocks: both snapTo overloads.
- Model retries: `docs/runbooks/native-model-resilience.md` (offline tests).
- Legacy Fast JS fixtures are deleted; generic Fast policy belongs in Coglet.
- Creative approach geometry: `product_loop/approach.rs`; its Rust tests preserve unique clamped retry targets. Offline `bench-approach.test.mjs`; owned Fabric `driver/conformance/bench-approach.test.mjs` (not curriculum proof).

- Fabric: resolve `Block.updateFromNeighbourShapes` before `setBlock(..., UPDATE_ALL)`; connect new/existing neighbors. HUD auto-work text alone gets 20-tick idle grace; Face/Stop/privacy clear immediately. `CreativeAreaPlacementTest` + `FabricHudTest` are mocks, not live rendering.
- Pip suites and counts: `docs/skills/pip-curriculum/SKILL.md`. L6 requires run/episode-bound `verifyCoordination`; idle/chat is not world completion.

- Required: [worker continuity](../../docs/runbooks/realtime-stt-merge-worker-continuity.md), all instructions remain active.
- Required: [main integration continuity](../../docs/runbooks/realtime-stt-main-voice-continuity.md), all instructions remain active.

- Coglet pins: Cargo.toml/Cargo.lock + mirrors; `scripts/coglet_pin.py`; CONTRIBUTING.md (Wasm before host). Coglet #1007 shares retained journal payloads; preserve the 50ms product gate.
- Planner: 32 sequential acts + advisory `build_brief`; valid plans reset invalid retries. Cargo/native-product/model/coworld tests. Stalls retain core primitives/learned retirement. Unknown knowledge≠air/support/permission. Mixed slots, isolated harvest. Regen: connector ci + `scripts/generate-product-knowledge.mjs`.
- Azalea: azalea-owner README.
- Pip: `docs/skills/pip-curriculum/SKILL.md`; independent verifySteer/verifyPivot, adapter-confirmed redirected/continuing blocks, role-tagged repairs, timed idle/terminal Stop, explicit follow cancel. Reply-only recall exempts action latency; dispatch order survives cancelled-ID reuse.
- World/copy/spawn: `demo/fabric-server.md#populated-worlds-and-snapshot-copies`. Low-level/CI flat; interactive Fabric populated. Imports never overwrite worlds.
- Fabric mocks: both snapTo overloads.
- Retries: `docs/runbooks/native-model-resilience.md` (offline tests).
- Legacy Fast JS deleted; generic Fast in Coglet.
- Creative recovery: above cell, west at Y>=318; area stance unchanged. Offline `bench-approach.test.mjs`; physical `driver/conformance/bench-approach.test.mjs`≠curriculum.
- Fabric: resolve `Block.updateFromNeighbourShapes` before `setBlock(..., UPDATE_ALL)`; connect new/existing neighbors. HUD auto-work text alone gets 20-tick idle grace; Face/Stop/privacy immediate. `CreativeAreaPlacementTest`/`FabricHudTest`: mocks≠rendering.
- Pip counts: curriculum SKILL.md. L6: run/episode-bound `verifyCoordination`; idle/chat≠world pass.
- Required: [worker continuity](../../docs/runbooks/realtime-stt-merge-worker-continuity.md), all active.
- Required: [main integration continuity](../../docs/runbooks/realtime-stt-main-voice-continuity.md), all active.
- Required: [active preamble](../../docs/runbooks/pr86-successor-worker-preamble.md).
- Co-builder: confirm Stop before releasing regions; unknown retains fences. Delegate walkers nearby only. Creative replacement: break/use protected; no block entities/negative hardness.
## Invariants
- Boundaries `project.md`; acceptance `judge.md`; setup/resume/unknown-write `session-gotchas.md`. Never reconstruct/repair tapes or count `notRun` as pass.
- Protocol: update schemas/examples/codes together: `spec/v0.1/`. No credentials in argv/logs/Git (`docs/adr/001-connector-security.md`). Trusted textSafety + final owner/session/body/epoch admission mandatory even after reentrant callbacks.
- Never retry uncertain POSTs/transfers/text. Stop/custody loss fences producers before replacement; retain uncertainty/durable IDs until fresh-state reconciliation. Owner-offline stops every family; explicit resume required.
- Model fixes: traces/prompts/schemas/grounding/evals, never regex routers/weakened safety. Ratchet: <=1000 physical lines, <=500 minds; ceilings shrink only.
- Paper/native: owned physical execution required; Node/mock/replay/smoke/admission ACKs≠world/acoustic evidence. Retain failed prefixes/exact IDs/both replay classes.
## Refs
Required: [worker reference](../../docs/runbooks/role-note-reference/worker.md) (root-relative unless scoped), `docs/worker-fixture-notes.md`, `docs/runbooks/build-quality-recovery-notes.md`, `docs/runbooks/build-quality-note-continuity.md`. All active.
- Paper/setup/transport: `AGENTS.md`, `demo/close-diagnostic.md`; native clients: `client-adapter/README.md`; text: `minds/replies/`, `minds/reply-filter/README.md`.
- Build/crafting/clear: `minds/core/build.README.md`, `minds/crafting/{README,furnace.README}.md`, `connector/area-clear.README.md`.
- Deck/native/voice: `examples/flightdeck/README.md`, `examples/macos-ptt/README.md`; replay/product: `evals/replay/README.md`, `evals/replies/story-map.json`.
Pip gaze pads: point/episode-ID/default map/sync function; separate clear pads/object. `docs/skills/pip-curriculum/SKILL.md`; `node --test scripts/pip-curriculum/test/*.test.mjs`.
Readiness: `OPTIMIZE.md#flightdeck-readiness-and-terminal-diagnostics`; pinned companion; health≠admission/tests≠Paper.
## Face/voice
Face waits incl.startup bounded; timeout retains Slow handoff. Never retry uncertain speech. Stop aborts Face/pacing before guest cancel. PCM deadline releases hung busy lock. Offline: `node --test examples/flightdeck/test/daemon-flightdeck.test.mjs` (not Paper/live-model proof).
## Commands
Install driver(SDK prepare), minds/evals: `.github/workflows/repopt.yml`; connector for its tests. Node22+ (image/AIDE24). `CRAFTMAX_GATE_BASE`: exact base SHA.
- Hypotheses: `minds/memory/hypotheses.README.md` (offline advisory).
- `minds/core/build.README.md`: frozen RGB/membership; survival intact. Tests: `creative-palette.test.js`, `BuildPaletteTest`, `--suite build`, `scripts/test-palette-packaging.py`. Dry: zero `mc.*`/scans; absent/stale stock unknown.
- Grounding `minds/README.md`: session+sequence receipts; trusted typed hints/owner aliases only. Text: `minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js`, `evals/{replies,limits}/`; owner-wide reservations/Stop, pre-effect ACK/unsent retirement.
- Programs: `minds/test/{programs,program-owner}.test.js`; floor-cell goto receipts, parse before kit/claim gates, kill/exhaustion latch, reject FIFOs. Learning/privacy/expiry: `minds/programs/LEARNING.md`.
## Minds and custody
- Craft/furnace slots/intents/conservation/fencing: `minds/crafting/{README,furnace.README}.md`; empty fuel may burn. AIDE `mc_recipe`: `connector/data/README.md`, offline version-pinned graph; plans use hypothetical stock/stations, never world authority. Low-eye≠action LOS: basement nearest-first cuts; bounded ground inspection for occlusion, no blind digs.
- `adapter/recipes.md`: opt-in plain recipes, 2x2/table/stonecutter, detached cooking, coal/charcoal capacity, atomic output≠native furnace parity. `driver/smoke/recipes-paper.test.mjs` on/off; `no_workstation` needs schema+generated declarations.
## Physical/replay/ops/Deck
- Before physical/replay/exams/ops/Deck/PTT/voice/CB-3/CB-5/BQ/World-Memory: [active instructions](../../docs/runbooks/merge-note-physical-continuity.md#worker-instructions). All restrictions active; relocated fixtures/partial captures≠physical success.
- `evals/replay/README.md`, `docs/evidence/replay-aggregate-b6.md`: census≠execution≠world pass; all-ID/both-class journals + exact guarded commands, exclude failed prefixes. Private tapes outside Git/artifacts; offline/late-reply fences. World: Linux/shared lease, pinned scenes/results/plot/pose/health, final NBT clone. Check CI ceil(chars/4) budget + doctor.
- Product replay: `evals/replies/story-map.json`, `evals/stories/product-*.mjs`; private AgentSession/both classes, Stop before inference/quotas, receipt/audit/client/world proof, intact corpus, fail-closed capture/restock. Reviewed ask/decline else redirect; numeric `until`, request→envelope, act→result.
- Guard/team/mine: `minds/core/{guard,team,mine}.README.md`; claim fixture pins live radius8/bounds. CB-3 transparent FaultProxy/TLS. Fresh walking reconnect/whole-cell reach; walk-mine quarry only. Real visitor exit/re-entry, helper-guard pre-effect receipts/late-reply fence; run-ready≠readiness.
- Basement/cargo/mesh acceptance: `project.md`, `minds/core/basement.README.md`; native evidence, no synthetic proof.
- `connector/README.md`: `--suite wire-log` final-attempt audit equality, uncertainty≠receipt; separate log/endpoint examples. Hour (`#actual-wall-hour-measurement`): `paper:hour`3600s/`verify-hour.mjs`, smoke≠hour; detached durable host/every-exit raw evidence commit/push, not worker lease; no text bypass/retry.
- Ops: `ops/{timeline,inspector,fleet,load,metrics,oncall}/README.md`, `project.md`; trusted journals/digests/native proof.
- Preemption: `connector/owner-preemption.README.md`; cancel→producer fence→terminal Stop→replacement. Pre-send refusal releases own reservation only; uncertainty retains. Regress Cancel→same target/fresh shown.
## Mechanisms
- Scan: rank air with stone; retain support at cap256.

PTT: `daemon-ptt.test.mjs`; panels are process-local. `Telemetry::disconnected` clears connection/session/roster and selection; unit + resident/PTT tests cover it.

PTT routes: `daemon-ptt.test.mjs`; panel snapshots are bounded process-local UI only.
## Deck voice
- Required: [Dec12 worker continuity](../../docs/runbooks/pr86-dec12-worker-continuity.md), all active.
- Deck: counts≠ACKs; visible Errors only. Checks/pins: README. Retire context on owner transfer; publish after selection with inspector scope.
- PTT: `examples/macos-ptt/README.md`+tests; smoke≠acoustics. 24kHz PCM≤100ms → `/api/voice/pcm` → server-only Realtime STT. Server VAD (no slicing), 4o-transcribe/en/build vocabulary; direct HUD partials bypass companion/debounce. Release flushes uncommitted tail, joins finals, admits once. Bounded same-turn WAV fallback on STT failure; no admission retry. Fence callbacks/focus/permission; no client keys. Compile/signals: macOS CI.
- Activity: bounded public; `test/{activity,ui}.test.mjs`.

- Homestead: `skills/cogent/README.md`; offline/Node tests≠Paper qualification.
- Homestead: `skills/cogent/README.md`; Node≠Paper.
- BQ entrance: inspect recesses; sealed frames divide inside/outside; narrow lintels need material below both jamb tops, not ground/roof infill. `evals/build-quality/test/capture.test.mjs`.
- Deck local-auto: opt-in+marker; custody/presence revokes work. Only original owner/Stop-epoch cancel survives presence loss; no model epochs.
- Deck: retain drafts across SSE/saves; sanitize IDs; rejoin never resumes work.
- Fabric/Paper epoch parity; observation-local snapshot fallback. Only owner Stop rotates stop_epoch.
- Cogent: `examples/cogent-e2e/EVIDENCE.md`; offline≠Paper.
Merge groups retain full story scope/`complete-story-baseline`: `changes.full_suite=true` regardless of diff; PR smoke unchanged. Guard: `node --test evals/test/merge-group-story-baseline.test.mjs`.
- Surveys: `skills/cogent/README.md`; observed-only, no authority.
## Team
- Team: idle advertised bodies take X/Z-disjoint solid fill/protected clear parcels; hollow/dependent steps stay sequential. Confirm assigned-body Stop before replacement/overlapping native dispatch across bodies/turns. Wire receipts→registry; parcel outcomes→Slow.
- Voice ASR: helper names only, <=64 chars. Rich scene stays post-STT; prompt echoes reject admission. `connector/voice/README.md`.
- Required: `docs/runbooks/session-projections.md`.
- Fast `start` supersedes goals/queues/drafts/follow; `steer` adjusts. Retain late/superseded mutation evidence, not old authority. Latest input wins; reject repeated queries; follow≤5s. Goal/steering fixtures≠live/Paper.
- NUCR2: 506 frozen negatives (75 instruction/replan,12 offline Java DemoModerator). Local javac/java or JAVA_HOME/bin; no Gradle/download/server. `node --test evals/test/nucr-lock.test.mjs`. Append after current-pin validation only; retain original419-row byte hash.
- Census: `node scripts/check-send-site-membership.mjs`; register non-test modules (offline too), then run full AST census.
- Factory: `examples/coglet-companion/README.md`. Pin/tests; sandbox≠Paper.
- Resident inspection: companion README + `test/resident-product.test.mjs`. Verified WAL rebuilds chat/product, not authority/outbox. Durable trace. Writer fences roster/online owner; vanished binding clears. Fixture≠physical.
- Census: membership≠AST approval. Resolve no-refresh scope first; preserve guards. `session-gotchas.md`.
