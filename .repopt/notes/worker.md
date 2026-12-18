# CraftMax worker notes
- Bench #917: `bench_plan`≠live proof.
- App: `docs/runbooks/craftmax-app-mini-one.md`.

Fast/recording: `coglets/minecraft-product/FAST_POLICY.md` (32 MiB; rehearsal fail-closed).

Pairing: `scripts/softmax-pip.mjs`, Deck README. `softmax*.test.mjs`: HTTP≠native QUIC/helper≠acoustics/Paper.

Flightdeck: `examples/flightdeck/README.md`, daemon:25801. JS orchestration deleted; transport smoke≠world/acoustic/readiness.
Overlay: `docs/runbooks/provenance-overlay.md`; owner: `evals/owner/helper-ui.README.md`.

- Actors: Rust tests; partial escalates; superseded=history. Admission≠terrain/model proof; no JS.
Boot: `node --test scripts/{demo-coglet,smoke-coglet-boot}.test.mjs`.
- Fabric: `adapter/fabric/README.md`; `adapter/body-reflexes.md` (mock≠physical); cache: `demo/fabric-server.md`.
- Coglet #1007 shares retained journal payloads; preserve the 50ms product gate.
- Planner: 32 sequential actions; advisory `build_brief`; valid plans reset invalid retries. Product Cargo + native-product/model/coworld tests. Stalls retain primitives/learned retirement. Knowledge≠air/support/permission; mixed slots, isolated harvest. Regen: connector ci + `scripts/generate-product-knowledge.mjs`.
- Fountain: confirm closed rim before water; partial fills≠closure. `build_speed`≠live fluid/model proof. Mixed slots, isolated harvest.
- Planner: ≤32 actions; brief/blueprints/knowledge advisory; unknown≠air/support/permission. Valid plan resets invalid retries; site/reach stalls retain primitives/learned retirement. Tests: product Cargo/native-product/model/coworld. Regen: connector ci + `scripts/generate-product-knowledge.mjs`.
- Coglet pins: Cargo.toml/Cargo.lock; `scripts/coglet_pin.py`. Verify per CONTRIBUTING.md (R3 Wasm before host).
- Azalea: azalea-owner README.

- Mood outranks HUD clear.
- Pip: `docs/skills/pip-curriculum/SKILL.md`; independent verifySteer/verifyPivot, adapter-confirmed redirected/continuing blocks, role-tagged repairs, timed idle+terminal Stop, explicit follow cancellation. Reply-only recall exempts action latency; dispatch order survives cancelled-ID reuse.
- Demo world options and copy/spawn invariants: `demo/fabric-server.md#populated-worlds-and-snapshot-copies`. Low-level/CI stay flat; interactive Fabric defaults populated. Imports never overwrite an existing world.
- Creative place recovery: above cell, west at Y>=318; area stance unchanged. Approach tests below (not curriculum proof).
- Model retries: `docs/runbooks/native-model-resilience.md` (offline). Prompt examples require strict `Decision`: object action, JSON-string args_json. `cargo test -p craftmax-minecraft-product --test output_contract` checks dispatch parity, not live latency.
- Native `admission_reply` commits before Slow; external `concierge_reply` is already spoken. Held-provider test: `COGLET_BIN=... node --test examples/flightdeck/test/resident-product.test.mjs` (not live Fabric timing).
- Native owner-follow dispatch: `product_loop/follow.rs` renews only adapter-confirmed five-second legs under the original flight/intent binding. Stop, steering, lost custody or uncertain receipts end renewal. `resident-follow.test.mjs` requires COGLET_BIN (loopback, not physical Fabric proof).
- Legacy Fast JS fixtures are deleted; generic Fast policy belongs in Coglet.
- Creative approach geometry: `product_loop/approach.rs`; preserve unique clamped targets and bounded zero-change retries. Completed foliage can occlude all elevated stances: lower cardinal stances remain native-checked. Owned Fabric `driver/conformance/{bench,tree}-approach.test.mjs` proves geometry, not live curriculum completion.
- Pip: `docs/skills/pip-curriculum/SKILL.md`: independent verifySteer/verifyPivot, adapter-confirmed blocks, role-tagged repairs, timed idle/terminal Stop, follow cancellation. Reply-only recall exempts action latency; cancelled-ID reuse preserves dispatch order.
- Worlds: `demo/fabric-server.md#populated-worlds-and-snapshot-copies`. CI/low-level flat; interactive populated. Imports never overwrite worlds.
- Model retries/Decision: `docs/runbooks/native-model-resilience.md`, `output_contract` tests (offline≠live latency).
- Model retries: `docs/runbooks/native-model-resilience.md`. Strict `Decision`: object action, encoded args_json. `cargo test -p craftmax-minecraft-product --test output_contract`: offline parity.
- `admission_reply` commits before Slow; `concierge_reply` already spoken. `COGLET_BIN=... node --test examples/flightdeck/test/resident-product.test.mjs`: held-provider≠live Fabric timing.
- `product_loop/follow.rs`: only adapter-confirmed 5s legs renew under original flight/intent. Stop/steering/custody loss/uncertain receipts end renewal. `resident-follow.test.mjs`: COGLET_BIN required; loopback≠Fabric.
- Placement rails/tests: `adapter/placement-rails.md`.
- Legacy Fast JS deleted; generic Fast belongs in Coglet.
- Companion: `examples/coglet-companion/BOT_AUDIT_WIRING.md`. Capture fences concierge only, not product/Fabric. Compact acknowledged interrupts only; retain suffix/monotonic seq. Host wiring≠autonomous integration.
- Creative place recovery: above cell, west at Y>=318; area stance unchanged. Tests: `bench-approach.test.mjs`, `driver/conformance/bench-approach.test.mjs` (not curriculum proof).
- `product_loop/approach.rs`: unique clamped targets, bounded zero-change retries. native-check lower cardinal stances below foliage/bowls. Owned Fabric `driver/conformance/{bench,tree,fountain}-approach.test.mjs`: geometry≠live curriculum.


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

- Required: [worker reference](../../docs/runbooks/role-note-reference/worker.md) (root-relative unless scoped), `docs/worker-fixture-notes.md`, `docs/runbooks/build-quality-recovery-notes.md`, `docs/runbooks/build-quality-note-continuity.md`; all active.

- Paper/setup/transport: `AGENTS.md`, `demo/close-diagnostic.md`; native clients: `client-adapter/README.md`; text: `minds/replies/`, `minds/reply-filter/README.md`.
- Build/crafting/clear: `minds/core/build.README.md`, `minds/crafting/{README,furnace.README}.md`, `connector/area-clear.README.md`.
- Deck/native/voice: `examples/flightdeck/README.md`, `examples/macos-ptt/README.md`; replay/product: `evals/replay/README.md`, `evals/replies/story-map.json`.

Pip gaze pads: point, episode-ID/default map or sync function; separate clear pads per object. `docs/skills/pip-curriculum/SKILL.md`; `node --test scripts/pip-curriculum/test/*.test.mjs`.
Readiness: `OPTIMIZE.md#flightdeck-readiness-and-terminal-diagnostics` (pinned companion; health≠admission; tests≠Paper).

## Face/voice recovery

Face waits (startup too) are bounded; timeout preserves original Slow handoff. Never retry uncertain speech. Stop aborts Face/pacing before guest cancel. PCM admission deadline releases hung busy lock. Active offline transport test: `node --test examples/flightdeck/test/daemon-flightdeck.test.mjs` (not Paper/live-model proof).

## Suggested commands

Install driver (SDK prepare), minds/evals per `.github/workflows/repopt.yml`; connector for its tests. Node22+ (image/AIDE Node24). `CRAFTMAX_GATE_BASE`: exact base SHA.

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
PR #509: `docs/evidence/reply-filter/d1b-pr509-requalification.md`; six real CLI captures ≠ native acceptance.

## Team

- Team: idle advertised bodies take X/Z-disjoint solid fill/protected clear parcels; hollow/dependent steps sequential. Confirm scoped Stop before replacement. Uncertain regions fence overlapping native builds across bodies/turns until assigned Stop confirms. Wire receipts→registry; parcel outcome→Slow.
- Voice ASR: helper names only, <=64 chars. Rich scene stays post-STT; prompt echoes reject admission. `connector/voice/README.md`.
- Required: `docs/runbooks/session-projections.md`.
- Fast `start` supersedes goals/queues/drafts/follow; `steer` adjusts. Retain late/superseded mutations, not authority. Latest input wins; reject repeated queries; follow≤5s. Goal/steering fixtures≠live/Paper.

- NUCR: 506 frozen negatives (75 instruction/replan, 12 Java DemoModerator). Local javac/java required; no Gradle/download/server. `node --test evals/test/nucr-lock.test.mjs`. Append only; validate pin; retain original 419-row byte hash.

- Census: `node scripts/check-send-site-membership.mjs`; register all non-test modules (offline too); full AST census.
- Factory: companion README. Atomic renewal only; preserve revocations, commit before live pins. Sandbox≠Paper.
- Resident: companion README + `test/resident-product.test.mjs`. Verified WAL rebuilds chat/product, not authority/outbox. Durable trace; roster/online-owner writer fences; vanished binding clears. Fixture≠physical.

- Completion: `construction_required` independent of `build_brief`; unknown blocks done, true sticks; build dispatch=true. Require verified nonsuperseded successful typed changes; Actor completion replans; compact `construction_changed`. Tests: `completion_contract`/`fountain_freshness`≠live geometry.

