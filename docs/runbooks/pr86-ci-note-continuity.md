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
