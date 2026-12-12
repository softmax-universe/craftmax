# Active integration note continuity

Required invariant: all instructions below remain active. Verbatim relocation from
`4e47cadeb3b311b3d2004b19e1d984aa6c9f3541` notes for the 4,000-token budget.
Load the linked section for its topic; no safety or acceptance requirement is retired.

## Worker integration notes

- Deck watchdog lifecycle regression: `node --test examples/aide-command-deck/test/watchdog-multi-helper.test.mjs`. Set `AIDE2_HARNESS_V4` to exercise launcher injection and shutdown.
- Use `node --test examples/aide-command-deck/test/watchdog*.test.mjs` with `AIDE2_HARNESS_V4` for the registered Controller path and late typed admission coverage.
- Watchdog: `examples/aide-command-deck/WORKER.md` required; 20s/15 receipts, scoped ACK retirement, goal retention. Standalone liveness lookup errors clear the receipt window and preserve pending retirement. Resume alone retains pending retirement. Counter regressions retain high-water marks. Face errors allow scoped block and native Stop, withhold pause ACK.
- BQ-3: `evals/build-quality/PAPER.md` owns fixture scope/setup.
- Restart/wake: Deck README; named WAL scope, no custody reset; pending≠terminal.
- Terminal wake test: Node24, `AIDE2_HARNESS_V4=../aide-harness-v4 node --test examples/aide-command-deck/test/terminal-wake.integration.mjs`; PR36 harness. Stop intent/cleanup pending≠terminal.
- Routes: `connector/skill-controller.README.md`; Node≠Paper. Trace: `examples/aide-command-deck/test/trace.test.mjs`; local≠adapter.
- Fabric claims default OFF; boundary fixtures: `enforce-claims=true`. Creative opt-in retains protection. Bubbles: owner-only before spawn, nonpersistent; mocks≠visual proof. HUD: ActionBar packet, not system-chat overlay.
- BQ-3: `evals/build-quality/PAPER.md`; Deck restart: named WAL/no custody reset; pending≠terminal. Owner: ending ended protocol leaks timer; RCON test owns port/isolates reporter.
- Terminal wake (Node24): `AIDE2_HARNESS_V4=../aide-harness-v4 node --test examples/aide-command-deck/test/terminal-wake.integration.mjs`.
- Routes: `connector/skill-controller.README.md`; Node≠Paper. Deck trace: `test/trace.test.mjs`; local≠adapter.
- Deck boot Stop: `test/native-stop-races.test.mjs`; CI `factory-companion.yml` runs native restart+Paper.
- Native Deck: optional body, owned routes/prefixes, fenced voice/HUD; Deck `test/{native-helper-selection,multi-helper,owner-services}.test.mjs`.
- SDK hello: plain bad_args retry once/same socket; pose opt-in.
- FSF: `fsf-body.md`, `test/fsf-*.test.mjs`; bind pre-start, preserve floats/epochs, no replay. Mutations reserve until terminal/Stop/body.gone; Follow60s. Transport loss retains uncertainty; reads release. Inventory pins route/epoch/seq, traces owned routes. Paper HUD needs exact shown; validate IDs early.
- BQ-3: `evals/build-quality/PAPER.md`; restart preserves named WAL/custody; pending≠terminal. Owner uses ended protocol; RCON test owns port/reporter.
- Terminal wake: Node24, `AIDE2_HARNESS_V4=../aide-harness-v4`; `test/terminal-wake.integration.mjs`.
- Fabric claims OFF; fixtures: `enforce-claims=true`. Creative retains protection. Bubbles: owner-only/pre-spawn/nonpersistent; mocks≠visual proof. HUD: ActionBar, not system-chat overlay.
- FD-1: multi-helper mc_reply; prose stays in Deck. Pinned hello uses owned routes; mc_heard uses owner speaker.
- Profiles: strip metadata, latch revocation, cancel with Stop receipts.
- ExpectedDelta: `connector/README.md`, `connector/test/expected-delta*.test.mjs`.
- Required: `docs/runbooks/build-quality-note-continuity.md#repaired-main-integration-instructions`.
- Required: `docs/runbooks/build-quality-note-continuity.md#worker-relocated-2026-12-11`; relocated verbatim, all remain active.

- CB-4: `minds/design/critique.README.md`; custody abort, four ordered identity-bound PNGs, recorded-only/no drift refresh.
- Creative: live `capabilities.creative === true` skips source/chests only; retain hand/preview/digest/bottom-up support/reach/receipts; survival needs source. Tests: `driver/test/creative-build-source.test.mjs minds/test/build-creative.test.js`.
- Clear: `--suite optional`; recheck after probes/before move (`AreaApproachWorkTest`); loaded clearAir is no dig authority, recheck mid-flight. Sparse absence≠air; ≤32 exact receipts.

- Usage: `minds/model-port/USAGE.md`, `driver/test/quickstart-usage-package.test.mjs`; preserve metering/replies/replay, Docker allowlist/writable `/usage`.
- Census: review AST/import/call deltas; refresh changed modules with `driver/test-support/review-send-site-census.mjs`.
- HUD: Deck `test/{hud-mirror,hud,voice-hud,ui}.test.mjs`, macos-ptt `test/*hud*.test.mjs`; cap48, successful-write events, reconnect/turn fences; Node≠Paper.

## Judge integration notes

- Deck watchdog acceptance: `examples/aide-command-deck/WORKER.md`; run `test/watchdog*.test.mjs` with native v4. Require steady progress, scoped retirement, late admissions, settled needs-help, Face failure and sibling-resume guards.
- Native boot Stop evidence needs dispatch before boot resolves, a single dispatch for repeated requests, stale-route rejection, and guest cancellation before new work. Factory CI checks release restart against loopback and physical Deck behavior against owned Paper.
- Deck: same scope/thread/history and read-only WAL reuse; missing or ambiguous scope rejected. Projection restore≠effects. `test/native-launch.test.mjs`: restart/removal/Duplex.
- CB-7: require four exact PNG/request/rubric bindings, independent full-plot server/client equality, chest+hand+drop conservation and consumed-approval rejection. Authored judgments are fixed-case regression only.
- Fabric upgrades: verify published proxy digest and explicit 26.4 (778), not auto-detect fallback; native full-suite proof remains required.
- Fabric live-loop: `demo/fabric-server.md#one-command-creative-deck-loop`; require native gaze/HUD, distant chat admission, fill receipt+client blocks and reconnect. Status fixture≠LLM grounding.
- BQ-1: `evals/build-quality/README.md` owns scan-only capture, raw receipts and halo validation. Scans≠Paper proof.
- Mandatory repaired-main review instructions: `docs/runbooks/build-quality-note-continuity.md#repaired-main-integration-instructions`; all remain active.

- Required Deck HUD/trace/FSF review instructions: `docs/runbooks/build-quality-note-continuity.md#judge-deck-hud-trace-and-fsf`; all remain active.

- Required rendered-critique review instructions: `docs/runbooks/build-quality-note-continuity.md#rendered-critique`; relocated instructions remain active.
- Terminal wakes: lost-ACK/reconnect must preserve payload and app/thread/capability fences. Require settlement+cleanup, one Router/Speaker system input, intact chat provenance.
- Required reading for trace, FSF, Deck HUD/voice, CB-4 and usage: [active judge fixture notes](../../docs/judge-fixture-notes.md). Verbatim relocation with provenance; all safety instructions still apply.

## Review gotchas

- Clear: distinguish roofs/null from confirmed surface; test reversed overlaps/full-depth stone. Recordings are not live-model proof. Skills: test state-near/query conflicts and harvest/smelt/sow-only production retrieval.
