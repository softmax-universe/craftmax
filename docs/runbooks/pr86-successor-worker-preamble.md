# Worker notes
- Mandatory active instructions: [current merge continuity](../../docs/runbooks/pr86-current-merge-worker-continuity.md). All relocated instructions remain in force.
- Mandatory active instructions: [December integration preamble](../../docs/runbooks/pr86-dec12-worker-preamble.md). All relocated instructions remain in force.
- Mandatory active instructions: [main 2ba7df3c preamble](../../docs/runbooks/pr86-main-2ba7df3c-worker-preamble.md). All relocated instructions remain in force.
- Mandatory active instructions: [main 90a1e648 preamble](../../docs/runbooks/pr86-main-90a1e648-worker-preamble.md). All relocated instructions remain in force.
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

