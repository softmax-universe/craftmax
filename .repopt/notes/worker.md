# CraftMax worker notes
- #1167: fence completed fills; recheck staged dispatch; compact fill_geometry. `fill_replay`≠live L2.
- #1028: Cargo `cottage_features`/`completion_requirements`. Unknown blocks done; offline≠live.
- Bench #917: `bench_plan`≠live proof.
App: `docs/runbooks/craftmax-app-mini-one.md`.
Grading/owner: evals/{graders/README.md,owner/helper-ui.README.md}.
Daemon lifecycle/port25801/limits: `examples/flightdeck/README.md`.
Transport smoke≠autonomous-model/world/acoustic/train-readiness proof.
Softmax pairing: `scripts/softmax-pip.mjs`, Flightdeck README. `softmax*.test.mjs`: HTTP fixture vs native QUIC/helper proof; neither proves acoustics/Paper.

Overlay: `docs/runbooks/provenance-overlay.md`.
Fast/recording: `coglets/minecraft-product/FAST_POLICY.md` (32 MiB; rehearsal fail-closed).


- Actors: Rust tests; partial escalates; superseded=history. Admission≠terrain/model proof; no JS.
Boot: `node --test scripts/{demo-coglet,smoke-coglet-boot}.test.mjs`.
- Fabric: `adapter/fabric/README.md`; `adapter/body-reflexes.md` (mock≠physical); cache: `demo/fabric-server.md`.
- Coglet #1007 shares retained journal payloads; preserve the 50ms product gate.
- Fountain #1009: `build_plan.fountain`: floor/rim/pedestal/water last. Tests≠live proof; partial fill≠closure.
- Planner: ≤32 actions; brief/blueprints/knowledge advisory; unknown≠air/support/permission. Valid plan resets invalid retries; site/reach stalls retain primitives/learned retirement. Tests: product Cargo/native-product/model/coworld. Regen: connector ci + `scripts/generate-product-knowledge.mjs`.
- Coglet pins: Cargo.toml/Cargo.lock; `scripts/coglet_pin.py`. Verify per CONTRIBUTING.md (R3 Wasm before host).
- Azalea: azalea-owner README.

- Mood outranks HUD clear.
- Pip: `docs/skills/pip-curriculum/SKILL.md`: independent verifySteer/verifyPivot, adapter-confirmed blocks, role-tagged repairs, timed idle/terminal Stop, follow cancellation. Reply-only recall exempts action latency; cancelled-ID reuse preserves dispatch order.
- Worlds: `demo/fabric-server.md#populated-worlds-and-snapshot-copies`. CI/low-level flat; interactive populated. Imports never overwrite worlds.
- Model retries/strict Decision: `docs/runbooks/native-model-resilience.md` (offline≠live latency).
- Chat/Voice try Fast (`CRAFTMAX_FAST_MODEL`, not Slow overrides) first. `admission_reply` commits before Slow; `concierge_reply` already spoken. `COGLET_BIN=... node --test examples/flightdeck/test/resident-product.test.mjs`: held-provider≠Fabric timing.
- `product_loop/follow.rs`: only adapter-confirmed 5s legs renew under original flight/intent. Stop/steering/custody loss/uncertain receipts end renewal. `resident-follow.test.mjs`: COGLET_BIN required; loopback≠Fabric.
- Placement rails/tests: `adapter/placement-rails.md`.
- Legacy Fast JS deleted; generic Fast belongs in Coglet.
- Companion: `examples/coglet-companion/BOT_AUDIT_WIRING.md`. Capture fences concierge only, not product/Fabric. Compact acknowledged interrupts only; retain suffix/monotonic seq. Host wiring≠autonomous integration.
- `product_loop/approach.rs`: unique clamped targets, bounded retries; six 1s interior probes (last below-cell), then overhead/cardinal/lower sides; west at ceiling. Rate-limit waits 1s under shared budget/authority. #1122: area overhead probe≤1s; loopback≠live. `upper_story_scenario.rs`: virtual-time floors/stairs≠live L2. Owned Fabric `driver/conformance/{bench,tree,fountain}-approach.test.mjs`: geometry≠curriculum.


- Fabric: resolve `Block.updateFromNeighbourShapes` before `setBlock(..., UPDATE_ALL)`; connect new/existing neighbors. HUD auto-work text alone gets 20-tick idle grace; Face/Stop/privacy clear immediately. `CreativeAreaPlacementTest` + `FabricHudTest` are mocks, not live rendering.
- Pip L6 requires run/episode-bound `verifyCoordination`; idle/chat is not world completion.

- Required: [worker continuity](../../docs/runbooks/realtime-stt-merge-worker-continuity.md), all instructions remain active.
- Required: [main integration continuity](../../docs/runbooks/realtime-stt-main-voice-continuity.md), all instructions remain active.

- Required: [active preamble](../../docs/runbooks/pr86-successor-worker-preamble.md).
- Co-builders: confirm Stop before region release; unknown fences. Walkers: nearby parcels. Fabric creative clears block entities; hardness/protection intact. Registry state follows neighbor defaults; skills: geometry.rs.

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

Local units first. See AGENTS.md for installs and dispatch. Node22+ (image/AIDE 24). Set `CRAFTMAX_GATE_BASE` to the exact base SHA.

- Hypotheses: `minds/memory/hypotheses.README.md` (offline advisory).
- `minds/core/build.README.md`: frozen RGB/membership; survival intact. Tests: `creative-palette.test.js`, `BuildPaletteTest`, `--suite build`, `scripts/test-palette-packaging.py`. Dry: zero `mc.*`/scans; absent/stale stock unknown.
- Grounding: `minds/README.md`; session+sequence receipts, trusted typed hints/owner aliases only. Text: `minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js`, `evals/{replies,limits}/`; owner-wide reservations/Stop, pre-effect ACK/unsent retirement.
- Programs: `minds/test/{programs,program-owner}.test.js`; floor-cell goto receipts, parse before kit/claim gates, kill/exhaustion latch, reject FIFOs. Learning/privacy/expiry: `minds/programs/LEARNING.md`.

## Minds and custody

- Craft/furnace slots/intents/conservation/writer fencing: `minds/crafting/{README,furnace.README}.md`; empty fuel may burn. AIDE `mc_recipe`: `connector/data/README.md`, offline version-pinned graph; plans use hypothetical stock/stations, never world authority. Low-eye visibility≠action LOS: basement nearest-first cuts, bounded ground inspection for walking occlusion, never blind digs.
- `adapter/recipes.md`: opt-in plain recipes, 2x2/table/stonecutter, detached cooking, coal/charcoal capacity, atomic output≠native furnace parity. `driver/smoke/recipes-paper.test.mjs` on/off; `no_workstation` needs schema+generated declarations.

## Physical, replay, operations and Deck acceptance

- Required before physical/replay, exams, ops, Deck/PTT/voice, CB-3/CB-5, BQ, World-Memory: [active instructions](../../docs/runbooks/merge-note-physical-continuity.md#worker-instructions). All safety, commands and evidence restrictions remain active; relocation never qualifies recordings/fixtures/partial captures as physical success.

## Suggested mechanisms

- Scan: rank air with stone; retain support at cap256.

PTT: `daemon-ptt.test.mjs`; latest HUD/clear is process-local. Disconnect clears session/roster/selection. `resident-steering.test.mjs`: guest supersede fence; loopback≠Fabric.

## Deck voice

- Required: [Dec12 worker continuity](../../docs/runbooks/pr86-dec12-worker-continuity.md), all active.

- Deck: counts≠ACKs; visible Errors only. UI checks/pins: Deck README. Retire native context on owner transfer. Publish after selection with inspector scope.

- PTT: `examples/macos-ptt/README.md` defines PCM/STT, fallback, fencing and native acceptance; all instructions remain active. Smoke≠acoustics.
- Activity: bounded public; `test/{activity,ui}.test.mjs`.

- Homestead: `skills/cogent/README.md`; offline/Node tests≠Paper qualification.
- Deck: retain drafts across SSE/saves; sanitize IDs; rejoin never resumes work.
- Fabric/Paper epoch parity; observation-local snapshot fallback. Only owner Stop rotates stop_epoch.
- Cogent: `examples/cogent-e2e/EVIDENCE.md`; offline≠Paper.
Merge groups retain full story scope/`complete-story-baseline`: `changes.full_suite=true` regardless of diff; PR smoke unchanged. Guard: `node --test evals/test/merge-group-story-baseline.test.mjs`.
- Surveys: `skills/cogent/README.md`; observed-only, no authority.
## Team

- Team: idle advertised bodies take X/Z-disjoint solid fill/protected clear parcels; hollow/dependent steps sequential. Confirm scoped Stop before replacement. Uncertain regions fence overlapping native builds across bodies/turns until assigned Stop confirms. Wire receipts→registry; parcel outcome→Slow.
- Voice ASR: helper names only, <=64 chars. Rich scene stays post-STT; prompt echoes reject admission. `connector/voice/README.md`.
- Required: `docs/runbooks/session-projections.md`.
- Fast `start` supersedes goals/queues/drafts/follow; `steer` adjusts. Retain late/superseded mutations, not authority. Latest input wins; reject repeated queries; follow≤5s. Goal/steering fixtures≠live/Paper.

- NUCR: 506 frozen negatives (75 instruction/replan, 12 Java DemoModerator). Local javac/java required; no Gradle/download/server. `node --test evals/test/nucr-lock.test.mjs`. Append only; validate pin; retain original 419-row byte hash.

- Census: `node scripts/check-send-site-membership.mjs`; register all non-test modules (offline too); full AST census.
- Factory: companion README. Atomic renewal only; preserve revocations, commit before live pins. Sandbox≠Paper.
- Resident: companion README + `test/resident-product.test.mjs`. Verified WAL rebuilds chat/product, not authority/outbox. Durable trace; roster/online-owner writer fences; vanished binding clears. Fixture≠physical.

- Completion: `construction_required` independent of `build_brief`; unknown blocks Done, true sticks; build dispatch=true. Require verified nonsuperseded typed changes, receipt-before-Done, Actor replan, compact `construction_changed`. `completion_contract`/`fountain_freshness`≠live.
## Deck and voice

- Deck commands/pins/UI: Flightdeck README (daemon:25801), pairing: scripts/softmax-pip.mjs. Readiness: OPTIMIZE.md#flightdeck-readiness-and-terminal-diagnostics; health is not admission. Overlay/owner/app: docs/runbooks/provenance-overlay.md, evals/owner/helper-ui.README.md, docs/runbooks/craftmax-app-mini-one.md.
- Chat/Voice tries Fast (`CRAFTMAX_FAST_MODEL`, not Slow overrides); admission_reply commits before Slow, concierge_reply already spoken. Model resilience: `docs/runbooks/native-model-resilience.md`; strict Decision has object action and encoded args_json.
- Face waits bounded; timeout keeps Slow handoff. Stop aborts Face/pacing before guest cancel; PCM deadline releases busy lock. ASR names <=64 chars, rich scene post-STT; reject echoes (`connector/voice/README.md`).
- Deck counts != ACKs; Errors visible. Transfer retires native context; publish after scoped selection. Disconnect clears session/roster/selection; retain drafts across SSE/saves, sanitize IDs; rejoin never resumes.
- Setup: local units first; AGENTS.md has installs/dispatch. Node22+. CRAFTMAX_GATE_BASE=exact base; resident tests need COGLET_BIN.
- Merge groups: full story baseline (`changes.full_suite=true`); PR smoke unchanged; `evals/test/merge-group-story-baseline.test.mjs`.
- Census includes offline non-test modules. NUCR: 506 negatives, local JDK, append-only pin/original419 hash (`evals/test/nucr-lock.test.mjs`).
