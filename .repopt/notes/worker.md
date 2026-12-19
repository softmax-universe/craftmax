# CraftMax worker notes
Owner: `evals/owner/helper-ui.README.md`. Server grading: `evals/graders/README.md`.
Flightdeck: `examples/flightdeck/README.md` (lifecycle/limits); :25801. JS/old Deck inactive; smoke≠model/world/acoustic/train.
- Actors: Rust tests; partial→escalate, superseded=history; admission≠terrain/model.
Pairing: `scripts/softmax-pip.mjs`, Flightdeck README. `softmax*.test.mjs`: HTTP vs native QUIC/helper fixtures≠acoustics/Paper.
Overlay: `docs/runbooks/provenance-overlay.md`.
- App/PR509: `docs/runbooks/craftmax-app-mini-one.md`. Bench #917: `bench_plan`≠live proof. Fast/recording: `coglets/minecraft-product/FAST_POLICY.md` (32 MiB; rehearsal fail-closed).
Boot: `node --test scripts/{demo-coglet,smoke-coglet-boot}.test.mjs`.
Daemon UI: `test/daemon-flightdeck.test.mjs`.
Actor fixtures: `node --test examples/flightdeck/test/actor-*.test.mjs`.
- Fabric: `adapter/fabric/README.md`; `adapter/body-reflexes.md` (mock≠physical); cache: `demo/fabric-server.md`.
- Coglet #1007: shared journal payloads; 50ms gate.
- Planner: 32 sequential acts/advisory `build_brief`; valid resets invalid retries. Cargo/native-product/model/coworld. Stalls retain core/learned retirement. Unknown knowledge≠air/support/permission. Fountain: confirm closed rim before water; partial fills≠closure; `build_speed`≠live fluid proof. Mixed slots/isolated harvest. Regen: connector ci + `scripts/generate-product-knowledge.mjs`.
- #1028: Cargo `cottage_features`/`completion_requirements`; unknown blocks done; offline≠live. Completion: `construction_required` independent of `build_brief`; true sticks; build dispatch=true; verified nonsuperseded typed changes; Actor completion replans; compact `construction_changed`. `completion_contract`/`fountain_freshness`≠live geometry. Fountain #1009: `build_plan.fountain` floor/rim/pedestal/water last.
- Pins: Cargo.toml/lock, `scripts/coglet_pin.py`; CONTRIBUTING.md: R3 Wasm before host.
Azalea: azalea-owner README.
- Pip: `docs/skills/pip-curriculum/SKILL.md`; separate verifySteer/verifyPivot, adapter-confirmed redirect/continue, role repairs, timed idle/terminal Stop, follow cancel. Recall exempts latency; order survives cancelled-ID reuse.
- World/copy/spawn: `demo/fabric-server.md#populated-worlds-and-snapshot-copies`. Low-level/CI flat; interactive populated. No world overwrite.
- Retries: `docs/runbooks/native-model-resilience.md` (offline). Prompt `Decision`: action object, only args_json JSON-encoded. `cargo test -p craftmax-minecraft-product --test output_contract`: parity≠live latency.
- Chat/Voice try Fast (`CRAFTMAX_FAST_MODEL`, not Slow overrides) first. Native `admission_reply` commits before Slow; external `concierge_reply` already spoken. Held-provider: `COGLET_BIN=... node --test examples/flightdeck/test/resident-product.test.mjs`≠Fabric timing.
- Follow: `product_loop/follow.rs`, adapter-confirmed 5s legs/original flight+intent. Stop/steer/custody loss/uncertainty ends renewal. `resident-follow.test.mjs`: COGLET_BIN, loopback≠Fabric.
- Fabric mocks: both snapTo overloads.
- Approach: `product_loop/approach.rs`: unique clamped/bounded zero-change retries; foliage can occlude elevated stances, retain native-checked lower cardinals.
- Fabric: `Block.updateFromNeighbourShapes` before `setBlock(..., UPDATE_ALL)`; connect new/existing neighbors. Auto-work HUD only:20-tick grace; Face/Stop/privacy immediate. `CreativeAreaPlacementTest`/`FabricHudTest`: mocks≠rendering.
- Pip L6: run/episode-bound `verifyCoordination`; idle/chat≠completion. Counts: curriculum SKILL.md.
- Required: [worker continuity](../../docs/runbooks/realtime-stt-merge-worker-continuity.md), active.
- Required: [main continuity](../../docs/runbooks/realtime-stt-main-voice-continuity.md), active.
- Recovery: above cell/west Y>=318; area stance unchanged. Offline `bench-approach.test.mjs`; physical `driver/conformance/bench-approach.test.mjs`≠curriculum.
- Mood outranks HUD clear.
- Placement rails/tests: `adapter/placement-rails.md`.
- Legacy Fast JS deleted; generic Fast belongs in Coglet.
- Companion: `examples/coglet-companion/BOT_AUDIT_WIRING.md`. Capture fences concierge only, not product/Fabric. Compact acknowledged interrupts only; retain suffix/monotonic seq. Host wiring≠autonomous integration.
- Required: [preamble](../../docs/runbooks/pr86-successor-worker-preamble.md).
- Co-builder: Stop before release; unknown fences; nearby walkers. Creative break/use protected; no negative hardness. Fabric creative clears block entities; registry follows neighbor defaults; geometry.rs.
## Invariants
- Boundary/acceptance/setup-resume: `project.md`/`judge.md`/`session-gotchas.md`. No tape repair/reconstruction; `notRun`≠pass.
- Protocol: schemas/examples/codes together: `spec/v0.1/`. No secrets argv/logs/Git (`docs/adr/001-connector-security.md`). Trusted textSafety+final owner/session/body/epoch admission after reentrant callbacks.
- No uncertain POST/transfer/text retry. Stop/custody loss fences producers before replacement; retain uncertainty/IDs until fresh reconciliation. Owner-offline stops all; explicit resume.
- Model: traces/prompts/schemas/grounding/evals, never regex routers/weakened safety. Ratchet: <=1000 physical lines/500 minds; ceilings only shrink.
- Paper/native: owned physical execution; Node/mock/replay/smoke/ACKs≠world/acoustics. Keep failed prefixes/IDs/both classes.
## Refs
Required: [reference](../../docs/runbooks/role-note-reference/worker.md) (root-relative unless scoped), `docs/worker-fixture-notes.md`, `docs/runbooks/build-quality-recovery-notes.md`, `docs/runbooks/build-quality-note-continuity.md`. Active.
- `product_loop/approach.rs`: unique clamped targets, bounded retries; six 1s interior probes (last below-cell), then overhead/cardinal/lower sides; west at ceiling. Rate-limit waits 1s under shared budget/authority. #1122: area overhead probe≤1s; loopback≠live. `upper_story_scenario.rs`: virtual-time floors/stairs≠live L2. Owned Fabric `driver/conformance/{bench,tree,fountain}-approach.test.mjs`: geometry≠curriculum.
- Paper/setup/transport: `AGENTS.md`, `demo/close-diagnostic.md`; native clients: `client-adapter/README.md`; text: `minds/replies/`, `minds/reply-filter/README.md`.
Pip gaze pads: point/episode-ID/default map/sync function; separate clear pads/object. `docs/skills/pip-curriculum/SKILL.md`; `node --test scripts/pip-curriculum/test/*.test.mjs`.
## Setup
Driver(SDK prepare)/minds/evals: `.github/workflows/repopt.yml`; connector for its tests. Node22+ (image/AIDE24). `CRAFTMAX_GATE_BASE`: exact base SHA.
Readiness: `OPTIMIZE.md#flightdeck-readiness-and-terminal-diagnostics` (pinned companion; health≠admission; tests≠Paper).

Grading: `evals/graders/README.md`; UI: `evals/owner/helper-ui.README.md`.
Boot: `node --test scripts/{demo-coglet,smoke-coglet-boot}.test.mjs`; Azalea: `driver/test-clients/azalea-owner/README.md`.

## Required invariants

- Boundaries: `project.md`; acceptance: `judge.md`; setup/resume/unknown-write reconciliation: `session-gotchas.md`. Never reconstruct tapes, repair recordings or count `notRun` as passing.
- Protocol changes update schemas/examples/codes together in `spec/v0.1/`. Credentials stay out of argv/logs/Git (`docs/adr/001-connector-security.md`). Trusted textSafety and final owner/session/body/epoch admission remain mandatory, including after reentrant callbacks.
- Never retry uncertain POSTs, transfers, text or speech. Stop/custody loss fences producers before replacement; retain uncertainty and durable IDs until fresh-state reconciliation. Owner-offline stops every family; explicit resume required. Only owner Stop rotates stop_epoch.
- Fix models via traces/prompts/schemas/grounding/evals, not regex/safety weakening. Source: <=1000 lines, minds <=500; ceilings shrink. Generic Fast belongs in Coglet.
- Offline/mock/replay/smoke/admission ACKs never prove physical world completion, live-model grounding or acoustics. Preserve failed prefixes, exact IDs and both replay classes.

## Continuity

Linked requirements remain active; paths are repo-root-relative unless scoped.

- [Worker reference](../../docs/runbooks/role-note-reference/worker.md), `docs/worker-fixture-notes.md`, `docs/runbooks/build-quality-recovery-notes.md`, `docs/runbooks/build-quality-note-continuity.md`.
- [Worker continuity](../../docs/runbooks/realtime-stt-merge-worker-continuity.md), [main integration continuity](../../docs/runbooks/realtime-stt-main-voice-continuity.md), [active preamble](../../docs/runbooks/pr86-successor-worker-preamble.md), [Dec12 continuity](../../docs/runbooks/pr86-dec12-worker-continuity.md).
- Before physical/replay, exams, ops, Deck/PTT/voice, CB-3/CB-5, BQ or World-Memory: [physical continuity](../../docs/runbooks/merge-note-physical-continuity.md#worker-instructions).
- `docs/runbooks/session-projections.md`; PTT PCM/STT/fallback/fencing/native acceptance: `examples/macos-ptt/README.md`.

## Product

- Actors: partial escalates; superseded is history. Fountain: floor/rim/pedestal, water last; partial fill != closure. Virtual-time upper-story != live L2; Fabric `driver/conformance/{bench,tree,fountain}-approach.test.mjs` proves geometry, not curriculum. Fabric: `adapter/fabric/README.md`, `adapter/body-reflexes.md`; geometry: `geometry.rs`. Held-provider timing != Fabric.
- Pins: Cargo.toml/lock, `scripts/coglet_pin.py`; CONTRIBUTING.md builds R3 Wasm before host. Journal sharing preserves 50ms gate. Fast: `coglets/minecraft-product/FAST_POLICY.md` (32 MiB; rehearsal fail-closed).
- Planner <=32 actions; brief/blueprints/knowledge advisory; unknown != air/support/permission. Valid plan resets invalid retries; stalls retain primitives/learned retirement. Regen: connector ci + `scripts/generate-product-knowledge.mjs`.
- Completion: `construction_required` independent of brief; unknown blocks done, true sticks, build dispatch sets true. Require verified nonsuperseded typed changes; Actor completion replans; compact `construction_changed`. No Done before pending receipts. Completion/cottage/fountain tests != live geometry.
- `product_loop/approach.rs`: unique clamped targets, bounded retries; six 1s interior probes (last below-cell), then overhead/cardinal/lower sides; west at ceiling. Rate-limit waits 1s under shared budget/authority; area probe<=1s.
- Team parcels: idle advertised bodies take X/Z-disjoint solid fill/protected clear; hollow/dependent steps sequential. Confirm scoped Stop before replacement/release. Uncertain regions fence overlapping builds across bodies/turns until assigned Stop confirms. Wire receipts feed registry; parcel outcome feeds Slow.
- Fast `start` supersedes goals/queues/drafts/follow; `steer` adjusts. Retain late mutations, not authority. Latest input wins; reject repeated queries. Follow renews only adapter-confirmed <=5s legs under original flight/intent; Stop/steering/custody loss/uncertainty ends renewal.
- Companion wiring: `examples/coglet-companion/BOT_AUDIT_WIRING.md`. Capture fences concierge only, not product/Fabric. Compact acknowledged interrupts only; retain suffix/monotonic seq. Factory renewal atomic; preserve revocations, commit before live pins. WAL rebuilds product/chat, not authority/outbox; roster/online-owner writer fences and vanished bindings clear.

## World, custody and learning

- Placement: `adapter/placement-rails.md`; Fabric resolves neighbor shapes before UPDATE_ALL, connects new/existing neighbors, clears block entities without bypassing hardness/protection. Registry state follows neighbor defaults. HUD auto-work alone gets 20-tick idle grace; Face/Stop/privacy clear immediately; mood outranks HUD clear.
- Interactive populated worlds vs CI flat: `demo/fabric-server.md#populated-worlds-and-snapshot-copies`; never overwrite worlds on import. Fabric/Paper epoch parity; observation-local snapshot fallback.
- Craft/furnace conservation/writer fencing: `minds/crafting/{README,furnace.README}.md`; empty fuel may burn. Recipe graph: `connector/data/README.md`; hypothetical stock/stations never grant authority. Low-eye visibility is not action LOS; bounded ground inspection, never blind digs. Adapter opt-in recipes: `adapter/recipes.md`; atomic output is not native furnace parity.
- Grounding: `minds/README.md`; session+sequence receipts, trusted typed hints/owner aliases only. Owner-wide text reservations/Stop, pre-effect ACK/unsent retirement. Programs parse before kit/claim gates, use floor-cell goto receipts, kill/exhaustion latch, reject FIFOs; learning/privacy/expiry: `minds/programs/LEARNING.md`.
- Palette: `minds/core/build.README.md`; frozen RGB/membership, survival intact; dry means zero mc.* or scans, stale stock unknown. Hypotheses/surveys advisory: `minds/memory/hypotheses.README.md`, `skills/cogent/README.md`.
- Pip: `docs/skills/pip-curriculum/SKILL.md` owns suites/counts. Independent verifySteer/verifyPivot, adapter-confirmed blocks, role-tagged repairs, timed idle/terminal Stop/follow cancellation; L6 run/episode-bound verifyCoordination. Reply-only recall exempts action latency; cancelled-ID reuse preserves dispatch order. Gaze uses point/episode-ID map/sync function and separate clear pads per object.

Local units first; installs/dispatch: AGENTS.md.

- Hypotheses: `minds/memory/hypotheses.README.md` (offline advisory).
- `minds/core/build.README.md`: frozen RGB/membership; survival intact. Tests: `creative-palette.test.js`, `BuildPaletteTest`, `--suite build`, `scripts/test-palette-packaging.py`. Dry: zero `mc.*`/scans; absent/stale stock unknown.
- Grounding: `minds/README.md`; session+sequence receipts, trusted typed hints/aliases. Text tests: `minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js`, `evals/{replies,limits}/`; owner-wide Stop/reservations, pre-effect ACK/unsent retirement.
- Programs: `minds/test/{programs,program-owner}.test.js`; floor-cell goto receipts, parse before kit/claim gates, kill/exhaustion latch, reject FIFOs. Learning/privacy/expiry: `minds/programs/LEARNING.md`.
## Minds and custody
- Craft/furnace custody: `minds/crafting/{README,furnace.README}.md`; empty fuel may burn. AIDE `mc_recipe`: `connector/data/README.md`, offline version-pinned graph; hypothetical stock/stations≠world authority. Low-eye≠action LOS; basement nearest-first cuts, bounded occlusion inspection, no blind digs.
- `adapter/recipes.md`: opt-in plain recipes, 2x2/table/stonecutter, detached cooking, coal/charcoal capacity, atomic output≠native furnace parity. `driver/smoke/recipes-paper.test.mjs` on/off; `no_workstation` needs schema+generated declarations.
## Physical/replay/ops
Required: [physical/replay/ops reference](../../docs/runbooks/session-gotchas-physical-reference.md). All instructions remain active; paths are root-relative.
## Mechanisms
Scan: rank air with stone; retain support at cap256.
PTT: `daemon-ptt.test.mjs`; latest HUD/clear panels are process-local. `Telemetry::disconnected` clears connection/session/roster/selection; unit+resident/PTT tests. `resident-steering.test.mjs`: guest supersede fence; loopback≠Fabric.

## Deck voice
- Required: [Dec12 continuity](../../docs/runbooks/pr86-dec12-worker-continuity.md), active.
- Deck: counts≠ACKs; visible Errors only. README checks/pins. Owner transfer retires context; publish after selection/inspector scope.
- PTT: `examples/macos-ptt/README.md`+tests; smoke≠acoustics. 24kHz PCM≤100ms→`/api/voice/pcm`→server-only Realtime STT/VAD, no slicing; 4o-transcribe/en/build vocab. HUD partials bypass companion/debounce. Release flush/join/admit once; bounded same-turn WAV fallback, no admission retry. Fence callbacks/focus/permission; no client keys. macOS CI compile/signals.
- Activity bounded/public: `test/{activity,ui}.test.mjs`.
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
- Factory: companion README/pin/tests; sandbox≠Paper.
- Resident: `examples/coglet-companion/README.md`, `test/resident-product.test.mjs`. WAL rebuilds verified chat/product≠authority/outbox; durable trace. Writers fence roster/online owner; vanished binding clears. Fixture≠physical.
- Membership≠AST; no-refresh scope/guards: `session-gotchas.md`.
- Factory renewal is atomic only; preserve revocations and commit before live pins. Pending construction actions cannot speak Done before receipts (completion contract above).
## Deck and voice

- Deck commands/pins/UI: Flightdeck README (daemon:25801), pairing: scripts/softmax-pip.mjs. Readiness: OPTIMIZE.md#flightdeck-readiness-and-terminal-diagnostics; health is not admission. Overlay/owner/app: docs/runbooks/provenance-overlay.md, evals/owner/helper-ui.README.md, docs/runbooks/craftmax-app-mini-one.md.
- Chat/Voice tries Fast (`CRAFTMAX_FAST_MODEL`, not Slow overrides); admission_reply commits before Slow, concierge_reply already spoken. Model resilience: `docs/runbooks/native-model-resilience.md`; strict Decision has object action and encoded args_json.
- Face waits bounded; timeout keeps Slow handoff. Stop aborts Face/pacing before guest cancel; PCM deadline releases busy lock. ASR names <=64 chars, rich scene post-STT; reject echoes (`connector/voice/README.md`).
- Deck counts != ACKs; Errors visible. Transfer retires native context; publish after scoped selection. Disconnect clears session/roster/selection; retain drafts across SSE/saves, sanitize IDs; rejoin never resumes.
- Setup: local units first; AGENTS.md has installs/dispatch. Node22+. CRAFTMAX_GATE_BASE=exact base; resident tests need COGLET_BIN.
- Merge groups: full story baseline (`changes.full_suite=true`); PR smoke unchanged; `evals/test/merge-group-story-baseline.test.mjs`.
- Census includes offline non-test modules. NUCR: 506 negatives, local JDK, append-only pin/original419 hash (`evals/test/nucr-lock.test.mjs`).
