# Worker notes
- Paper26.4: getLevel, random_tick_speed; compare live inventories. Restart ports two apart. StartupHoldTest fences adoption+attach/400 ticks; body tickets ref-counted.
- Area: `docs/evidence/area-snake/qualification.md`.
- Demo away on; `CRAFTMAX_AWAY_WORK=off` opts out. Normal servers off. Offline work ≠ text/HUD/pose (`test/away-work.test.mjs`).
- Episodic: `test/{episodic-timeline,native-timeline}.test.mjs`; advisory `memory/timeline` survives projections/SSE. Absence/proximity≠air/authorship; require same-cell changes.
- Stale WAL: deploy fresh; retain state. Deck boot Stop: `test/native-stop-races.test.mjs`; CI `factory-companion.yml` runs native restart+Paper.
- Deck `test/native-factory-patches.test.mjs`; release proves Memory commit. Audit omits payload.
- Deck: optional body, owned routes/prefixes, fenced voice/HUD; `test/{native-helper-selection,multi-helper,owner-services}.test.mjs`.
- SDK hello: bad_args retry once/same socket; pose opt-in.
- FSF: `fsf-body.md`, `test/fsf-*.test.mjs`; bind pre-start, preserve floats/epochs, no replay. Mutations reserve till terminal/Stop/body.gone; Follow60s. Transport loss keeps uncertainty; reads release. Inventory pins route/epoch/seq, traces owned routes. Paper HUD needs exact shown; validate IDs early.
- BQ: `evals/build-quality/{PAPER,README}.md`; restart retains named WAL/custody. Pending≠terminal; owner uses ended protocol; RCON test owns port/reporter. Catalog tests preload net guard.
- Fabric claims OFF; fixtures: `enforce-claims=true`. Creative retains protection. Bubbles: owner-only/pre-spawn/nonpersistent; mocks≠visual. HUD: ActionBar, not chat overlay.
- FD-1: multi-helper mc_reply; Deck prose; hello owns routes; mc_heard owns speaker.
- Profiles strip metadata, latch revocation, cancel via Stop receipts. ExpectedDelta: `connector/test/expected-delta*.test.mjs`.
- Required: `docs/runbooks/build-quality-note-continuity.md` in full, including all relocated invariants.

- CB-4: `minds/design/critique.README.md`; custody abort, four ordered identity-bound PNGs, recorded-only/no drift refresh.
- Creative: live `capabilities.creative === true` skips source/chests only; retain hand/preview/digest/bottom-up support/reach/receipts; survival needs source. Tests: `driver/test/creative-build-source.test.mjs minds/test/build-creative.test.js`.
- Clear: `--suite optional`; recheck after probes/before move (`AreaApproachWorkTest`); loaded clearAir is no dig authority, recheck mid-flight. Sparse absence≠air; ≤32 exact receipts.
- Usage: `minds/model-port/USAGE.md`, `driver/test/quickstart-usage-package.test.mjs`; preserve metering/replies/replay, Docker allowlist/writable `/usage`.
- Census: review AST/import/call deltas; refresh changed modules with `driver/test-support/review-send-site-census.mjs`.
- HUD: Deck `test/{hud-mirror,hud,voice-hud,ui}.test.mjs`, macos-ptt `test/*hud*.test.mjs`; cap48, successful-write events, reconnect/turn fences; Node≠Paper.
- Grounding: commit tokens on admission; pin receipt epoch/route/owner/thread; host marks shown.
- Required: [fixture notes](../../docs/worker-fixture-notes.md).
- Pose: fresh owner-only OUTLINE/loaded index. Pin queued socket+Player/menu-view through callbacks; identity-release tokens. Presence epoch retains quit/return, separate Stop; both reach native post-moderation display.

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
- Deck/native/voice: `examples/aide-command-deck/README.md`, `examples/macos-ptt/README.md`; replay/product: `evals/replay/README.md`, `evals/replies/story-map.json`.

## Suggested commands
- Paper: `AGENTS.md`, `demo/run.sh`; retain watchdogs. Tailnet≠auth; no Git secrets. Fabric: `demo/fabric-server.md`. Await RCON; compare slots. Inventory needs snapshot/access/deadline.
- Creative digging: `creative-helper=true` → `BlockWorld.breakMillis` 1ms. `CreativeDigTimingTest`≠Paper.
- Blocks: Paper `mc.place.state` overrides facing. Fabric/client refuse it before effects. Paper `nearest_blocks` requires `include_state:true` for properties. Run `block-states-paper.test.mjs` on disposable survival and creative Paper with matching `CRAFTMAX_CREATIVE_HELPER`.
- `BlockWork`: tick/post-protection generation/cancel checks; count-only hand edits need `sendEquipmentChange`. TaskRunner `stuck`: monotonic 3s. Give: pure StackSlots.transfer, post-callback inventory rechecks; TransferInteraction skips UI only, not protection; full storage never writes/drops. Collection needs delivery capabilities; close controller before Stop grading (follow renewal).
- Menu: fence window/choices; cancel bottom/shift/number/drop/drag; Stop online/offline. Driver `ws`1s handshake destroys TCP/wakes requests, no retry.
- Opening: persist identity/policy, rotate stop/delegation epochs; clean both latches/reset audit baseline. Retain `CRAFTMAX_CLOSE_EVIDENCE`. Tokens/runtime closure/optional/limit fences: `docs/demo/wire.md`.
- TLS (`OutboxTest`/`SecureEndpointTest`): drain<2s; replacement blocked despite pongs; force-close250ms/independent close/one ping. NDJSON line/write+TCP_NODELAY, retain tests. WSS: `demo/close-diagnostic.md`; EPIPE: `ops/image/PRODUCT.md`.
- Runtime: `connector/runtime/README.md`; arm lease in the ready-consuming turn; retain watchdog/SDK pins.

Install driver normally (SDK prepare required), minds and evals per `.github/workflows/repopt.yml`; connector for connector tests. Node22+ (image/AIDE paths may require Node24). Set `CRAFTMAX_GATE_BASE` to exact base SHA.

`repopt doctor . --run-probes --quiz`; `bash scripts/check.sh fast`; `npm --prefix driver test`; `npm --prefix connector test`; `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`. Physical scope: `evals/gate/README.md`; never weaken consent/claim/watchdog gates.
- Required: `docs/runbooks/build-quality-recovery-notes.md`.

- Craft/furnace slots/intents/conservation/writer fencing: `minds/crafting/{README,furnace.README}.md`; empty fuel may burn. AIDE `mc_recipe`: `connector/data/README.md`, offline version-pinned graph; plans use hypothetical stock/stations, never world authority. Low-eye visibility≠action LOS: basement nearest-first cuts, bounded ground inspection for walking occlusion, never blind digs.
- `adapter/recipes.md`: opt-in plain recipes, 2x2/table/stonecutter, detached cooking, coal/charcoal capacity, atomic output≠native furnace parity. `driver/smoke/recipes-paper.test.mjs` on/off; `no_workstation` needs schema+generated declarations.

## Physical and replay acceptance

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

- Gateway: `connector/gateway/README.md`; Node24 `scripts/test-pack-connector.mjs`. Preserve host links/text ledgers; mirror cogentGuides.
- Coglet village CI: `coglets/`, `driver/`, `connector/`, `minds/`, `spec/`, own workflow; otherwise manual dispatch. Align Rust caches with `check.py`; local-runtime/SDK qualifier share `host/target`.
- CB-3: `connector/creative-build.README.md`; validate CB-1 part-label SHA-256 pre-projection; bind cells/source/bounds into digest/lease approval; bound recovery. AIDE cap4096/wire unchanged. Paginate receipts/retain failed IDs/fresh recovery. Serialize deliveries; scoped Stop fences successors, bare Stop bypasses held work/full cache. Test connector/driver+owned Paper; pace queries.

- `scripts/check.sh fast|full`; `scripts/check.sh secrets IMAGE.tar`; `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs` (CVEs #212).
- Minds tests: `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`. Villager: offline guard, coordinate-backed directions/citations; validate `packs/demo-town`, run `node --test minds/villager/` and `node evals/villager/run.mjs` (minds deps/offline guard). `CRAFTMAX_ISOLATION_PAPER=1` proves foreign isolation.
- MCP: `driver/test/mcp.test.mjs`, `--suite mcp --suite examples`; real SDK stdio/schema constraints/text gate; close fixture connector before mutation, verify Mineflayer/RCON separately. AIDE/FL-3 + scale: `project.md`, `ops/aide-scale/README.md`; ack≠completion, cgroup includes bwrap children, retain failures/stops.

- Image: `ops/image/PRODUCT.md`; AIDE2/v4 Node24.12, controller lock, dereference pinned links; Paper≠synthetic, socket-only EPIPE.
- Custody: `minds/memory/custody.README.md`. Status/stock bypass accept/drain; synchronous stock only (query also emits state). Reconnect/resume request fresh state. Controls fence epochs/outbox before stop; recheck after reentrant authorization.
- Owner-offline stops all families; explicit resume required. Confirmed cancel releases context but retains ledger/IDs; test cross-family successors.
- D1b: six real CLIs, never hash-only refresh. Small-jobs: pre-effect follow/collect/give captures; receive faults latch flush; close fences late receipts.

- Clear: `connector/area-clear.README.md`. Authorize reads/generic+op receipts; hypothetical feet/eyes/first-hit LOS; rank coverage/elevation/distance, recheck arrival. Finite endpoints after NO_PATH; stop on reach; Fabric real/hypothetical policy agrees. Creative clear_area≤8 protected cells/tick+hover; survival timing/guards/cap96 intact. Paper20x10x20:radius16; reinstall SDK post-schema.
- Scan: rank air with stone; retain support at cap256.

## Deck voice

- PCM ≤2MB; cancel on disconnect/deadline. TTS max2 retries (network/429/5xx), status retained/body redacted. Busy chat steers/echoes/drops batch (4 pending/4096B); follow gets FSF Stop. Stop/loss discard steering.

- Deck `test/{progress,inspector,ui}.test.mjs`: counts≠ACKs; only visible Errors read. UI: README#ui-module-ownership.

- Deck: `test/native-*.test.mjs`; release/`CRAFTMAX_INIT=1`. Node≠Paper. Stop pins owner/route; reconnect drops inventory.
- Native: state≤16KiB/receipts≤8KiB; keep totals/truncation. Steering pins snapshots. Plans≤32KiB. Prose requires adult custody/committed observations. Cold WAMR may time out.

- Inventory epochs fence snapshots/helper ABA; position updates preserve custody. POST timeout65s uncertain; never auto-retry.
- Voice: Deck README; pinned chat/server keys/opt-in/no replay; response-ID/late audio/permission fences, close tracks/context. Mute track `enabled` after late permission, independent TTS/jobs. Consume ignored Pip IDs≠privacy. `outcome.mjs` inner status owns chips; RPC/follow≠completion.
- PTT: `examples/macos-ptt/README.md`+tests; smoke≠acoustics. Partials display-only; release≤1.5s/latest nonempty else same-turn WAV≤1MB (cloud WAV). Fence callbacks/focus/permission; no retry/client keys. Silent reconnect/loss cancels. Signals/EOF+timed SIGKILL; atomic lock/no blind PID kill.
- Activity: bounded public events; `test/{activity,ui}.test.mjs`.

- CB-5: `adapter/preview.md`; owner-bound revocable approval, scoped cleanup, bare Stop, retained uncertainty; no kit ghosts.
- BQ evidence: `evals/build-quality/README.md`; refused/question may lack a target. Match specified target properties to world state; identifier-only receipts never attest property transitions.
- BQ entrance: inspect recesses; sealed frames divide inside/outside; narrow lintels need material below both jamb tops, not ground/roof infill. `evals/build-quality/test/capture.test.mjs`.

- Deck/World-Memory: fresh command queries≠voice prewarm; strip only flat app `landmark` metadata; keep receipt-confirmed mutations.
- Deck local-auto: opt-in+marker; custody/presence revokes work. Only original owner/Stop-epoch cancellation survives presence loss; no model epochs.

- Homestead: `skills/cogent/README.md`; Node tests≠Paper qualification.
- Deck: retain model drafts across SSE/saves; sanitize IDs; rejoin never resumes work.
- Fabric/Paper epoch parity; observation-local snapshot fallback. Only owner Stop rotates stop_epoch.
- Cogent: `examples/cogent-e2e/EVIDENCE.md`; offline≠Paper.
