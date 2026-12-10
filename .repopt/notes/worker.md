# Worker notes
- FSF: `node --test examples/aide-command-deck/test/fsf-*.test.mjs`; bind before start; opaque wire JSON preserves floats; leases: `fsf-body.md`.
- HUD tests: `examples/aide-command-deck/test/{hud-mirror,hud,voice-hud,ui}.test.mjs`, `examples/macos-ptt/test/*hud*.test.mjs`. Cap48; successful-write events; reconnect/turn fences; Node≠Paper.


- Census: `driver/test-support/send-site-census/<directory>.json`. Review identities before `node driver/test-support/review-send-site-census.mjs --write-reviewed-snapshot`; tests never refresh.
- Creative mc_build: only live `capabilities.creative === true` omits source/skips chest acts. Preserve preview mode/digest, bottom-up order, support/reach/receipts; survival source mandatory. Test `driver/test/creative-build-source.test.mjs minds/test/build-creative.test.js`.
- SDK hello: retry bad_args once, plain, same socket; fixtures opt into pose.

- ExpectedDelta: `connector/README.md`; tests `connector/test/expected-delta*.test.mjs`.
- Trace: `examples/aide-command-deck/test/trace.test.mjs`; local≠adapter outcomes.
- HUD: `node --test examples/{aide-command-deck,macos-ptt}/test/*hud*.test.mjs`; fence late turns.

- CB-4: `minds/design/critique.README.md`; custody abort, four ordered identity-bound PNGs, recorded-only/no drift refresh.
- Census: `driver/test-support/send-site-census/`; review identities, then `node driver/test-support/review-send-site-census.mjs --write-reviewed-snapshot`. Tests never refresh.
- Creative build: live `capabilities.creative === true` alone skips source/chests. Keep preview/digest, bottom-up support/reach/receipts; survival needs source. Tests: `driver/test/creative-build-source.test.mjs minds/test/build-creative.test.js`.
- SDK hello: plain bad_args retry once/same socket; pose opt-in.
- Clear: `connector/area-clear.README.md`, `--suite optional`; floor before reads/flight, cap/fallback parity. `clearAir`: authorized loaded no-op, not dig authority; recheck during flight. Sparse absence≠air; ≤32 exact receipts.
- Head bubbles: `HelperBubblesTest`; private before spawn. Mocks≠rendering.
- FSF: Deck `fsf-{body,intent}.md`, `test/fsf-*.test.mjs`; native projection closes on custody loss, no v4 tasks.
- HUD tests: `examples/aide-command-deck/test/{hud-mirror,hud,voice-hud,ui}.test.mjs`, `examples/macos-ptt/test/*hud*.test.mjs`. Cap48; successful-write events; reconnect/turn fences; Node≠Paper.

- Usage: `minds/model-port/USAGE.md`; preserve metering/replies/replay. Run its tests + `driver/test/quickstart-usage-package.test.mjs`; align Docker allowlist/writable `/usage`.

- Pose: fresh owner-only/OUTLINE, loaded entity index. Pin queued chat socket+Player identity and menu view through callbacks; release view tokens by identity. Presence epoch retains quit/return across coalescing, separate from Stop. Restrictive reply presence+Stop epochs reach native post-moderation display.

## Required invariants

- Boundaries `project.md`; acceptance `judge.md`; setup/triage `session-gotchas.md`. Never repair recordings, reconstruct tapes or count `notRun` as pass.
- Synthesis: `skills/cogent/README.md`; sink `connector/ticket-sink.mjs`. Default proof needs an act; host checks objectives. Preserve requiredOps; compound prose refuses pre-effect.
- Security/schema: `docs/adr/001-connector-security.md`; redact credentials, no env logs. Update `spec/v0.1/` schemas/examples/codes together (Node22+/networknt draft2020-12). Product sends require trusted `textSafety`; raw probes use fixture-client. Guard: extracted-kit + `driver/test/text-safety.test.mjs`; review AST before census refresh.
- Text #71 (policy in `project.md`): shared `~/.craftmax-text-safety`, no tool templates; validate before next()/last-hop, session/body ABA fences. Logical≠wire IDs; click≠revocation lease; `too_late` terminal/no retry. Facts only, live recovery producer, non-demo packs/vocabulary fail closed. `product-owner-wall` pre-effect clarification/receipts/nested core; receive faults latch flush.
- Uncertain POST/transfers/text never retry (`connector/README.md`). Trusted delegation envelope + final admission, durable grants/immediate revocation; preserve parked work, never replay uncertainty (`docs/ideas/wayfolk-owner-delegation.md`).
- `scripts/file_size_ratchet.py`: source<=1000/minds500 LOC, shrink-only; see `CONTRIBUTING.md#source-size-ratchet`. Trace→prompt/schema/grounding+eval, not regex routing; retain safety/auth. Fast gate: driver/minds/evals deps, `CRAFTMAX_GATE_BASE`=base SHA; preserve ratchets. Full: owned Paper/jobs consent. Only known prose skips physical; unknown diff fails closed. actionlint; no runner context in job-env.

## Paper and adapter

- State-ingress evidence: `evals/stories/product-state-ingress-paper.mjs` retains actual nonempty inventory and private host controls before each isolated copy fault. Required invariant: same session/appearance/host custody, exact source payload and `ready:false`; ingress denial is not reducer/replan/no-contact proof. Suggested mechanism: fresh `productFixture` per defect, actual query-triggered state, independent hand readback and per-case JSONL via `CRAFTMAX_STATE_INGRESS_JOURNAL`.
- Paper setup/cleanup/ports: `demo/run.sh [--hold]`, `AGENTS.md`; retain suite deadlines/watchdogs. Tailnet+WHITELIST≠auth; no Git secrets. Fabric: `demo/fabric-server.md`.
- Conformance: drain initial state; await RCON before marker; compare structurally/read slots individually (SNBT truncates). Paper1.21.8 lowercase `lock`, summons center `+0.5`. Protection fixture separate jar. Resolve live inventories after final snapshot/access/deadline gates.
- Creative digging: `BlockWorld.breakMillis`=1ms/next tick under `creative-helper=true`; survival guards/timing unchanged. `CreativeDigTimingTest`: config/core cadence≠Paper latency.
- `BlockWork`: tick/post-protection generation/cancel checks; count-only hand edits need `sendEquipmentChange`. TaskRunner `stuck`: monotonic 3s. Give: pure StackSlots.transfer, post-callback inventory rechecks; TransferInteraction skips UI only, not protection; full storage never writes/drops. Collection needs delivery capabilities; close controller before Stop grading (follow renewal).
- Menu: fence window/choices; cancel bottom/shift/number/drop/drag; Stop online/offline. Driver `ws`1s handshake destroys TCP/wakes requests, no retry.
- Opening: persist identity/policy, rotate stop/delegation epochs; clean both latches/reset audit baseline. Retain `CRAFTMAX_CLOSE_EVIDENCE`. Tokens/runtime closure/optional/limit fences: `docs/demo/wire.md`.
- TLS (`OutboxTest`/`SecureEndpointTest`): ordered drain<2s; encrypted replacement blocked despite pongs. Drain/force-close250ms, independent close, one pending ping. NDJSON one line/write + TCP_NODELAY; preserve drain/close tests. WSS: `demo/close-diagnostic.md`; image socket-only EPIPE: `ops/image/PRODUCT.md`.
- Runtime: `connector/runtime/README.md`; arm lease in the ready-consuming turn; retain watchdog/SDK pins.

- Setup/cleanup/ports: `demo/run.sh [--hold]`, AGENTS.md; retain deadlines/watchdogs. Tailnet+WHITELIST≠auth. Fabric: demo/fabric-server.md; heap2GiB≠server heaps, isolated pass≠full clearance.
- Conformance: drain initial state/RCON before marker; compare individual slots (SNBT truncates). Paper1.21.8 lowercase lock/summon +0.5; separate protection jar. Inventory proof follows snapshot/access/deadline gates.
- Creative digging: BlockWorld.breakMillis=1ms (next tick) with creative-helper=true, shared by AreaWork. Preserve survival timing/guards. CreativeDigTimingTest is core/config cadence, not Paper latency.
- BlockWork: `runtime-details.md` (guards and focused commands).
- Menu: fence window/choices; cancel bottom/shift/number/drop/drag; Stop online/offline. Opening persists identity/policy, rotates stop/delegation epochs, clears both latches/resets audit; retain CRAFTMAX_CLOSE_EVIDENCE. Other fences: docs/demo/wire.md.
- Floors: filter before allocation/approach/read; box cap/fallback parity. Optional suite compares structures/full-depth floor. Palette: minds/core/build.README.md; canonical JSON in Gradle/images/kit, frozen RGB/membership/survival. Tests creative-palette/BuildPaletteTest/Paper build/test-palette-packaging.py (allowlisted jar init).
- Craft/furnace: `runtime-details.md` (guards and focused commands).

## Transport and runtime

- Driver ws1s handshake destroys TCP/wakes requests, no retry. TLS OutboxTest/SecureEndpointTest: ordered drain<2s/replacement blocked despite pongs/force-close250ms/independent close/one pending ping. NDJSON one line/write+TCP_NODELAY; preserve drain/close tests. WSS: demo/close-diagnostic.md; image socket-only EPIPE: ops/image/PRODUCT.md.
- Supervision/leases/poll fences: `runtime-details.md` (guards and focused commands).
- Faults arm at mc.state.task; separate dedup/replay tests, live proxy controls/close tracking. Restart force-loads plots; jitter1–2s→2–4s (hello reset), recovery10s/no replay; rotate delegation epoch/story traces before SDK cap.
- native-tasks.mjs binds wire/logical IDs pre-dispatch. WS/WSS commit=write callback, not send return; snapshot stuck eligibility before trace/retire on terminal. Synchronous one-use method/body/detached-args callbacks; post-send failure=uncertain, not receipt. AgentSession authority/pacing/owner ledger≠migration readiness. Raw TLS uncorrelated; departed revokes source, late state cannot recreate it.
- Client native/lifecycle/quarantine/ownership/evidence: client-adapter/README.md; scalar RCON inventory[0]≠selected hand. Survival: client-adapter/survival-skills.md.
- Image: ops/image/PRODUCT.md; AIDE2/v4 Node24.12, controller lock/dereferenced pins, Paper≠synthetic. CI build30m/others15m. Gateway packaging: scripts/test-pack-connector.mjs (Node24+), host links/text ledgers/cogentGuides parity. Village CI scope: coglets/driver/connector/minds/spec/own workflow; Rust cache check.py and shared host/target.

## Minds and custody

- Grounding: minds/README.md; session+sequence receipts, trusted typed hints/owner aliases only. Tests minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js and evals/{replies,limits}; owner-wide reservations/Stop/pre-effect ACK/unsent retirement.
- CB-4: minds/design/critique.README.md owns caps/timeouts. Abort critiqueDesign on Stop/disconnect/replacement/expiry/kill. Image bytes/order bind recording identity; text keys unchanged; never refresh recordings to mask drift.
- Programs: minds/test/{programs,program-owner}.test.js; floor-cell goto receipts/parse before kit+claim gates, kill/exhaustion latch, reject FIFOs. Learning/privacy/expiry: minds/programs/LEARNING.md.
- Recovery/discovery/upkeep: project.md, minds/core/{storage-network,build-survey}.README.md, minds/away/upkeep.README.md. Privacy/commit: minds/memory/README.md; tokens/no partial recordings: minds/model-port/README.md.
- Custody: minds/memory/custody.README.md. Status/stock bypass accept/drain; synchronous stock only (query emits state). Reconnect/resume requests fresh state. Controls fence epochs/outbox before stop; recheck reentrant authorization. Owner-offline stops every family, explicit resume; confirmed cancel releases context but retains ledger/IDs.
- Preemption: connector/owner-preemption.README.md; cancel goal/tasks→producer fence→terminal Stop→replacement. examples/aide-fast-loop/DAEMON.md canonical spec: one owner/body command, reserve pre-discovery/refuse concurrent Stop too (no queue). Idle Stop allows stale observations; hash local daemon only.

## Physical and replay acceptance

- Replay: evals/replay/README.md; census≠execution≠world, all-ID/both-class journals/exact guarded commands, no failed prefixes. Private tapes outside Git/artifacts/offline+late-reply fences. World: Linux/shared lease/pinned scenes/results/plot/pose/health/final NBT clone. Doctor + ceil(chars/4) note budgets.
- Product: evals/replies/story-map.json, evals/stories/product-*.mjs; private AgentSession/both classes, Stop before inference/quotas, receipt/audit/client/world proof, intact corpus, fail-closed capture/restock facts. Reviewed ask/decline else redirect; numeric until, request→envelope, act→result. Drift requires real CLI requalification, never hash refresh.
- Roof200 OWN05: both classes/Paper/fill_area; rate includes shown receipt, not grading. product-roof captures both hosts pre-effect. small-jobs-product follow/collect/give: full event/checkpoint/ACK IDs, receive-fault flush latch/late-receipt close fence. Recovery: real init+parent fsync/ACK pre-effect. NBR02/03/OWN19 no reducer: private source-pinned script checkpoints/receipts/reconnect/current assertions/mind:null. OWN15 core/DirectMindHost failed-route/Stop/replan pre-effect; NBR04 product-owner-replies assertions/text gate. Prefix≠story/world pass.
- MIN03: product-injection-paper uses fresh controller/session per row; close alone does not unbind. Actual-frame faults need valid baselines and same-custody clean controls; goto done/arrived requires evidence.pos and flat x/y/z args. product-result-fault-paper qualifies result24 only, ready:false; denial is not full MIN03/replan/no-contact readiness.
- D2: docs/evidence/reply-filter/d2-positive-producers.md; serial real Program/fixed producers, follow dist+seconds/terminal deadline receipt. Old captures/D1b keep actual source pins across integration; six real D1b CLIs to requalify. Push before continuation; PR smoke≠full35/both-class readiness. MIN03 policy126+authority18+grief18 is only162/237, not injection48/replan27. GOL01 single-endpoint basement≠generation-bound mesh handoff proof.
- Guard/team/mine: minds/core/{guard,team,mine}.README.md; claim-fixture pins live radius8/bounds. Fresh walking reconnect/whole-cell reach; walk-mine quarry only. Real visitor exit before re-entry; helper-guard pre-effect state/receipts + late-reply close fence. Run-ready≠full readiness. CB-3 encrypted hop uses transparent FaultProxy/verified TLS; CB-5 reuses it, no skips.
- Counterfactual: evals/counterfactual/README.md; stage canonical palette in mutant builds. Require six wrong NBR01 views + unchanged baseline/restored catalogs; watchdog10m/catalog,35m CI,180s/story.
- Jobs: evals/jobs/README.md; reinstall driver links after edits. joinOwner closes pre-login sockets (bot.quit may be absent). Bound RCON polls; fresh forcedMove per teleport/open; no transfer retry. Product mc.give needs ownerDelivery; no legacy give.

## Exams, operations and commands

- Basement/cargo/mesh: project.md, minds/core/basement.README.md; separate basement|owner-team|basement-owner|golem exams. Mesh reply.unsent needs retained OUTER ID + exact text/endpoint/session; retire both ledgers without receipt/work credit/ban, never arbitrary inner IDs. Collective empty audit=0/dismiss extra body. adapter/fixture-terrain.md: shadows≠digs/items; no runtime RCON excavation/crash recovery. minds/core/walk-haul.README.md: full inventory per transfer; nine-slot level cargo≠basement/mesh. Golem: docs/demo/adapter.md.
- Wire-log: connector/README.md; final-attempt audit equality, uncertainty≠receipt; separate log/endpoint examples. paper:hour3600s/verify-hour.mjs; smoke≠hour. Detached durable host/every-exit raw evidence commit/push, not worker lease; no text bypass/retry.
- Ops/project.md: trusted journals/digests, refusals≠failures, roof≠world. Fleet roster/route/generation fences/watchdog<=10s/1s; simulated≠Paper/model, stops≠jobs, short≠24h. Oncall: owner-descoped staging, no auto-release/certification. Load captures: fresh directory/source+JSON hashes; ops/load/ and ops/oncall/ tests. kill-all: owned Paper/CRAFTMAX_ONCALL_PAPER=1.
- Checks: scripts/check.sh fast|full|secrets; security fuzz `node --expose-gc --max-old-space-size=128 connector/security/fuzz.mjs` (#212).
- Minds: NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test. Villager: validate demo-town + node --test minds/villager/ + evals/villager/run.mjs (deps/offline guard), coordinate-backed directions/citations. CRAFTMAX_ISOLATION_PAPER=1 proves foreign isolation.
- MCP (--suite mcp/examples): actual SDK stdio/schema/text gate; close fixture connector pre-mutation; independent Mineflayer/RCON. Hello hints/flat+nested schemas/digest retain wire. AIDE/FL-3: project.md, ops/aide-scale/README.md; ACK≠completion, counts≠telemetry, offline≠Paper; cgroup includes bwrap children, retain failures/stops.
- Pip: ID-bearing outgoing mc.*, not notifications; canonical scenario IDs/causality, ignore envelope seq. Outcome≠receipt; transport-closed once/auth generation excluding stop/drain; suppress only open owned teardown sockets. evals/pip-e2e/README.md: fixture≠live. Live needs owned host/usage/EULA; bridge-stop disconnected/idle status + RCON barrier. Main publishes digests only/no raw traces or credentials.

## Deck and voice

- connector/paper/command-deck.md; close setup driver, recorded Pi≠world. Tests examples/aide-command-deck/test/; AIDE2_HARNESS_V4/Node24.12+. Pin thread/body/owner; pre-bridge RPC intercept/no shadow hello/turn lock. UI: README ownership/self-contained HTML/IDs/ARIA/shared state/ui-*.mjs.
- HUD tests: examples/{aide-command-deck,macos-ptt}/test/*hud*.test.mjs; turn fences/census. activity.mjs: public text/tool names only/eight events/window counts/byte truncation/unknown slow-loop counts; pair Controller+relay, retain repeated starts. outcome.mjs inner status drives chips; RPC/follow≠completion.
- Voice: server keys/pinned chat/opt-in replies/no replay; response-ID cancel/no out-of-band truncation, late audio/permission fences/close tracks+context. Mic mute track.enabled independent of TTS/session/jobs, including late permission. Pip pre-POST completed-turn filter consumes ignored IDs≠acoustic privacy.
- PCM TTS forwards before EOF, <=2MB, cancels pending reads on disconnect/deadline, hides provider errors; default MP3 buffered. Bounded Web stream/Node pipeline; voice-pcm.test.mjs is offline lifecycle, not acoustic latency.
- macos-ptt README/tests: launch.sh --check≠acoustic. On-device partials display-only; final /api/chat release-bound/wait<=400ms/late-callback identity fence. Foreground hold/focus discard/no retry; Speech denied/unavailable or CRAFTMAX_PTT_STT=cloud: WAV<=1MB/server-only credentials.
- CB-3: `connector/creative-build.README.md`. Trusted preview/digest/lease approval, paginated receipts; saturated-cache Stop reserve. Failed IDs retained, bounded fresh recovery. Serialize deliveries; Stop bypasses held work. Test connector/driver and owned Paper build; fixture queries paced.
- Clear: `connector/area-clear.README.md`; authorize reads/check generic+op receipts. Allay preflight: hypothetical feet/eye reach+first-hit LOS, not collision alone; rank remaining coverage/elevation/distance, recheck arrival. Creative clear_area only: ≤8 protected cells/tick, steady hover; keep survival timing/per-cell guards/cap96. Paper20x10x20: radius16; reinstall SDK after schema edits.
- Deck progress: `sidecar.mjs` counts confirmed mutations, not ACKs; regression `test/progress.test.mjs`. UI/drawer separate.
- CB-5: `adapter/preview.md`; owner-bound revocable approval, scoped cleanup, bare Stop, retained uncertainty; no kit ghosts.
