# Worker notes
- Profiles: strip metadata, latch revocation, cancel with Stop receipts.
- ExpectedDelta: `connector/README.md`, `connector/test/expected-delta*.test.mjs`.
- Required topic runbook: `docs/runbooks/build-quality-note-continuity.md` (CB-4/builds, HUD, census, SDK hello, clearing, bubbles, FSF); all relocated instructions apply.
- Mandatory repaired-main instructions: `docs/runbooks/build-quality-note-continuity.md#repaired-main-integration-instructions`; all remain active.

- Usage: `minds/model-port/USAGE.md`; preserve metering/replies/replay. Run its tests + `driver/test/quickstart-usage-package.test.mjs`; align Docker allowlist/writable `/usage`.
- CB-4: `minds/design/critique.README.md`; abort on custody loss. Four ordered PNGs bind recorded-only identities; no drift refresh.
- Census: `driver/test-support/send-site-census/`; review identities, then `node driver/test-support/review-send-site-census.mjs --write-reviewed-snapshot`. Tests never refresh.
- Creative build: live `capabilities.creative === true` alone skips source/chests. Keep preview/digest, bottom-up support/reach/receipts; survival needs source. Tests: `driver/test/creative-build-source.test.mjs minds/test/build-creative.test.js`.
- Clear: `connector/area-clear.README.md`, `--suite optional`; floor before reads/flight, cap/fallback parity. `clearAir`: authorized loaded no-op, not dig authority; recheck during flight. Sparse absence≠air; ≤32 exact receipts.
- FSF: `node --test examples/aide-command-deck/test/fsf-*.test.mjs`; bind before start; opaque wire JSON preserves floats; leases: `fsf-body.md`.
- HUD tests: `examples/aide-command-deck/test/{hud-mirror,hud,voice-hud,ui}.test.mjs`, `examples/macos-ptt/test/*hud*.test.mjs`. Cap48; successful-write events; reconnect/turn fences; Node≠Paper.

- Grounding: admission commits tokens; pin receipt epoch/route/owner/thread; only host shown labels receipts.
- Terminal wake test: Node24, `AIDE2_HARNESS_V4=../aide-harness-v4 node --test examples/aide-command-deck/test/terminal-wake.test.mjs`; PR36 harness. Stop intent/cleanup pending≠terminal.
- Required reading for ExpectedDelta, trace/bubbles/FSF/HUD, CB-4, census, creative builds, SDK hello, clear floors and usage: [active fixture notes](../../docs/worker-fixture-notes.md). Relocated verbatim with source provenance; all safety instructions still apply.

- Pose: fresh owner-only/OUTLINE, loaded entity index. Pin queued chat socket+Player identity and menu view through callbacks; release view tokens by identity. Presence epoch retains quit/return across coalescing, separate from Stop. Restrictive reply presence+Stop epochs reach native post-moderation display.

## Required invariants

- Boundaries `project.md`; acceptance `judge.md`; setup/triage `session-gotchas.md`. Never repair recordings, reconstruct tapes or count `notRun` as pass.
- Synthesis: `skills/cogent/README.md`; sink `connector/ticket-sink.mjs`. Default proof needs an act; host checks objectives. Preserve requiredOps; compound prose refuses pre-effect.
- Security/schema: `docs/adr/001-connector-security.md`; redact credentials, no env logs. Update `spec/v0.1/` schemas/examples/codes together (Node22+/networknt draft2020-12). Product sends require trusted `textSafety`; raw probes use fixture-client. Guard: extracted-kit + `driver/test/text-safety.test.mjs`; review AST before census refresh.
- Text #71 (policy in `project.md`): shared `~/.craftmax-text-safety`, no tool templates; validate before next()/last-hop, session/body ABA fences. Logical≠wire IDs; click≠revocation lease; `too_late` terminal/no retry. Facts only, live recovery producer, non-demo packs/vocabulary fail closed. `product-owner-wall` pre-effect clarification/receipts/nested core; receive faults latch flush.
- Uncertain POST/transfers/text never retry (`connector/README.md`). Trusted delegation envelope + final admission, durable grants/immediate revocation; preserve parked work, never replay uncertainty (`docs/ideas/wayfolk-owner-delegation.md`).
- Source size<=1000/minds500 LOC, shrink-only: `CONTRIBUTING.md#source-size-ratchet`. Fix behavior via prompt/schema/grounding+eval, not regex; retain auth. Fast gate needs driver/minds/evals deps and exact `CRAFTMAX_GATE_BASE`. Full: owned Paper/jobs consent. Unknown diff runs physical. actionlint; no runner context in job-env.
- `scripts/file_size_ratchet.py`: source<=1000/minds500 LOC; shrink-only allowances; `CONTRIBUTING.md#source-size-ratchet`. Fast gate runs checker/tests before npm. Model faults: trace→prompt/schema/grounding+eval, not regex routing; retain safety/auth. Install driver/minds/evals; preserve ratchets; `CRAFTMAX_GATE_BASE`=base SHA. Full needs owned Paper/jobs consent. Prose-only physical skip; bad refs/unknown paths fail closed. actionlint; no runner context in job-env.
- `scripts/file_size_ratchet.py`: `CONTRIBUTING.md#source-size-ratchet` owns commands/exclusions. Install driver/minds/evals; preserve ratchets and `CRAFTMAX_GATE_BASE`=base SHA. Full needs fresh owned Paper/jobs consent; prose-only physical skip, bad refs/unknown paths fail closed. Model faults: trace→prompt/schema/grounding+eval, never regex routing or weakened safety/auth. actionlint; no runner context in job-env.
- Source ratchet: `scripts/file_size_ratchet.py`, `CONTRIBUTING.md#source-size-ratchet`; source<=1000/minds500 LOC, shrink-only allowances, checker/tests before npm. Install driver/minds/evals; preserve ratchets, `CRAFTMAX_GATE_BASE`=base SHA. Full needs fresh owned Paper/jobs consent. Prose-only physical skip; bad refs/unknown paths fail closed. Model faults: trace→prompt/schema/grounding+eval, never regex routing or weakened safety/auth. actionlint; no runner context in job-env.

## Paper, transport and clients

- Paper setup/cleanup/ports: `demo/run.sh [--hold]`, `AGENTS.md`; retain suite deadlines/watchdogs. Tailnet+WHITELIST≠auth; no Git secrets. Fabric: `demo/fabric-server.md`.
- Conformance: drain initial state; await RCON before marker; compare structurally/read slots individually (SNBT truncates). Paper1.21.8 lowercase `lock`, summons center `+0.5`. Protection fixture separate jar. Resolve live inventories after final snapshot/access/deadline gates.
- Creative digging: `BlockWorld.breakMillis`=1ms/next tick under `creative-helper=true`; survival guards/timing unchanged. `CreativeDigTimingTest`: config/core cadence≠Paper latency.
- `BlockWork`: tick/post-protection generation/cancel checks; count-only hand edits need `sendEquipmentChange`. TaskRunner `stuck`: monotonic 3s. Give: pure StackSlots.transfer, post-callback inventory rechecks; TransferInteraction skips UI only, not protection; full storage never writes/drops. Collection needs delivery capabilities; close controller before Stop grading (follow renewal).
- Menu: fence window/choices; cancel bottom/shift/number/drop/drag; Stop online/offline. Driver `ws`1s handshake destroys TCP/wakes requests, no retry.
- Opening: persist identity/policy, rotate stop/delegation epochs; clean both latches/reset audit baseline. Retain `CRAFTMAX_CLOSE_EVIDENCE`. Tokens/runtime closure/optional/limit fences: `docs/demo/wire.md`.
- TLS (`OutboxTest`/`SecureEndpointTest`): ordered drain<2s; encrypted replacement blocked despite pongs. Drain/force-close250ms, independent close, one pending ping. NDJSON one line/write + TCP_NODELAY; preserve drain/close tests. WSS: `demo/close-diagnostic.md`; image socket-only EPIPE: `ops/image/PRODUCT.md`.
- Runtime: `connector/runtime/README.md`; arm lease in the ready-consuming turn; retain watchdog/SDK pins.


- Palette: `minds/core/build.README.md`; canonical JSON in Gradle/images/kit, frozen RGB/membership/survival. Tests: `creative-palette.test.js`, `BuildPaletteTest`, `--suite build`, `scripts/test-palette-packaging.py` (jar init allowlist).
- Grounding: `minds/README.md`; session+sequence receipts, trusted typed hints/owner aliases only. Text: `minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js`, `evals/{replies,limits}/`; owner-wide reservations/Stop, pre-effect ACK/unsent retirement.
- Programs: `minds/test/{programs,program-owner}.test.js`; floor-cell goto receipts, parse before kit/claim gates, kill/exhaustion latch, reject FIFOs. Learning/privacy/expiry: `minds/programs/LEARNING.md`.

- Mandatory: `docs/runbooks/build-quality-recovery-notes.md`.

- Craft/furnace: `minds/crafting/{README,furnace.README}.md`; fence slots/intents/conservation/writers; empty fuel may burn. `mc_recipe`: `connector/data/README.md`, offline pinned graph, hypothetical stock/stations≠authority. Refresh changed AST census modules only. Low-eye visibility≠action LOS: nearest-first basement cuts, bounded ground inspection, no blind digs.
- Craft/furnace slots/intents/conservation/writer fencing: `minds/crafting/{README,furnace.README}.md`; empty fuel may burn. AIDE `mc_recipe`: `connector/data/README.md`, offline version-pinned graph; plans use hypothetical stock/stations, never world authority. Low-eye visibility≠action LOS: basement nearest-first cuts, bounded ground inspection for walking occlusion, never blind digs.
- `adapter/recipes.md`: opt-in plain recipes, 2x2/table/stonecutter, detached cooking, coal/charcoal capacity, atomic output≠native furnace parity. `driver/smoke/recipes-paper.test.mjs` on/off; `no_workstation` needs schema+generated declarations.

## Physical and replay acceptance

- `evals/replay/README.md`, `docs/evidence/replay-aggregate-b6.md`: census≠execution≠world pass; all-ID/both-class journals + exact guarded commands, exclude failed prefixes. Private tapes outside Git/artifacts; offline/late-reply fences. World: Linux/shared lease, pinned scenes/results/plot/pose/health, final NBT clone. Check CI ceil(chars/4) budget + doctor.
- Product replay: `evals/replies/story-map.json`, `evals/stories/product-*.mjs`; private AgentSession/both classes, Stop before inference/quotas, receipt/audit/client/world proof, intact corpus, fail-closed capture/restock. Reviewed ask/decline else redirect; numeric `until`, request→envelope, act→result.
- Physical story contracts: `evals/test/replay-roof.test.mjs`, `small-jobs-product`, `product-owner-replies`. Roof200 needs both classes/Paper/fill_area and shown-receipt rate. Retain pre-effect host/script captures, checkpoints/ACK IDs, real parent fsync before effects, late-receipt fences and source assertions; failed/private prefixes≠world/story passes. Keep DirectMindHost/core Stop/replan captures and product text gates.
- Guard/team/mine: `minds/core/{guard,team,mine}.README.md`; `claim-fixture.mjs` pins live radius8/bounds. CB-3 encrypted hop: transparent `FaultProxy`, TLS verified. Fresh walking reconnect, whole-cell reach; `--only walk-mine` quarry only. Real visitor exit/re-entry; `helper-guard` pre-effect receipts/late-reply fence; `--run-ready`≠readiness.
- Basement/cargo/mesh: `project.md`, `minds/core/basement.README.md`; detailed acceptance lives in `project.md` and linked subsystem READMEs. Preserve native evidence, no synthetic qualification.
- `connector/README.md`: `--suite wire-log` final-attempt audit equality, uncertainty≠receipt; separate log/endpoint examples. Hour (`#actual-wall-hour-measurement`): `paper:hour`3600s/`verify-hour.mjs`, smoke≠hour; detached durable host/every-exit raw evidence commit/push, not worker lease; no text bypass/retry.

- Ops: `ops/{timeline,inspector,fleet,load,metrics,oncall}/README.md`, `project.md`. Trusted journals/digests; detailed acceptance lives in `project.md` and linked subsystem READMEs. Preserve native evidence, no synthetic qualification.


- Preemption: `connector/owner-preemption.README.md`; cancel goal/tasks → producer fence → terminal Stop → replacement. Proven pre-send text refusals release only their own reservation; uncertain sends retain it. Regress Cancel → same target with a fresh shown receipt.

## Suggested mechanisms

- Pip requests are outgoing ID-bearing `mc.*`, not notifications. Feedback ignores envelope seq and canonicalizes IDs per scenario, retaining causal links. Local `action-outcome`≠adapter receipt. Count `transport-closed` once/authenticated generation, excluding deliberate stop/drain. Suppress only still-open owned AIDE teardown sockets.
- Pip E2E: `evals/pip-e2e/README.md`; `node --test evals/test/pip-e2e*.test.mjs`. Fixture≠live. Live needs owned host/usage/EULA; after bridge stop, `helper status` must be disconnected/idle (RCON corroborates). Publish digests only, no raw traces/inference keys in Actions.

- Gateway: `connector/gateway/README.md`; `node scripts/test-pack-connector.mjs` (Node24+): isolated package. Keep host links/text ledgers; mirror `cogentGuides` in `docs/cogent-guide.md`.
- Coglet village CI: `coglets/`, `driver/`, `connector/`, `minds/`, `spec/`, own workflow; otherwise manual dispatch. Align Rust caches with `check.py`; local-runtime/SDK qualifier share `host/target`.
- CB-3: `connector/creative-build.README.md`. Trusted preview/digest/lease approval, paginated receipts; saturated-cache Stop reserve. Failed IDs retained, bounded fresh recovery. Serialize deliveries; Stop bypasses held work. Test connector/driver and owned Paper build; fixture queries paced.

- `scripts/check.sh fast|full`; `scripts/check.sh secrets IMAGE.tar`; `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs` (CVEs #212).
- Minds tests: `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`. Villager: offline guard, coordinate-backed directions/citations; validate `packs/demo-town`, run `node --test minds/villager/` and `node evals/villager/run.mjs` (minds deps/offline guard). `CRAFTMAX_ISOLATION_PAPER=1` proves foreign isolation.
- MCP: `driver/test/mcp.test.mjs`, `--suite mcp --suite examples`; real SDK stdio/schema constraints/text gate; close fixture connector before mutation, verify Mineflayer/RCON separately. AIDE/FL-3 + scale: `project.md`, `ops/aide-scale/README.md`; ack≠completion, cgroup includes bwrap children, retain failures/stops.

- Image: `ops/image/PRODUCT.md`; AIDE2/v4 Node24.12, controller lock, dereference pinned links; Paper≠synthetic, socket-only EPIPE.
- Custody: `minds/memory/custody.README.md`. Status/stock bypass accept/drain; synchronous stock only (query also emits state). Reconnect/resume request fresh state. Controls fence epochs/outbox before stop; recheck after reentrant authorization.
- Owner-offline stops all families; explicit resume required. Confirmed cancel releases context but retains ledger/IDs; test cross-family successors.
- D1b: six real CLIs, never hash-only refresh. Small-jobs: pre-effect follow/collect/give captures; receive faults latch flush; close fences late receipts.

- Fast-loop: `examples/aide-fast-loop/DAEMON.md`; canonical-spec tests. Reserve owner/body before discovery; concurrent commands (Stop too) refuse/no queue. Idle Stop accepts stale observations. Hash local daemon.
- Clear: `connector/area-clear.README.md`; authorize reads/check generic+op receipts. Allay preflight: hypothetical feet/eye reach+first-hit LOS, not collision alone; rank remaining coverage/elevation/distance, recheck arrival. Creative clear_area only: ≤8 protected cells/tick, steady hover; keep survival timing/per-cell guards/cap96. Paper20x10x20: radius16; reinstall SDK after schema edits.
- Factory build/protocol/smoke: `examples/coglet-companion/README.md`.

## Deck voice

- Required: PCM TTS forwards pre-EOF, ≤2MB, cancels reads on disconnect/deadline, hides provider errors; MP3 buffered. Suggested: Web stream/bounded Node pipeline. `node --test examples/aide-command-deck/test/voice-pcm.test.mjs`: offline≠acoustic latency.

- Deck UI ownership/tests: `examples/aide-command-deck/README.md#ui-module-ownership`. Inventory epoch fences live inventory/snapshots/helper ABA, not position-only updates. POST fetch/body timeout65s is uncertain; never auto-retry.
- macOS PTT: `examples/macos-ptt/README.md`; tests `examples/macos-ptt/test/*.test.mjs`; `launch.sh --check` is not acoustic proof. Speech partials are display-only; release-bound finalization waits ≤1.5s then falls back to the same turn's WAV. Fence late callbacks, focus loss and denied permission; no retry, server-only credentials.
- Introspection: `activity.mjs` projects public text/tool names only (eight events); builder counts are window-scoped, byte truncation explicit, slow-loop counts unknown. Pair Controller/relay deliveries without collapsing consecutive identical tool starts. Fast regressions: `node --test examples/aide-command-deck/test/activity.test.mjs examples/aide-command-deck/test/ui.test.mjs`.

- Deck: `test/{progress,inspector,ui}.test.mjs`; counts≠ACKs. Select tab before expanding; only visible Errors read. Self-contained UI/ARIA: README#ui-module-ownership.
- PTT: `examples/macos-ptt/README.md`, `test/*.test.mjs`; `launch.sh --check`≠acoustics. Speech partials display-only; release-bound `/api/chat`, ≤400ms final wait, identity-fenced callbacks. Foreground hold/focus discard/no retry. Denied Speech or `CRAFTMAX_PTT_STT=cloud`: WAV≤1MB; server-only credentials.
- Activity: 8 public text/tool events; window-scoped counts, byte truncation, unknown slow-loop counts. Pair Controller/relay; retain repeated tool starts. Tests: deck `test/{activity,ui}.test.mjs`.


- Deck: `connector/paper/command-deck.md`; Node24.12+, `AIDE2_HARNESS_V4`. Pin thread/body/owner; no shadow hello/turn lock. Recorded Pi≠world.
- Voice: deck README; server-only keys, pinned chat, opt-in replies, no replay. Fence response-ID cancel/late audio/permission; close tracks/context. Mic mute sets audio-track `enabled` even after late permission; independent of TTS/jobs. Pip filter gates completed turns (ignored IDs stay consumed), not acoustic privacy. `outcome.mjs` inner status owns stream/boot code/note chips; RPC/follow observations≠completion.

- CB-5: `adapter/preview.md`; owner-bound revocable approval, scoped cleanup, bare Stop, retained uncertainty; no kit ghosts.
- BQ evidence: `evals/build-quality/README.md`; refused/question may lack a target. Match specified target properties to world state; identifier-only receipts never attest property transitions.
- BQ entrance: inspect recessed planes; sealed frames separate enclosed interior/exterior. Narrow doorway lintels need material below both jamb tops, not ground-level infill or roof-only planes. Guard: `node --test evals/build-quality/test/capture.test.mjs` (rotated narrow/L-shape, missing wall/roof, internal-only door; isolated inclusive 8-cell/.95-fill/.02-silhouette boundaries).

- Deck/World-Memory integration: fresh command queries≠voice prewarm; strip only flat app `landmark` metadata, never receipt-confirmed mutations.