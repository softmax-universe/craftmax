# CraftMax worker notes

Owner: evals/owner/helper-ui.README.md.
Flightdeck JS orchestration deleted; historical Deck commands inactive.
Commands/limits: `examples/flightdeck/README.md`; demo daemon:25801.
Transport smoke≠autonomous-model/world/acoustic/train-readiness proof.

- Actors: pinned Rust daemon tests; partial receipts escalate, superseded receipts are history.
Boot: `node --test scripts/{demo-coglet,smoke-coglet-boot}.test.mjs`.
- Fabric: `adapter/fabric/README.md`; `adapter/body-reflexes.md` (mock≠physical); cache: `demo/fabric-server.md`.
- Planner: 32 sequential actions + advisory `build_brief`; valid plans reset invalid retries. Cargo/native-product/model/coworld tests. Retain core primitives/learned retirement on stalls; knowledge unknown≠air/support/permission. Mixed slots, isolated harvest. Regen: connector ci + `scripts/generate-product-knowledge.mjs`.
- Coglet pins: Cargo.toml/Cargo.lock + mirrors; CONTRIBUTING.md (Wasm before host). Coglet #1007 shares retained journal payloads; preserve the 50ms product gate.
- Actor terrain programs: `node --test examples/flightdeck/test/actor-{programs,routing}.test.mjs`; `cargo test --locked -p craftmax-minecraft-product`. Level uses bounded ground-to-ceiling volume, preserves solids through floor, drains water via filtered clear before air-only fill. Offline voxel fixtures do not establish live fluid physics or model selection.
- Actor terrain: `node --test examples/flightdeck/test/actor-{programs,routing}.test.mjs`; `cargo test --locked -p craftmax-minecraft-product`. Bounded volume; floor solids; drain then fill. Fixtures≠fluid/model.

- Actors: pinned companion source; `node --test examples/flightdeck/test/actor-*.test.mjs`. Partial receipts escalate; superseded receipts are history.
- Actors: pinned companion source; `node --test examples/flightdeck/test/actor-*.test.mjs`. Partial receipts escalate; superseded receipts are history. Level: drain then fill; fixtures≠fluid.
- Actors: pinned companion source; `node --test examples/flightdeck/test/actor-*.test.mjs`. Partial receipts escalate; superseded=history. Level: drain/fill; mocks≠fluid.
- Actors: pinned companion source; `node --test examples/flightdeck/test/actor-*.test.mjs`. Partial receipts escalate; superseded=history. Level: exposed columns; mocks≠fluid.
- Fabric: `adapter/fabric/README.md` (creative radius; strict 16x16); `adapter/body-reflexes.md` (mock≠physical); cache: `demo/fabric-server.md`.
- Planner: 32 sequential actions + advisory `build_brief`; valid plans reset invalid retries. Product Cargo + native-product/model/coworld tests. Site/reach stalls retain core primitives; learned retirement intact. Blueprints/knowledge advisory: unknown≠air/support/permission. Mixed slots, isolated harvest. Regen knowledge: connector ci + `scripts/generate-product-knowledge.mjs`.
- Coglet pins: Cargo.toml/Cargo.lock; `scripts/coglet_pin.py`. Verify per CONTRIBUTING.md (R3 Wasm before host).

- Pip: `docs/skills/pip-curriculum/SKILL.md`; independent verifySteer/verifyPivot, adapter-confirmed redirected/continuing blocks, role-tagged repairs, timed idle+terminal Stop, explicit follow cancellation. Reply-only recall exempts action latency; dispatch order survives cancelled-ID reuse.
- Demo world options and copy/spawn invariants: `demo/fabric-server.md#populated-worlds-and-snapshot-copies`. Low-level/CI stay flat; interactive Fabric defaults populated. Imports never overwrite an existing world.
- Model retries: `docs/runbooks/native-model-resilience.md` (offline tests).
- Legacy Fast JS fixtures are deleted; generic Fast policy belongs in Coglet.
- Worlds: `demo/fabric-server.md#populated-worlds-and-snapshot-copies`; CI flat, interactive populated; never overwrite existing worlds.
- Fabric flight mocks: both snapTo overloads.
- Model retries: `docs/runbooks/native-model-resilience.md` (offline tests).
- Fast: `test/fast-concierge.test.mjs` (Flightdeck); HUD needs RCON.
- Creative place recovery: above cell, west at Y>=318; area stance unchanged. Offline `bench-approach.test.mjs`; owned Fabric `driver/conformance/bench-approach.test.mjs` (not curriculum proof).

- Fabric: resolve `Block.updateFromNeighbourShapes` before `setBlock(..., UPDATE_ALL)`; connect new/existing neighbors. HUD auto-work text alone gets 20-tick idle grace; Face/Stop/privacy clear immediately. `CreativeAreaPlacementTest` + `FabricHudTest` are mocks, not live rendering.
- Pip suites and counts: `docs/skills/pip-curriculum/SKILL.md`. L6 requires run/episode-bound `verifyCoordination`; idle/chat is not world completion.

- Required: [worker continuity](../../docs/runbooks/realtime-stt-merge-worker-continuity.md), all instructions remain active.
- Required: [main integration continuity](../../docs/runbooks/realtime-stt-main-voice-continuity.md), all instructions remain active.

- Required: [active preamble](../../docs/runbooks/pr86-successor-worker-preamble.md).
- Co-builder failure: confirm its Stop before releasing regions; unknown Stop retains fences. Delegate walkers only nearby parcels. Creative replacement keeps break/use protection and excludes block entities/negative hardness.

## Required invariants

- Boundaries: `project.md`; acceptance: `judge.md`; setup/resume/unknown-write reconciliation: `session-gotchas.md`. Never reconstruct tapes, repair recordings or count `notRun` as passing.
- Protocol changes update schemas/examples/codes together in `spec/v0.1/`. Credentials stay out of argv/logs/Git (`docs/adr/001-connector-security.md`). Trusted textSafety and final owner/session/body/epoch admission remain mandatory, including after reentrant callbacks.
- Never retry uncertain POSTs, transfers or text. Stop/custody loss fences producers before replacement; retain uncertainty and durable IDs until fresh-state reconciliation. Owner-offline stops every family; explicit resume required.
- Model behavior fixes belong in traces/prompts/schemas/grounding/evals, not regex routers or weakened safety. Source ratchet: <=1000 physical lines, <=500 in minds; existing ceilings shrink only.
- Paper/native claims require actual owned physical execution. Node, mock, replay, smoke and admission ACKs are not world completion or acoustic evidence. Preserve failed prefixes, exact IDs and both replay classes.

## References

Required: [worker reference](../../docs/runbooks/role-note-reference/worker.md) (root-relative paths unless scoped), `docs/worker-fixture-notes.md`, `docs/runbooks/build-quality-recovery-notes.md`, `docs/runbooks/build-quality-note-continuity.md`. All instructions remain active.

- Paper/setup/transport: `AGENTS.md`, `demo/close-diagnostic.md`; native clients: `client-adapter/README.md`; text: `minds/replies/`, `minds/reply-filter/README.md`.
- Build/crafting/clear: `minds/core/build.README.md`, `minds/crafting/{README,furnace.README}.md`, `connector/area-clear.README.md`.
- Deck/native/voice: `examples/flightdeck/README.md`, `examples/macos-ptt/README.md`; replay/product: `evals/replay/README.md`, `evals/replies/story-map.json`.

Pip gaze pads: point, episode-ID/default map or sync function; separate clear pads per object. `docs/skills/pip-curriculum/SKILL.md`; `node --test scripts/pip-curriculum/test/*.test.mjs`.
Readiness: `OPTIMIZE.md#flightdeck-readiness-and-terminal-diagnostics` (pinned companion; health≠admission; tests≠Paper).

## Face/voice recovery

Face waits (startup too) are bounded; timeout preserves original Slow handoff. Never retry uncertain speech. Stop aborts Face/pacing before guest cancel. PCM admission deadline releases hung busy lock. Active offline transport test: `node --test examples/flightdeck/test/daemon-flightdeck.test.mjs` (not Paper/live-model proof).

## Suggested commands

Install driver (SDK prepare), minds/evals per `.github/workflows/repopt.yml`; connector for its tests. Node22+ (image/AIDE Node24). `CRAFTMAX_GATE_BASE`: exact base SHA.

- `minds/core/build.README.md`: frozen RGB/membership; survival intact. Tests: `creative-palette.test.js`, `BuildPaletteTest`, `--suite build`, `scripts/test-palette-packaging.py`. Dry: zero `mc.*`/scans; absent/stale stock unknown.
- Grounding: `minds/README.md`; session+sequence receipts, trusted typed hints/owner aliases only. Text: `minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js`, `evals/{replies,limits}/`; owner-wide reservations/Stop, pre-effect ACK/unsent retirement.
- Programs: `minds/test/{programs,program-owner}.test.js`; floor-cell goto receipts, parse before kit/claim gates, kill/exhaustion latch, reject FIFOs. Learning/privacy/expiry: `minds/programs/LEARNING.md`.

- Hypotheses: `minds/memory/hypotheses.README.md` (offline advisory).

## Minds and custody

- Craft/furnace slots/intents/conservation/writer fencing: `minds/crafting/{README,furnace.README}.md`; empty fuel may burn. AIDE `mc_recipe`: `connector/data/README.md`, offline version-pinned graph; plans use hypothetical stock/stations, never world authority. Low-eye visibility≠action LOS: basement nearest-first cuts, bounded ground inspection for walking occlusion, never blind digs.
- `adapter/recipes.md`: opt-in plain recipes, 2x2/table/stonecutter, detached cooking, coal/charcoal capacity, atomic output≠native furnace parity. `driver/smoke/recipes-paper.test.mjs` on/off; `no_workstation` needs schema+generated declarations.

## Physical, replay, operations and Deck acceptance

- Required before physical/replay, exams, ops, Deck/PTT/voice, CB-3/CB-5, BQ, World-Memory: [active instructions](../../docs/runbooks/merge-note-physical-continuity.md#worker-instructions). All safety, commands and evidence restrictions remain active; relocation never qualifies recordings/fixtures/partial captures as physical success.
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

- Gateway: `connector/gateway/README.md`; `node scripts/test-pack-connector.mjs` (Node24+): isolated package. Keep host links/text ledgers; mirror `cogentGuides` in `docs/cogent-guide.md`.
- Coglet village CI: `coglets/`, `driver/`, `connector/`, `minds/`, `spec/`, own workflow; otherwise manual dispatch. Align Rust caches with `check.py`; local-runtime/SDK qualifier share `host/target`.
- CB-3: `connector/creative-build.README.md`; validate CB-1 part-label SHA-256 pre-projection; bind cells/source/bounds into digest/lease approval; bound recovery. AIDE cap4096/wire unchanged. Paginate receipts/retain failed IDs/fresh recovery. Serialize deliveries; scoped Stop fences successors, bare Stop bypasses held work/full cache. Test connector/driver+owned Paper; pace queries.

- `scripts/check.sh fast|full`; `scripts/check.sh secrets IMAGE.tar`; `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs` (CVEs #212).
- Minds tests: `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`. Villager: offline guard, coordinate-backed directions/citations; validate `packs/demo-town`, run `node --test minds/villager/` and `node evals/villager/run.mjs` (minds deps/offline guard). `CRAFTMAX_ISOLATION_PAPER=1` proves foreign isolation.
- MCP: `driver/test/mcp.test.mjs`, `--suite mcp --suite examples`; real SDK stdio/schema constraints/text gate; close fixture connector before mutation, verify Mineflayer/RCON separately. AIDE/FL-3 + scale: `project.md`, `ops/aide-scale/README.md`; ack≠completion, cgroup includes bwrap children, retain failures/stops.

- D1b: six real CLIs, never hash-only refresh. Small-jobs: pre-effect follow/collect/give captures; receive faults latch flush; close fences late receipts.

- Fast-loop: `examples/aide-fast-loop/DAEMON.md`; canonical-spec tests. Reserve owner/body before discovery; concurrent commands (Stop too) refuse/no queue. Idle Stop accepts stale observations. Hash local daemon.
- Clear: `connector/area-clear.README.md`. Authorize reads/generic+op receipts; hypothetical feet/eyes/first-hit LOS; rank coverage/elevation/distance, recheck arrival. Finite endpoints after NO_PATH; stop on reach; Fabric real/hypothetical policy agrees. Creative clear_area≤8 protected cells/tick+hover; survival timing/guards/cap96 intact. Paper20x10x20:radius16; reinstall SDK post-schema.
- Scan: rank air with stone; retain support at cap256.

## Deck voice

- Required: [Dec12 worker continuity](../../docs/runbooks/pr86-dec12-worker-continuity.md), all active.
- PCM ≤2MB; cancel on disconnect/deadline. TTS max2 retries (network/429/5xx), status retained/body redacted. Busy chat <=4/4096 bytes, discarded on Stop/custody loss. Tests≠acoustics.

- Deck: counts≠ACKs; visible Errors only. UI checks/pins: Deck README. Retire native context on owner transfer. Publish after selection with inspector scope.

- Deck: `test/native-*.test.mjs`; release/`CRAFTMAX_INIT=1`. Node≠Paper. Stop pins owner/route; reconnect drops inventory.

- Inventory epochs fence snapshots/helper ABA; position updates preserve custody. POST timeout65s uncertain; never auto-retry.
- Voice: Deck README; pinned chat/server keys/opt-in/no replay; response-ID/late audio/permission fences, close tracks/context. Mute track `enabled` after late permission, independent TTS/jobs. Consume ignored Pip IDs≠privacy. `outcome.mjs` inner status owns chips; RPC/follow≠completion.
- PTT: `examples/macos-ptt/README.md`+tests; smoke≠acoustics. 24kHz PCM≤100ms → `/api/voice/pcm` → server-only Realtime STT. Server VAD (no slicing), 4o-transcribe/en/build vocabulary; direct HUD partials bypass companion/debounce. Release flushes uncommitted tail, joins finals, admits once. Bounded same-turn WAV fallback on STT failure; no admission retry. Fence callbacks/focus/permission; no client keys. Compile/signals: macOS CI.
- Activity: bounded public; `test/{activity,ui}.test.mjs`.

- BQ entrance: inspect recesses; sealed frames divide inside/outside; narrow lintels need material below both jamb tops, not ground/roof infill. `evals/build-quality/test/capture.test.mjs`.

- Deck local-auto: opt-in+marker; custody/presence revokes work. Only original owner/Stop-epoch cancellation survives presence loss; no model epochs.

- Homestead: `skills/cogent/README.md`; Node tests≠Paper qualification.
- Deck: retain model drafts across SSE/saves; sanitize IDs; rejoin never resumes work.
- Fabric/Paper epoch parity; observation-local snapshot fallback. Only owner Stop rotates stop_epoch.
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