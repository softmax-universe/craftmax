# Worker notes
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
- Profiles: strip metadata, latch revocation, cancel with Stop receipts.
- ExpectedDelta: `connector/README.md`, `connector/test/expected-delta*.test.mjs`.
- Required topic runbook: `docs/runbooks/build-quality-note-continuity.md` (CB-4/builds, HUD, census, SDK hello, clearing, bubbles, FSF); all relocated instructions apply.
- Mandatory repaired-main instructions: `docs/runbooks/build-quality-note-continuity.md#repaired-main-integration-instructions`; all remain active.

- CB-4: `minds/design/critique.README.md`; abort on custody loss. Four ordered PNGs bind recorded-only identities; no drift refresh.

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

## Paper and adapter

- Mandatory reading before Paper/adapter work: `docs/runbooks/worker-paper-adapter.md`. All relocated safety and acceptance instructions remain active.

## Transport and runtime

- Driver ws1s handshake destroys TCP/wakes requests, no retry. TLS OutboxTest/SecureEndpointTest: ordered drain<2s/replacement blocked despite pongs/force-close250ms/independent close/one pending ping. NDJSON one line/write+TCP_NODELAY; preserve drain/close tests. WSS: demo/close-diagnostic.md; image socket-only EPIPE: ops/image/PRODUCT.md.
- Supervision/leases/poll fences: `runtime-details.md` (guards and focused commands).
- Faults arm at mc.state.task; separate dedup/replay tests, live proxy controls/close tracking. Restart force-loads plots; jitter1–2s→2–4s (hello reset), recovery10s/no replay; rotate delegation epoch/story traces before SDK cap.
- native-tasks.mjs binds wire/logical IDs pre-dispatch. WS/WSS commit=write callback, not send return; snapshot stuck eligibility before trace/retire on terminal. Synchronous one-use method/body/detached-args callbacks; post-send failure=uncertain, not receipt. AgentSession authority/pacing/owner ledger≠migration readiness. Raw TLS uncorrelated; departed revokes source, late state cannot recreate it.
- Client native/lifecycle/quarantine/ownership/evidence: client-adapter/README.md; scalar RCON inventory[0]≠selected hand. Survival: client-adapter/survival-skills.md.
- Image: ops/image/PRODUCT.md; AIDE2/v4 Node24.12, controller lock/dereferenced pins, Paper≠synthetic. CI build30m/others15m. Gateway packaging: scripts/test-pack-connector.mjs (Node24+), host links/text ledgers/cogentGuides parity. Village CI scope: coglets/driver/connector/minds/spec/own workflow; Rust cache check.py and shared host/target.

## Minds and custody
- Mandatory: `docs/runbooks/build-quality-recovery-notes.md`.

- Grounding: minds/README.md; session+sequence receipts, trusted typed hints/owner aliases only. Tests minds/test/{reply-filter,owner-reply-gate,owner-text-gate,limits}.test.js and evals/{replies,limits}; owner-wide reservations/Stop/pre-effect ACK/unsent retirement.
- CB-4: minds/design/critique.README.md owns caps/timeouts. Abort critiqueDesign on Stop/disconnect/replacement/expiry/kill. Image bytes/order bind recording identity; text keys unchanged; never refresh recordings to mask drift.
- Programs: minds/test/{programs,program-owner}.test.js; floor-cell goto receipts/parse before kit+claim gates, kill/exhaustion latch, reject FIFOs. Learning/privacy/expiry: minds/programs/LEARNING.md.
- Recovery/discovery/upkeep: project.md, minds/core/{storage-network,build-survey}.README.md, minds/away/upkeep.README.md. Privacy/commit: minds/memory/README.md; tokens/no partial recordings: minds/model-port/README.md.
- Custody: minds/memory/custody.README.md. Status/stock bypass accept/drain; synchronous stock only (query emits state). Reconnect/resume requests fresh state. Controls fence epochs/outbox before stop; recheck reentrant authorization. Owner-offline stops every family, explicit resume; confirmed cancel releases context but retains ledger/IDs.
- Preemption: connector/owner-preemption.README.md; cancel goal/tasks→producer fence→terminal Stop→replacement. examples/aide-fast-loop/DAEMON.md canonical spec: one owner/body command, reserve pre-discovery/refuse concurrent Stop too (no queue). Idle Stop allows stale observations; hash local daemon only.

## Physical, replay, operations and Deck acceptance

- Mandatory reading before physical/replay acceptance, exams, operations/commands, Deck/PTT/voice, CB-3/CB-5, BQ or World-Memory integration work: [active worker instructions](../../docs/runbooks/merge-note-physical-continuity.md#worker-instructions). All relocated safety invariants, exact commands and evidence restrictions remain active; relocation does not qualify recordings, fixtures or partial captures as physical success.
