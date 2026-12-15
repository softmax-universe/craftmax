# CraftMax worker notes
# Worker notes
- BQ-4 spend/baseline/live proof: `evals/build-quality/NIGHTLY.md`.
- BQ-3 fixtures: `evals/build-quality/PAPER.md`.
- Restart/wake: Deck README; named WAL scope, no custody reset; pending≠terminal.
- Terminal wake test: Node24, `AIDE2_HARNESS_V4=../aide-harness-v4 node --test examples/aide-command-deck/test/terminal-wake.integration.mjs`; PR36 harness. Stop intent/cleanup pending≠terminal.
- Routes: `connector/skill-controller.README.md`; Node≠Paper. Trace: `examples/aide-command-deck/test/trace.test.mjs`; local≠adapter.
- Fabric claims default OFF; boundary fixtures: `enforce-claims=true`. Creative opt-in retains protection. Bubbles: owner-only before spawn, nonpersistent; mocks≠visual proof. HUD: ActionBar packet, not system-chat overlay.
- BQ-4: `evals/build-quality/NIGHTLY.md`.
- BQ-4 run37: `evals/build-quality/NIGHTLY.md`.
- BQ-4 diagnostics: `evals/build-quality/NIGHTLY.md`.
- BQ-3: `evals/build-quality/PAPER.md`; Deck restart: named WAL/no custody reset; pending≠terminal. Owner: ending ended protocol leaks timer; RCON test owns port/isolates reporter.
- Terminal wake (Node24): `AIDE2_HARNESS_V4=../aide-harness-v4 node --test examples/aide-command-deck/test/terminal-wake.integration.mjs`.
- Routes: `connector/skill-controller.README.md`; Node≠Paper. Deck trace: `test/trace.test.mjs`; local≠adapter.
- Fabric claims OFF; fixtures: `enforce-claims=true`. Creative retains protection. Bubbles: owner-only/pre-spawn/nonpersistent; mocks≠visual proof. HUD: ActionBar, not system-chat overlay.
- FD-1: multi-helper mc_reply; prose stays in Deck. Pinned hello uses owned routes; mc_heard uses owner speaker.
- Profiles: strip metadata, latch revocation, cancel with Stop receipts.
- ExpectedDelta: `connector/README.md`, `connector/test/expected-delta*.test.mjs`.
- Required: `docs/runbooks/build-quality-note-continuity.md#repaired-main-integration-instructions`.
- Required: `docs/runbooks/build-quality-note-continuity.md#worker-relocated-2026-12-11`; relocated verbatim, all remain active.

- Fabric reflex invariants/tests: `adapter/body-reflexes.md` (mock≠physical).
- Coglet pins: root Cargo.toml/Cargo.lock; `scripts/coglet_pin.py` guards drift. CONTRIBUTING.md has verification commands, including R3 Wasm qualification before host tests.
- Native planner: 32 sequential actions, optional advisory `build_brief`; valid plans reset consecutive validation failures. Guard with product Cargo + native-product/model/coworld Node tests. Site/reach stalls do not retire core build primitives; learned-skill retirement remains.

- Thinking spans Fast/Slow/settlement; mood outranks HUD clear.
- Pip curriculum: docs/skills/pip-curriculum/SKILL.md. Require independent verifySteer/verifyPivot, adapter-confirmed redirected/continuing blocks, role-tagged repair cells, timed idle+terminal ops on Stop, explicit follow cancellation. Reply-only recall exempts action latency; dispatch order survives cancelled-ID reuse.
- Demo world options and copy/spawn invariants: `demo/fabric-server.md#populated-worlds-and-snapshot-copies`. Low-level/CI stay flat; interactive Fabric defaults populated. Imports never overwrite an existing world.
- Fabric flight mocks must cover both snapTo overloads.
- Model retries/dormant goals: `docs/runbooks/native-model-resilience.md`; Rust/Node tests are offline proof.
- Fast guards: `examples/flightdeck/test/fast-concierge.test.mjs`; HUD smoke needs fresh RCON trace.

- Fabric native placement resolves `Block.updateFromNeighbourShapes` before `setBlock(..., UPDATE_ALL)`; both the new pane/fence/wall and existing neighbors must connect. Action HUD bubbles have a 20-tick idle grace only for automatic work text; explicit Face, Stop and privacy teardown remain immediate. Native mocked-port regression: `CreativeAreaPlacementTest` + `FabricHudTest`; this is not live-client rendering proof.
- Pip: 51 entries; `--suite standard`: 19 L0-L5 episodes; `quick`: 3; `full-10x`: L0-L7. L6 needs independent run/episode-bound `verifyCoordination`; idle/chat is not parcel/unified world completion. `docs/skills/pip-curriculum/SKILL.md`.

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

## Task-local references

All detailed instructions remain active in the verbatim [worker reference](../../docs/runbooks/role-note-reference/worker.md); paths there are repository-root-relative unless a subsystem context is named. Read relevant sections before changes, plus required `docs/worker-fixture-notes.md`, `docs/runbooks/build-quality-recovery-notes.md` and `docs/runbooks/build-quality-note-continuity.md`.

- Paper/setup/transport: `AGENTS.md`, `demo/close-diagnostic.md`; native clients: `client-adapter/README.md`; text: `minds/replies/`, `minds/reply-filter/README.md`.
- Build/crafting/clear: `minds/core/build.README.md`, `minds/crafting/{README,furnace.README}.md`, `connector/area-clear.README.md`.
- Deck/native/voice: `examples/flightdeck/README.md`, `examples/macos-ptt/README.md`; replay/product: `evals/replay/README.md`, `evals/replies/story-map.json`.

Pip gaze pads: point, episode-ID/default map or sync function; separate clear pads per object. `docs/skills/pip-curriculum/SKILL.md`; `node --test scripts/pip-curriculum/test/*.test.mjs`.
## Face/voice recovery

Required invariant: Face reply waits (including startup) are bounded and fail open to the original Concierge Slow handoff; never retry uncertain speech. Stop aborts pending Face/pacing waits before guest cancellation. PCM admission has a separate deadline so a hung admit cannot retain its busy lock. Offline HTTP regression: `node --test examples/flightdeck/test/post-stop-chat.test.mjs`; this is injected transport proof, not Paper/live-model proof.

## Commands, custody and acceptance

Required: [main-integration worker continuity](../../docs/runbooks/bq4-main-integration-worker-continuity.md). All relocated instructions remain active.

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
- CB-5: `adapter/preview.md`; owner-bound revocable approval, scoped cleanup, bare Stop, retained uncertainty; no kit ghosts.
- BQ: `evals/build-quality/JUDGES.md`; settle usage before parsing; malformed text reaches askJudge's one schema retry, not provider failure. Never retry invalid calibration until lucky.
- BQ entrance: inspect recessed planes; sealed frames separate interior/exterior. Lintels need material below both jamb tops, not ground infill/roof-only. Test: `node --test evals/build-quality/test/capture.test.mjs`.

- Deck local-auto: opt-in+marker; custody/presence revokes work. Only original owner/Stop-epoch cancellation survives presence loss; no model epochs.

- Homestead: `skills/cogent/README.md`; Node tests≠Paper qualification.
- Deck: retain model drafts across SSE/saves; sanitize IDs; rejoin never resumes work.
- Fabric/Paper epoch parity; observation-local snapshot fallback. Only owner Stop rotates stop_epoch.
- Cogent: `examples/cogent-e2e/EVIDENCE.md`; offline≠Paper.
Merge-group physical gates retain full story scope and consume `complete-story-baseline`; `changes.full_suite` must therefore be true for every merge group, even when its file diff does not touch the shard scheduler. PR smoke selection remains unchanged. Guard: `node --test evals/test/merge-group-story-baseline.test.mjs`.
## Team

- Team work: idle advertised bodies take X/Z-disjoint solid fill/protected clear parcels. Hollow/dependent steps stay sequential. Scoped Stop must confirm before replacement. Uncertain parcel regions fence overlapping native build dispatch across bodies and turns until the assigned body’s Stop confirms. Original wire receipts feed the registry and a parcel outcome feeds Slow.
- Voice ASR: helper names only, <=64 chars. Rich scene stays post-STT; prompt echoes reject admission. `connector/voice/README.md`.
- Required: `docs/runbooks/session-projections.md`.
- Fast `start` supersedes goals/queues/drafts/follow; `steer` adjusts. Retain late/superseded mutation evidence, not old authority. Latest input wins. Reject repeated queries; follow≤5s. Goal/steering fixtures≠live/Paper.

- NUCR part 2: 506 frozen negatives include 75 shipped instruction/replan projection and 12 offline Java DemoModerator probes. Local javac/java (or JAVA_HOME/bin) required; no Gradle/download/server. Target: `node --test evals/test/nucr-lock.test.mjs`. Authoring appends only and validates the current pin first; retain the original 419-row byte hash.

- Factory gate: `examples/coglet-companion/README.md`.