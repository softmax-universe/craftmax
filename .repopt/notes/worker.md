# CraftMax workers

- Factory: smoke≠Paper; rejection≠failure; verifier facts≠summary (`receipt_completion.rs`).

- Pip: docs/skills/pip-curriculum/.
- Build: batches32; fill≤2 writes/tick.
- Rack: user localStorage, not jobs; `ui-panels.test.mjs`.
- Coach: `docs/skills/pip-coach/SKILL.md`.
- Rack disclosure is user-owned localStorage state, never job state; guard: `ui-panels.test.mjs`.
- Uncertain adapter receipt → Slow mc.query; discard batch, no replay. Face: one bubble; capped full text + exact shown_text, no full-reply badge.
- Complete CI catalogs: `demo/story-shards.mjs plan/run/aggregate` partitions every executable ID across fresh baseline/claims-off/restored Paper fixtures under original per-story budgets. Planner and executors pin the same head. `CRAFTMAX_STORY_RESULTS` reuses aggregate baseline rows only after exact Git SHA, full membership and score validation; PR full-story reuse acquires no new Paper. Ordinary PR execution still requires explicit `pr-smoke`. Missing/stale artifacts fail closed; never refresh D1b hashes without six real public CLI qualifications.
- CI catalogs: `demo/story-shards.mjs plan/run/aggregate` covers every executable ID on fresh baseline/claims-off/restored Paper with original budgets. Pin planner/executors to one head. `CRAFTMAX_STORY_RESULTS` requires exact SHA/full membership/scores; PR reuse boots no Paper, ordinary PR execution requires `pr-smoke`. Missing/stale refuses; D1b needs six real CLIs.
- `demo/story-shards.mjs plan/run/aggregate`: all executable IDs, fresh baseline/claims-off/restored Paper, original budgets, same planner/executor head. `CRAFTMAX_STORY_RESULTS`: exact SHA/full membership/scores; PR reuse boots no Paper, ordinary PR requires `pr-smoke`. Missing/stale refuses; D1b needs six real CLIs.
- `demo/story-shards.mjs`: plan/run/aggregate all executable IDs, fresh baseline/claims-off/restored Paper, original budgets, one head. `CRAFTMAX_STORY_RESULTS`: exact SHA/full membership/scores; PR reuse boots no Paper, else `pr-smoke`. Missing/stale refuses; D1b: six real CLIs.

- Coworld: durable inbox byte cursor, no cap raises/rewrites. Real Wasm/reopen: `coworld-native.test.mjs`; offline16≠native.

- Required: [relocated worker notes](../../docs/runbooks/pr86-relocated-worker-notes.md), all active.
# Worker notes
- Paper26.4: getLevel, random_tick_speed; compare live inventories. Restart ports 2 apart. StartupHoldTest fences adoption+attach/400 ticks; body tickets ref-counted.
- Area: `docs/evidence/area-snake/qualification.md`
- Demo away on, `CRAFTMAX_AWAY_WORK=off` opts out. Normal servers off. Offline work ≠ text/HUD/pose (`test/away-work.test.mjs`).
- Episodic: `test/{episodic-timeline,native-timeline}.test.mjs`; advisory `memory/timeline` survives projections/SSE. Absence/proximity≠air/authorship; require same-cell changes.
- Stale WAL: deploy fresh. Deck boot Stop: `test/native-stop-races.test.mjs`; CI `factory-companion.yml` runs native restart+Paper.
- Deck `test/native-factory-patches.test.mjs`; release proves Memory commit. Audit omits payload. `test/ui-retained-state.test.mjs`.
- Deck: optional body, owned routes/prefixes, fenced voice/HUD; `test/{native-helper-selection,multi-helper,owner-services}.test.mjs`.
- SDK: `npm --prefix driver ci` refreshes schemas. Plain hello bad_args retries once/same socket; pose opt-in.
- FSF: `fsf-body.md`, `test/fsf-*.test.mjs`; bind pre-start, preserve floats/epochs, no replay. Mutations reserve until terminal/Stop/body.gone; Follow60s. Transport loss retains uncertainty; reads release. Inventory pins route/epoch/seq, traces owned routes. Paper HUD needs exact shown; validate IDs early.
- BQ: `evals/build-quality/{PAPER,README}.md`; restart retains named WAL/custody. Pending≠terminal; owner uses ended protocol; RCON test owns port/reporter. Catalog tests preload network guard.
- Fabric claims OFF; fixtures: `enforce-claims=true`. Creative retains protection. Bubbles: owner-only/pre-spawn/nonpersistent; mocks≠visual proof. HUD: PTT only—cursor/partials/final 2s/blank; no helper status.
- FD-1: mc_reply multi-helper; hello owns routes; mc_heard owns speaker. Spawn fixtures pin nonce/presence (Deck README).
- Profiles strip metadata, latch revocation, cancel via Stop receipts. ExpectedDelta: `connector/test/expected-delta*.test.mjs`.
- Required: `docs/runbooks/build-quality-note-continuity.md` in full, including all relocated invariants.


- Required: [successor integration preamble](../../docs/runbooks/pr86-successor-worker-preamble.md), all active.
## Required invariants

- Boundaries `project.md`; acceptance `judge.md`; setup/resume/unknown-write reconciliation/triage `session-gotchas.md`. Never repair recordings/reconstruct tapes/count `notRun` as pass.
- Skills: `skills/cogent/README.md`; sink `connector/ticket-sink.mjs`. Keep requiredOps; refuse compound prose pre-effect. Proof: act+host objectives; build/haul world proof. Retrieval≠authority.
- `docs/adr/001-connector-security.md`: redact credentials/no env logs. `spec/v0.1/` schemas/examples/codes together (Node22+/networknt2020-12). Sends need trusted `textSafety`; raw probes: fixture-client. Test extracted-kit + `driver/test/text-safety.test.mjs`; AST review before census refresh.

- Text #71 (policy in `project.md`): shared `~/.craftmax-text-safety`, no tool templates; validate before next()/last-hop, session/body ABA fences. Logical≠wire IDs; click≠revocation lease; `too_late` terminal/no retry. Facts only, live recovery producer, non-demo packs/vocabulary fail closed. `product-owner-wall` pre-effect clarification/receipts/nested core; receive faults latch flush.
- Never retry uncertain POST/transfers/text (`connector/README.md`). Delegation: trusted envelope/final admission, durable grants/immediate revocation, preserve parked work (`docs/ideas/wayfolk-owner-delegation.md`).
- Ratchet: `scripts/file_size_ratchet.py`, `CONTRIBUTING.md#source-size-ratchet`; source≤1000/minds500/shrink-only. Install driver/minds/evals; `CRAFTMAX_GATE_BASE`=base SHA. Full: fresh owned Paper/jobs consent; only prose skips physical, bad refs/unknown paths refuse. Fix model traces/prompts/schema/grounding/evals, not regex or weaker safety/auth. actionlint; no runner in job-env.

## Paper and adapter

- Mandatory reading before Paper/adapter work: `docs/runbooks/worker-paper-adapter.md`. All relocated safety and acceptance instructions remain active.
- Kit: tunnels down/unaddressed/unrouted; retain network-none/cap-drop. Sight: predicate-wait; draining misses in-flight states.

- Creative digging: `creative-helper=true` → `BlockWorld.breakMillis` 1ms. `CreativeDigTimingTest`≠Paper.
- Blocks: Paper `mc.place.state` overrides facing. Fabric/client refuse it before effects. Paper `nearest_blocks` requires `include_state:true` for properties. Run `block-states-paper.test.mjs` on disposable survival and creative Paper with matching `CRAFTMAX_CREATIVE_HELPER`.
- `BlockWork`: tick/post-protection generation/cancel checks; count-only hand edits need `sendEquipmentChange`. TaskRunner `stuck`: monotonic 3s. Give: pure StackSlots.transfer, post-callback inventory rechecks; TransferInteraction skips UI only, not protection; full storage never writes/drops. Collection needs delivery capabilities; close controller before Stop grading (follow renewal).
- Menu: fence window/choices; cancel bottom/shift/number/drop/drag; Stop online/offline. Driver `ws`1s handshake destroys TCP/wakes requests, no retry.
- Opening: persist identity/policy, rotate stop/delegation epochs; clean both latches/reset audit baseline. Retain `CRAFTMAX_CLOSE_EVIDENCE`. Tokens/runtime closure/optional/limit fences: `docs/demo/wire.md`.
- TLS (`OutboxTest`/`SecureEndpointTest`): drain<2s; replacement blocked despite pongs; force-close250ms/independent close/one ping. NDJSON line/write+TCP_NODELAY, retain tests. WSS: `demo/close-diagnostic.md`; EPIPE: `ops/image/PRODUCT.md`.
- Runtime: `connector/runtime/README.md`; arm lease in the ready-consuming turn; retain watchdog/SDK pins.

## Transport and runtime

- `minds/core/build.README.md`: frozen RGB/membership; survival intact. Tests: `creative-palette.test.js`, `BuildPaletteTest`, `--suite build`, `scripts/test-palette-packaging.py`. Dry: zero `mc.*`/scans; absent/stale stock unknown.
- Grounding: `minds/README.md`; session+sequence receipts, trusted typed hints/owner aliases only. Text: `minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js`, `evals/{replies,limits}/`; owner-wide reservations/Stop, pre-effect ACK/unsent retirement.
- Programs: `minds/test/{programs,program-owner}.test.js`; floor-cell goto receipts, parse before kit/claim gates, kill/exhaustion latch, reject FIFOs. Learning/privacy/expiry: `minds/programs/LEARNING.md`.

## Minds and custody
- Mandatory: `docs/runbooks/build-quality-recovery-notes.md`.

- Craft/furnace slots/intents/conservation/writer fencing: `minds/crafting/{README,furnace.README}.md`; empty fuel may burn. AIDE `mc_recipe`: `connector/data/README.md`, offline version-pinned graph; plans use hypothetical stock/stations, never world authority. Low-eye visibility≠action LOS: basement nearest-first cuts, bounded ground inspection for walking occlusion, never blind digs.
- `adapter/recipes.md`: opt-in plain recipes, 2x2/table/stonecutter, detached cooking, coal/charcoal capacity, atomic output≠native furnace parity. `driver/smoke/recipes-paper.test.mjs` on/off; `no_workstation` needs schema+generated declarations.

## Physical, replay, operations and Deck acceptance

- Mandatory reading before physical/replay acceptance, exams, operations/commands, Deck/PTT/voice, CB-3/CB-5, BQ or World-Memory integration work: [active worker instructions](../../docs/runbooks/merge-note-physical-continuity.md#worker-instructions). All relocated safety invariants, exact commands and evidence restrictions remain active; relocation does not qualify recordings, fixtures or partial captures as physical success.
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

- Gateway guides also mirror `docs/cogent-guide.md`; Village out-of-scope changes require manual dispatch. Packaging/CI rules above remain binding.
- CB-3: trusted preview/digest/lease approval, saturated-cache Stop reserve; details below.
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
- PCM pre-EOF ≤2MB; cancel reads on disconnect/deadline, redact provider errors. MP3 buffered. `test/voice-pcm.test.mjs`≠acoustic latency.
- PCM ≤2MB; cancel on disconnect/deadline. TTS max2 retries (network/429/5xx), status retained/body redacted. Busy chat <=4/4096 bytes, discarded on Stop/custody loss. Tests≠acoustics.
- Mandatory active instructions: [Dec12 worker continuity](../../docs/runbooks/pr86-dec12-worker-continuity.md). All relocated instructions remain in force.
- PCM pre-EOF ≤2MB; cancel reads on disconnect/deadline, redact provider errors. MP3 buffered. `test/voice-pcm.test.mjs`≠acoustic latency. TTS max2 retries (network/429/5xx), retain status/redact body. Busy chat <=4/4096 bytes, discarded on Stop/custody loss.

- Deck `test/{progress,inspector,ui}.test.mjs`: counts≠ACKs; only visible Errors read. UI: README#ui-module-ownership.

- Deck: `test/native-*.test.mjs`; release/`CRAFTMAX_INIT=1`. Node≠Paper. Stop pins owner/route; reconnect drops inventory.

- Inventory epochs fence snapshots/helper ABA; position updates preserve custody. POST timeout65s uncertain; never auto-retry.
- Voice: Deck README; pinned chat/server keys/opt-in/no replay; response-ID/late audio/permission fences, close tracks/context. Mute track `enabled` after late permission, independent TTS/jobs. Consume ignored Pip IDs≠privacy. `outcome.mjs` inner status owns chips; RPC/follow≠completion.
- PTT: `examples/macos-ptt/README.md`+tests; smoke≠acoustics. Native 24kHz PCM≤100ms → full-duplex loopback `/api/voice/pcm` → server-only Realtime STT. One-second commits yield display-only deltas; release flushes tail, joins completed items, admits once. Same-turn bounded PCM→WAV fallback only on STT failure, never admission retry. Fence callbacks/focus/permission; no client keys. Native compile/signal tests run on macOS CI.
- Activity: bounded public; `test/{activity,ui}.test.mjs`.

- CB-5: `adapter/preview.md`; owner-bound revocable approval, scoped cleanup, bare Stop, retained uncertainty; no kit ghosts.
- BQ evidence: `evals/build-quality/README.md`; refused/question may lack a target. Match specified target properties to world state; identifier-only receipts never attest property transitions.
- BQ entrance: inspect recesses; sealed frames divide inside/outside; narrow lintels need material below both jamb tops, not ground/roof infill. `evals/build-quality/test/capture.test.mjs`.

- Deck local-auto: opt-in+marker; custody/presence revokes work. Only original owner/Stop-epoch cancellation survives presence loss; no model epochs.

- Homestead: `skills/cogent/README.md`; Node tests≠Paper qualification.
- Deck: retain model drafts across SSE/saves; sanitize IDs; rejoin never resumes work.
- Fabric/Paper epoch parity; observation-local snapshot fallback. Only owner Stop rotates stop_epoch.
- Cogent: `examples/cogent-e2e/EVIDENCE.md`; offline≠Paper.
