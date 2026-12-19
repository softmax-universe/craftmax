# CraftMax worker notes
- Spatial queries (#1179): query-only collision footprints/sweeps use claimed + getChunkNow per cell, never live-level collision callbacks. Lava is unknown, not water; reach validates start and counts it toward budget. Voxel legends reserve special glyphs and stay <=64. Unit/Fabric fixtures are not live-world proof.
- #1028: Cargo `cottage_features`/`completion_requirements`. Unknown blocks done; offline≠live.
- Bench #917: `bench_plan`≠live proof.
- App: `docs/runbooks/craftmax-app-mini-one.md`.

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

- build_plan spatial macros compile in product `spatial.rs` into ordinary adapter ops; input remains 1..256, expansion <=512, part_id fans out to each child. `cargo test --locked -p craftmax-minecraft-product --test spatial_plan` checks offline geometry only. hollow_box uses y as floor and total exterior height; skip_floor/no floor preserves y during clearance. stairs clears all entry/tread headroom before any atomic place.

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

## Deck and voice

## Physical, replay, operations and Deck acceptance

- Required before physical/replay, exams, ops, Deck/PTT/voice, CB-3/CB-5, BQ, World-Memory: [active instructions](../../docs/runbooks/merge-note-physical-continuity.md#worker-instructions). All safety, commands and evidence restrictions remain active; relocation never qualifies recordings/fixtures/partial captures as physical success.
- Offline trends: `ops/load/soak-trend.README.md`; caller thresholds≠soak clearance.

## Suggested mechanisms

- Scan: rank air with stone; retain support at cap256.

## Deck voice

- Required: [Dec12 worker continuity](../../docs/runbooks/pr86-dec12-worker-continuity.md), all active.

- Deck: counts≠ACKs; visible Errors only. UI checks/pins: Deck README. Retire native context on owner transfer. Publish after selection with inspector scope.

- PTT: `examples/macos-ptt/README.md`+tests; smoke≠acoustics. 24kHz PCM≤100ms → `/api/voice/pcm` → server-only Realtime STT. Server VAD (no slicing), 4o-transcribe/en/build vocabulary; direct HUD partials bypass companion/debounce. Release flushes uncommitted tail, joins finals, admits once. Bounded same-turn WAV fallback on STT failure; no admission retry. Fence callbacks/focus/permission; no client keys. Compile/signals: macOS CI.
- Activity: bounded public; `test/{activity,ui}.test.mjs`.

- Homestead: `skills/cogent/README.md`; Node tests≠Paper qualification.
- Cogent: `examples/cogent-e2e/EVIDENCE.md`; offline≠Paper.
Merge groups retain full story scope/`complete-story-baseline`: `changes.full_suite=true` regardless of diff; PR smoke unchanged. Guard: `node --test evals/test/merge-group-story-baseline.test.mjs`.
## Team

- Team work: idle advertised bodies take X/Z-disjoint solid fill/protected clear parcels. Hollow/dependent steps stay sequential. Scoped Stop must confirm before replacement. Uncertain parcel regions fence overlapping native build dispatch across bodies and turns until the assigned body’s Stop confirms. Original wire receipts feed the registry and a parcel outcome feeds Slow.
- Voice ASR: helper names only, <=64 chars. Rich scene stays post-STT; prompt echoes reject admission. `connector/voice/README.md`.
- Required: `docs/runbooks/session-projections.md`.
- Fast `start` supersedes goals/queues/drafts/follow; `steer` adjusts. Retain late/superseded mutation evidence, not old authority. Latest input wins. Reject repeated queries; follow≤5s. Goal/steering fixtures≠live/Paper.

- NUCR part 2: 506 frozen negatives include 75 shipped instruction/replan projection and 12 offline Java DemoModerator probes. Local javac/java (or JAVA_HOME/bin) required; no Gradle/download/server. Target: `node --test evals/test/nucr-lock.test.mjs`. Authoring appends only and validates the current pin first; retain the original 419-row byte hash.

- Census: `node scripts/check-send-site-membership.mjs`; register non-test modules (offline too), then run full AST census.
- Factory gate: `examples/coglet-companion/README.md`. Pin/tests; sandbox≠Paper.
- Deck commands/pins/UI: Flightdeck README (daemon:25801), pairing: scripts/softmax-pip.mjs. Readiness: OPTIMIZE.md#flightdeck-readiness-and-terminal-diagnostics; health is not admission. Overlay/owner/app: docs/runbooks/provenance-overlay.md, evals/owner/helper-ui.README.md, docs/runbooks/craftmax-app-mini-one.md.
- Chat/Voice tries Fast (`CRAFTMAX_FAST_MODEL`, not Slow overrides); admission_reply commits before Slow, concierge_reply already spoken. Model resilience: `docs/runbooks/native-model-resilience.md`; strict Decision has object action and encoded args_json.
- Face waits bounded; timeout keeps Slow handoff. Stop aborts Face/pacing before guest cancel; PCM deadline releases busy lock. ASR names <=64 chars, rich scene post-STT; reject echoes (`connector/voice/README.md`).
- Deck counts != ACKs; Errors visible. Transfer retires native context; publish after scoped selection. Disconnect clears session/roster/selection; retain drafts across SSE/saves, sanitize IDs; rejoin never resumes.
- Setup: local units first; AGENTS.md has installs/dispatch. Node22+. CRAFTMAX_GATE_BASE=exact base; resident tests need COGLET_BIN.
- Merge groups: full story baseline (`changes.full_suite=true`); PR smoke unchanged; `evals/test/merge-group-story-baseline.test.mjs`.
- Census includes offline non-test modules. NUCR: 506 negatives, local JDK, append-only pin/original419 hash (`evals/test/nucr-lock.test.mjs`).
