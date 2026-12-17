# CraftMax worker notes
Owner: `evals/owner/helper-ui.README.md`.
Flightdeck: `examples/flightdeck/README.md`; :25801. JS/old Deck inactive; smoke≠model/world/acoustic/train.
- Actors: Rust tests; partial→escalate, superseded=history; admission≠terrain/model.
Pairing: `scripts/softmax-pip.mjs`, Flightdeck README. `softmax*.test.mjs`: HTTP vs native QUIC/helper fixtures≠acoustics/Paper.
Overlay: `docs/runbooks/provenance-overlay.md`.
- App routing/PR509: `docs/runbooks/craftmax-app-mini-one.md`.

Softmax pairing: `scripts/softmax-pip.mjs`, Flightdeck README. `softmax*.test.mjs`: HTTP fixture vs native QUIC/helper proof; neither proves acoustics/Paper.

Flightdeck JS orchestration deleted; old Deck commands inactive. `examples/flightdeck/README.md`; daemon:25801. Transport smoke≠model/world/acoustic/train-readiness proof.
Overlay: `docs/runbooks/provenance-overlay.md`; owner: `evals/owner/helper-ui.README.md`.

- Actors: Rust tests; partial escalates, superseded=history. Admission≠terrain/model proof; JS stays deleted.
Boot: `node --test scripts/{demo-coglet,smoke-coglet-boot}.test.mjs`.
Daemon UI: `test/daemon-flightdeck.test.mjs`.
Actor fixtures: `node --test examples/flightdeck/test/actor-*.test.mjs`.
- Fabric: `adapter/fabric/README.md`; `adapter/body-reflexes.md` (mock≠physical); cache: `demo/fabric-server.md`.
- Coglet #1007 shares journal payloads; keep 50ms product gate.
- Planner: 32 sequential acts/advisory `build_brief`; valid resets invalid retries. Cargo/native-product/model/coworld. Stalls retain core/learned retirement. Unknown knowledge≠air/support/permission. Mixed slots/isolated harvest. Regen: connector ci + `scripts/generate-product-knowledge.mjs`.
- Pins: Cargo.toml/Cargo.lock, `scripts/coglet_pin.py`; CONTRIBUTING.md (R3 Wasm before host).
Azalea: azalea-owner README.
- Pip: `docs/skills/pip-curriculum/SKILL.md`; separate verifySteer/verifyPivot, adapter-confirmed redirect/continue, role repairs, timed idle/terminal Stop, follow cancel. Recall exempts latency; order survives cancelled-ID reuse.
- World/copy/spawn: `demo/fabric-server.md#populated-worlds-and-snapshot-copies`. Low-level/CI flat; interactive populated. No world overwrite.
- Retries: `docs/runbooks/native-model-resilience.md` (offline). Prompt `Decision`: action object, only args_json JSON-encoded. `cargo test -p craftmax-minecraft-product --test output_contract`: parity≠live latency.
- Native `admission_reply` commits before Slow; external `concierge_reply` already spoken. Held-provider: `COGLET_BIN=... node --test examples/flightdeck/test/resident-product.test.mjs`≠Fabric timing.
- Follow: `product_loop/follow.rs`, adapter-confirmed 5s legs/original flight+intent. Stop/steer/custody loss/uncertainty ends renewal. `resident-follow.test.mjs`: COGLET_BIN, loopback≠Fabric.
- Fabric mocks: both snapTo overloads.
- Approach: `product_loop/approach.rs`: unique clamped/bounded zero-change retries; foliage can occlude elevated stances, retain native-checked lower cardinals. Owned Fabric `driver/conformance/{bench,tree}-approach.test.mjs`≠live curriculum.
- Fabric: `Block.updateFromNeighbourShapes` before `setBlock(..., UPDATE_ALL)`; connect new/existing neighbors. Auto-work HUD only:20-tick grace; Face/Stop/privacy immediate. `CreativeAreaPlacementTest`/`FabricHudTest`: mocks≠rendering.
- Pip L6: run/episode-bound `verifyCoordination`; idle/chat≠completion. Counts: curriculum SKILL.md.
- Required: [worker continuity](../../docs/runbooks/realtime-stt-merge-worker-continuity.md), active.
- Required: [main continuity](../../docs/runbooks/realtime-stt-main-voice-continuity.md), active.
- Recovery: above cell/west Y>=318; area stance unchanged. Offline `bench-approach.test.mjs`; physical `driver/conformance/bench-approach.test.mjs`≠curriculum.
- Mood outranks HUD clear.
- Required: [preamble](../../docs/runbooks/pr86-successor-worker-preamble.md).
- Co-builder: confirm Stop before region release; unknown retains fences; nearby walkers only. Creative break/use protected; no block entities/negative hardness.
## Invariants
- Boundary/acceptance/setup-resume: `project.md`/`judge.md`/`session-gotchas.md`. No tape repair/reconstruction; `notRun`≠pass.
- Protocol: schemas/examples/codes together: `spec/v0.1/`. No secrets argv/logs/Git (`docs/adr/001-connector-security.md`). Trusted textSafety+final owner/session/body/epoch admission after reentrant callbacks.
- No uncertain POST/transfer/text retry. Stop/custody loss fences producers before replacement; retain uncertainty/IDs until fresh reconciliation. Owner-offline stops all; explicit resume.
- Model: traces/prompts/schemas/grounding/evals, never regex routers/weakened safety. Ratchet: <=1000 physical lines/500 minds; ceilings only shrink.
- Paper/native: owned physical execution; Node/mock/replay/smoke/ACKs≠world/acoustics. Keep failed prefixes/IDs/both classes.
## Refs
Required: [reference](../../docs/runbooks/role-note-reference/worker.md) (root-relative unless scoped), `docs/worker-fixture-notes.md`, `docs/runbooks/build-quality-recovery-notes.md`, `docs/runbooks/build-quality-note-continuity.md`. Active.
- Pip: `docs/skills/pip-curriculum/SKILL.md`; independent verifySteer/verifyPivot, adapter-confirmed redirected/continuing blocks, role-tagged repairs, timed idle+terminal Stop, explicit follow cancellation. Reply-only recall exempts action latency; dispatch order survives cancelled-ID reuse.
- Demo world options and copy/spawn invariants: `demo/fabric-server.md#populated-worlds-and-snapshot-copies`. Low-level/CI stay flat; interactive Fabric defaults populated. Imports never overwrite an existing world.
- Model retries: `docs/runbooks/native-model-resilience.md` (offline tests). Planner prompt examples must deserialize as strict `Decision`: action is an object; only args_json is an encoded JSON string. `cargo test -p craftmax-minecraft-product --test output_contract` checks example-to-dispatch parity; it is not live latency proof.
- Native `admission_reply` commits before Slow; external `concierge_reply` is already spoken. Held-provider test: `COGLET_BIN=... node --test examples/flightdeck/test/resident-product.test.mjs` (not live Fabric timing).
- Native owner-follow dispatch: `product_loop/follow.rs` renews only adapter-confirmed five-second legs under the original flight/intent binding. Stop, steering, lost custody or uncertain receipts end renewal. `resident-follow.test.mjs` requires COGLET_BIN (loopback, not physical Fabric proof).
- Legacy Fast JS fixtures are deleted; generic Fast policy belongs in Coglet.
- Creative approach geometry: `product_loop/approach.rs`; preserve unique clamped targets and bounded zero-change retries. Completed foliage can occlude all elevated stances: lower cardinal stances remain native-checked. Owned Fabric `driver/conformance/{bench,tree}-approach.test.mjs` proves geometry, not live curriculum completion.

- Fabric: resolve `Block.updateFromNeighbourShapes` before `setBlock(..., UPDATE_ALL)`; connect new/existing neighbors. HUD auto-work text alone gets 20-tick idle grace; Face/Stop/privacy clear immediately. `CreativeAreaPlacementTest` + `FabricHudTest` are mocks, not live rendering.
- Pip suites and counts: `docs/skills/pip-curriculum/SKILL.md`. L6 requires run/episode-bound `verifyCoordination`; idle/chat is not world completion.

- Required: [worker continuity](../../docs/runbooks/realtime-stt-merge-worker-continuity.md), all instructions remain active.
- Required: [main integration continuity](../../docs/runbooks/realtime-stt-main-voice-continuity.md), all instructions remain active.

- Required: [active preamble](../../docs/runbooks/pr86-successor-worker-preamble.md).
- Co-builders: confirm Stop before region release; unknown fences. Walkers: nearby parcels. Fabric creative clears block entities; hardness/protection intact. Registry state follows neighbor defaults; skills: geometry.rs.

## Required invariants

- Boundaries: `project.md`; acceptance: `judge.md`; setup/resume/unknown-write reconciliation: `session-gotchas.md`. Never reconstruct tapes, repair recordings or count `notRun` as passing.
- Protocol changes update schemas/examples/codes together in `spec/v0.1/`. Credentials stay out of argv/logs/Git (`docs/adr/001-connector-security.md`). Trusted textSafety and final owner/session/body/epoch admission remain mandatory, including after reentrant callbacks.
- Never retry uncertain POSTs, transfers or text. Stop/custody loss fences producers before replacement; retain uncertainty and durable IDs until fresh-state reconciliation. Owner-offline stops every family; explicit resume required.
- Model behavior fixes belong in traces/prompts/schemas/grounding/evals, not regex routers or weakened safety. Source ratchet: <=1000 physical lines, <=500 in minds; existing ceilings shrink only.
- Paper/native claims require actual owned physical execution. Node, mock, replay, smoke and admission ACKs are not world completion or acoustic evidence. Preserve failed prefixes, exact IDs and both replay classes.

## References

Required: [worker reference](../../docs/runbooks/role-note-reference/worker.md) (root-relative paths unless scoped), `docs/worker-fixture-notes.md`, `docs/runbooks/build-quality-recovery-notes.md`, `docs/runbooks/build-quality-note-continuity.md`. All instructions remain active.

- Paper/setup/transport: `AGENTS.md`, `demo/close-diagnostic.md`; native clients: `client-adapter/README.md`; text: `minds/replies/`, `minds/reply-filter/README.md`.
- Build/craft/clear: `minds/core/build.README.md`, `minds/crafting/{README,furnace.README}.md`, `connector/area-clear.README.md`.
- Deck/voice: READMEs above; replay/product: `evals/replay/README.md`, `evals/replies/story-map.json`.
Pip gaze pads: point/episode-ID/default map/sync function; separate clear pads/object. `docs/skills/pip-curriculum/SKILL.md`; `node --test scripts/pip-curriculum/test/*.test.mjs`.
Readiness: `OPTIMIZE.md`; health≠admission.
## Face/voice
Bound Face/startup waits; timeout retains Slow handoff. No uncertain speech retry. Stop aborts Face/pacing before guest cancel; PCM deadline releases busy lock. Offline: `node --test examples/flightdeck/test/daemon-flightdeck.test.mjs` (not Paper/live-model proof).
## Setup
Driver(SDK prepare)/minds/evals: `.github/workflows/repopt.yml`; connector for its tests. Node22+ (image/AIDE24). `CRAFTMAX_GATE_BASE`: exact base SHA.
- Hypotheses: `minds/memory/hypotheses.README.md`, offline advisory.
- `minds/core/build.README.md`: frozen RGB/membership; survival intact. Tests: `creative-palette.test.js`, `BuildPaletteTest`, `--suite build`, `scripts/test-palette-packaging.py`. Dry: zero `mc.*`/scans; absent/stale stock unknown.
- Grounding `minds/README.md`: session+sequence receipts; trusted typed hints/aliases only. Text: `minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js`, `evals/{replies,limits}/`; owner-wide reservations/Stop, pre-effect ACK/unsent retirement.
- Programs: `minds/test/{programs,program-owner}.test.js`; floor-cell goto receipts, parse before kit/claim gates, kill/exhaustion latch, reject FIFOs. Learning/privacy/expiry: `minds/programs/LEARNING.md`.
## Minds and custody
- Craft/furnace custody: `minds/crafting/{README,furnace.README}.md`; empty fuel may burn. AIDE `mc_recipe`: `connector/data/README.md`, offline version-pinned graph; hypothetical stock/stations≠world authority. Low-eye≠action LOS; basement nearest-first cuts, bounded occlusion inspection, no blind digs.
- `adapter/recipes.md`: opt-in plain recipes, 2x2/table/stonecutter, detached cooking, coal/charcoal capacity, atomic output≠native furnace parity. `driver/smoke/recipes-paper.test.mjs` on/off; `no_workstation` needs schema+generated declarations.
## Physical/replay/ops
- Before physical/replay/exams/ops/Deck/PTT/voice/CB-3/CB-5/BQ/World-Memory: [active instructions](../../docs/runbooks/merge-note-physical-continuity.md#worker-instructions). Active; relocated/partial fixtures≠physical.
- `evals/replay/README.md`, `docs/evidence/replay-aggregate-b6.md`: census≠execution≠world; all-ID/both-class journals/exact guards; exclude failed prefixes. Private tapes outside Git/artifacts; offline/late-reply fences. World: Linux/shared lease, pinned scenes/results/plot/pose/health, final NBT clone. CI ceil(chars/4) budget + doctor.
- Product replay: story-map/product-*.mjs above; private AgentSession/both classes, Stop before inference/quotas; receipt/audit/client/world proof, intact corpus, fail-closed capture/restock. Reviewed ask/decline else redirect; numeric `until`, request→envelope, act→result.
- Guard/team/mine: `minds/core/{guard,team,mine}.README.md`; claim fixture pins live radius8/bounds. CB-3 transparent FaultProxy/TLS. Fresh walk reconnect/whole-cell reach; quarry-only walk-mine. Real visitor exit/re-entry; helper-guard pre-effect receipts/late fence; run-ready≠readiness.
- Basement/cargo/mesh: `project.md`, `minds/core/basement.README.md`; native evidence only.
- `connector/README.md`: `--suite wire-log` final-attempt audit equality, uncertainty≠receipt; log/endpoint examples. Hour (`#actual-wall-hour-measurement`): `paper:hour`3600s/`verify-hour.mjs`, smoke≠hour; detached durable host/every-exit raw evidence commit/push, not worker lease; no text bypass/retry.
- Ops: `ops/{timeline,inspector,fleet,load,metrics,oncall}/README.md`, `project.md`; trusted journals/digests/native proof.
- Preemption: `connector/owner-preemption.README.md`; cancel→producer fence→terminal Stop→replacement. Pre-send refusal releases own reservation only; uncertainty retains. Regress Cancel→same target/fresh shown.
## Mechanisms
Scan: rank air with stone; retain support at cap256.
PTT: `daemon-ptt.test.mjs`; latest HUD/clear panels are process-local. `Telemetry::disconnected` clears connection/session/roster/selection; unit+resident/PTT tests. `resident-steering.test.mjs`: guest supersede fence; loopback≠Fabric.

## Deck voice
- Required: [Dec12 continuity](../../docs/runbooks/pr86-dec12-worker-continuity.md), active.
- Deck: counts≠ACKs; visible Errors only. README checks/pins. Owner transfer retires context; publish after selection/inspector scope.
- PTT: `examples/macos-ptt/README.md`+tests; smoke≠acoustics. 24kHz PCM≤100ms→`/api/voice/pcm`→server-only Realtime STT; server VAD/no slicing, 4o-transcribe/en/build vocabulary. HUD partials bypass companion/debounce. Release flushes/joins/admit once. Bounded same-turn WAV fallback, no admission retry. Fence callbacks/focus/permission; no client keys. macOS CI: compile/signals.
- Activity: bounded/public; `test/{activity,ui}.test.mjs`.
- Homestead: `skills/cogent/README.md`; offline/Node≠Paper.
- BQ entrance: inspect recesses; sealed frames split inside/outside; narrow lintels need material below both jamb tops≠ground/roof infill. `evals/build-quality/test/capture.test.mjs`.
- Deck local-auto: opt-in+marker; custody/presence revokes work. Only original owner/Stop-epoch cancel survives presence loss; no model epochs.
- Deck: retain SSE/save drafts; sanitize IDs; rejoin≠resume.
- Fabric/Paper epoch parity; observation-local fallback. Only owner Stop rotates stop_epoch.
- Cogent: `examples/cogent-e2e/EVIDENCE.md`; offline≠Paper.
Merge group: full scope/`complete-story-baseline`, `changes.full_suite=true` for all diffs; PR smoke unchanged. Guard: `node --test evals/test/merge-group-story-baseline.test.mjs`.
- Surveys: Homestead README; observed-only≠authority.
## Team
- Team: idle advertised bodies take X/Z-disjoint solid fill/protected clear parcels; hollow/dependent sequential. Assigned-body Stop before replacement/overlap across bodies/turns. Receipts→registry; outcomes→Slow.
- Voice ASR: helper names only≤64 chars; rich scene post-STT, prompt echoes reject admission. `connector/voice/README.md`.
- Required: `docs/runbooks/session-projections.md`.
- Fast `start` supersedes goals/queues/drafts/follow; `steer` adjusts. Late/superseded mutations: evidence≠authority. Latest input wins; no repeated queries; follow≤5s. Fixtures≠live/Paper.
- NUCR2: 506 negatives (75 instruction/replan,12 Java DemoModerator). Local javac/java or JAVA_HOME/bin; no Gradle/download/server. `node --test evals/test/nucr-lock.test.mjs`. Append only after pin validation; retain419-row byte hash.
- Census: `node scripts/check-send-site-membership.mjs`; register non-test modules (offline too), then run full AST census.
- Factory: companion README; pin/tests; sandbox≠Paper.
- Resident: `examples/coglet-companion/README.md`, `test/resident-product.test.mjs`. WAL rebuilds verified chat/product≠authority/outbox; durable trace. Writers fence roster/online owner; vanished binding clears. Fixture≠physical.
- Census: membership≠AST; resolve no-refresh scope, retain guards. `session-gotchas.md`.
- Factory: companion README. Atomic renewal only; preserve revocations, commit before live pins. Sandbox≠Paper.
- Resident inspection: companion README + `test/resident-product.test.mjs`. Verified WAL rebuilds chat/product, never authority/outbox replay. Trace stays durable. Writer fences roster/online owner; vanished binding clears. Fixture≠physical proof.
