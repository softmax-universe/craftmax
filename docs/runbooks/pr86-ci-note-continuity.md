# Active CI note continuity

Verbatim relocation from `.repopt/notes/{worker,project}.md` to retain the existing 4,000-token note budget. These instructions remain active; no acceptance or safety rule is relaxed.

## Worker

- FSF: `node --test examples/aide-command-deck/test/fsf-*.test.mjs`; bind before start; opaque wire JSON preserves floats; leases: `fsf-body.md`.
- HUD tests: `examples/aide-command-deck/test/{hud-mirror,hud,voice-hud,ui}.test.mjs`, `examples/macos-ptt/test/*hud*.test.mjs`. Cap48; successful-write events; reconnect/turn fences; Node≠Paper.


- Product-host Stop tests wait for receiver acknowledgement before close: `flush()` drains text, not paced effects. Keep the 10s child kill deadline and delayed-Stop control.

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

- Usage: `minds/model-port/USAGE.md`; preserve metering/replies/replay. Run its tests + `driver/test/quickstart-usage-package.test.mjs`; align Docker allowlist/writable `/usage`.
- Fabric claims default OFF; boundary fixtures: `enforce-claims=true`. Creative opt-in retains protection. Bubbles: owner-only before spawn, nonpersistent; mocks≠visual proof. HUD: ActionBar packet, not system-chat overlay.
- Profiles: strip metadata, latch revocation, cancel with Stop receipts.
- ExpectedDelta: `connector/README.md`, `connector/test/expected-delta*.test.mjs`.
- Required: `docs/runbooks/build-quality-note-continuity.md`, including `#repaired-main-integration-instructions`: CB-4/builds, HUD, census, SDK hello, clearing, bubbles, FSF; all relocated instructions active.

- CB-4: `minds/design/critique.README.md`; abort on custody loss. Four ordered PNGs bind recorded-only identities; no drift refresh.
- Census: `driver/test-support/send-site-census/`; review identities, then `node driver/test-support/review-send-site-census.mjs --write-reviewed-snapshot`. Tests never refresh.
- Creative build: only live `capabilities.creative === true` skips source/chests. Retain preview/digest, bottom-up support/reach/receipts; survival source required. Tests: `driver/test/creative-build-source.test.mjs minds/test/build-creative.test.js`.
- Clear: `connector/area-clear.README.md`, `--suite optional`; floor before reads/flight, cap/fallback parity. `clearAir`: authorized loaded no-op, not dig authority; recheck during flight. Sparse absence≠air; ≤32 exact receipts.
- FSF: `node --test examples/aide-command-deck/test/fsf-*.test.mjs`; bind before start; opaque wire JSON preserves floats; leases: `fsf-body.md`.
- HUD tests: `examples/aide-command-deck/test/{hud-mirror,hud,voice-hud,ui}.test.mjs`, `examples/macos-ptt/test/*hud*.test.mjs`. Cap48; successful-write events; reconnect/turn fences; Node≠Paper.

- Grounding: admission commits tokens; pin receipt epoch/route/owner/thread; only host shown labels receipts.
- Terminal wake test: Node24, `AIDE2_HARNESS_V4=../aide-harness-v4 node --test examples/aide-command-deck/test/terminal-wake.test.mjs`; PR36 harness. Stop intent/cleanup pending≠terminal.
- Required: [active fixture notes](../../docs/worker-fixture-notes.md): ExpectedDelta, trace/bubbles/FSF/HUD, CB-4, census, builds, SDK hello, clear floors, usage. Verbatim/provenance; all safety applies.

- Pose: fresh owner-only/OUTLINE, loaded entity index. Pin queued chat socket+Player/menu-view identity through callbacks; release view tokens by identity. Presence epoch retains coalesced quit/return, separate from Stop. Restrictive reply presence+Stop epochs reach native post-moderation display.


## Project

- Face presence: `examples/aide-command-deck/face-presence.md`; pure observation reducer, authenticated FSF projection + Loop/Connector edge, bounded phase milestones. HUD moods require explicit supported-adapter opt-in; plain text remains compatible.
- AIDE2 typed jobs bind terminal outbox records to the app ID and hello thread at job start. Reconnect can deliver settled observations after the matching actuator registers again. Router admission carries only job ID/status/kind/code and grants no physical replay.
- World-Memory: opt-in host `CRAFTMAX_WORLD` pins per-world/owner advisory Blackboard (10 recent builds, 32 taught facts/places). Confirmed area receipts include cancelled/timed-out partial effects; clear prunes only confirmed removed cells. `node --test connector/test/world-memory.test.mjs` is the sub-2s pure-Node guard; integration adds local WebSocket/AIDE coverage. Memory is never visibility or modification authority.
- Required invariant: helper head bubbles are owner-private before spawn, <=28 code points/two lines, absent while idle, non-persistent and UUID-PDC swept on enable/load/unload/disable. `HelperBubbles` owns lifecycle; ActionBar retains full status. Listening faces nearby same-world owner eyes.

## Worker addendum relocated from current-main integration

Verbatim relocation of the listed lines from `.repopt/notes/worker.md` (original order) to keep the 4,000-token note budget; every instruction remains mandatory and none is weakened.

- Terminal wake test: Node24, `AIDE2_HARNESS_V4=../aide-harness-v4 node --test examples/aide-command-deck/test/terminal-wake.integration.mjs`; PR36 harness. Stop intent/cleanup pending≠terminal.
- Restart/wake: Deck README; named WAL scope, no custody reset; pending≠terminal.
- Restart/wake: Deck README; named WAL scope/no custody reset; pending≠terminal. Node24/private harness: `test/terminal-wake.integration.mjs`.
- Routes: `connector/skill-controller.README.md`; Node≠Paper.
- Trace: `examples/aide-command-deck/test/trace.test.mjs`; local≠adapter outcomes.
- Fabric claims default OFF; boundary fixtures: `enforce-claims=true`. Creative opt-in retains protection. Bubbles (`HelperBubblesTest`): owner-only before spawn, nonpersistent; mocks≠visual proof. HUD: ActionBar packet, not system-chat overlay.
- Terminal wake test: Node24, `AIDE2_HARNESS_V4=../aide-harness-v4 node --test examples/aide-command-deck/test/terminal-wake.integration.mjs`; PR36 harness. Stop intent/cleanup pending≠terminal.
- Routes: `connector/skill-controller.README.md`; Node≠Paper. Trace: `examples/aide-command-deck/test/trace.test.mjs`; local≠adapter.
- Fabric claims default OFF; boundary fixtures: `enforce-claims=true`. Creative opt-in retains protection. Bubbles: owner-only before spawn, nonpersistent; mocks≠visual proof. HUD: ActionBar packet, not system-chat overlay.
- Driver ws1s handshake destroys TCP/wakes requests, no retry. TLS OutboxTest/SecureEndpointTest: ordered drain<2s/replacement blocked despite pongs/force-close250ms/independent close/one pending ping. NDJSON one line/write+TCP_NODELAY; preserve drain/close tests. WSS: demo/close-diagnostic.md; image socket-only EPIPE: ops/image/PRODUCT.md.
- Supervision/leases/poll fences: `runtime-details.md` (guards and focused commands).
- Faults arm at mc.state.task; separate dedup/replay tests, live proxy controls/close tracking. Restart force-loads plots; jitter1–2s→2–4s (hello reset), recovery10s/no replay; rotate delegation epoch/story traces before SDK cap.
- native-tasks.mjs binds wire/logical IDs pre-dispatch. WS/WSS commit=write callback, not send return; snapshot stuck eligibility before trace/retire on terminal. Synchronous one-use method/body/detached-args callbacks; post-send failure=uncertain, not receipt. AgentSession authority/pacing/owner ledger≠migration readiness. Raw TLS uncorrelated; departed revokes source, late state cannot recreate it.
- Client native/lifecycle/quarantine/ownership/evidence: client-adapter/README.md; scalar RCON inventory[0]≠selected hand. Survival: client-adapter/survival-skills.md.
- Image: ops/image/PRODUCT.md; AIDE2/v4 Node24.12, controller lock/dereferenced pins, Paper≠synthetic. CI build30m/others15m. Gateway packaging: scripts/test-pack-connector.mjs (Node24+), host links/text ledgers/cogentGuides parity. Village CI scope: coglets/driver/connector/minds/spec/own workflow; Rust cache check.py and shared host/target.
- Grounding: minds/README.md; session+sequence receipts, trusted typed hints/owner aliases only. Tests minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js and evals/{replies,limits}; owner-wide reservations/Stop/pre-effect ACK/unsent retirement.
- CB-4: minds/design/critique.README.md owns caps/timeouts. Abort critiqueDesign on Stop/disconnect/replacement/expiry/kill. Image bytes/order bind recording identity; text keys unchanged; never refresh recordings to mask drift.
- Programs: minds/test/{programs,program-owner}.test.js; floor-cell goto receipts/parse before kit+claim gates, kill/exhaustion latch, reject FIFOs. Learning/privacy/expiry: minds/programs/LEARNING.md.
- Recovery/discovery/upkeep: project.md, minds/core/{storage-network,build-survey}.README.md, minds/away/upkeep.README.md. Privacy/commit: minds/memory/README.md; tokens/no partial recordings: minds/model-port/README.md.
- Custody: minds/memory/custody.README.md. Status/stock bypass accept/drain; synchronous stock only (query emits state). Reconnect/resume requests fresh state. Controls fence epochs/outbox before stop; recheck reentrant authorization. Owner-offline stops every family, explicit resume; confirmed cancel releases context but retains ledger/IDs.
- Preemption: connector/owner-preemption.README.md; cancel goal/tasks→producer fence→terminal Stop→replacement. examples/aide-fast-loop/DAEMON.md canonical spec: one owner/body command, reserve pre-discovery/refuse concurrent Stop too (no queue). Idle Stop allows stale observations; hash local daemon only.
- Pip requests are outgoing ID-bearing `mc.*`, not notifications. Feedback ignores envelope seq and canonicalizes IDs per scenario, retaining causal links. Local `action-outcome`≠adapter receipt. Count `transport-closed` once/authenticated generation, excluding deliberate stop/drain. Suppress only still-open owned AIDE teardown sockets.
- Pip E2E: `evals/pip-e2e/README.md`; `node --test evals/test/pip-e2e*.test.mjs`. Fixture≠live. Live needs owned host/usage/EULA; after bridge stop, `helper status` must be disconnected/idle (RCON corroborates). Publish digests only, no raw traces/inference keys in Actions.
- Custody tests also cover cross-family successors; see binding custody rules above.
- Creative builds preserve hand through completion.

## Project addendum relocated from current-main integration

Verbatim relocation from `.repopt/notes/project.md` (original order); every instruction remains mandatory.

- Regression #70 `evals/gate/README.md`: `bash scripts/check.sh fast` offline always; required physical gate on non-prose/unknown diffs, known prose-only cheap success. PR explicit pr-smoke enumerates heavy D2 IDs as unmeasured/fullReadiness=false; default/local/main retain full metrics. D2 requires separate full35/both-class gate before landing. `demo/kit.sh --selftest`: fixture outside archive; border external `CRAFTMAX_MESH_MANIFEST`, warm Velocity assets at image build/fresh mesh worlds from asset-only caches per variant/retain logs; never package launchers or excuse extra failing suite.
- `docs/evidence/reply-filter/d2-{assembled-product,positive-producers}.md`: MIN01/MIN03/GOL01 deferred; subset≠corpus, basement≠mesh. Program/fixed positive controls are source-pinned diagnostics, not exhaustive MIN01. SamePR86/full35 both classes0skips/defaultgateexit0/finalreview+CI+merge required; no leaf release/rates claim.
- Legacy shim retired; native/WAMR guest and binding/adapter-kill coverage: `connector/runtime/`.
- Retained-goal controls: `minds/memory/custody.README.md`; reference host/API, not production #296. Public custody lifecycle is separate from family reducer phases.
- Transfer replay OWN07/20 uses actual small-jobs-product collect/give transitions, not helper-core. Historical aggregate excludes these hosts; no world-delivery claim.
