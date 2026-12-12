# Relocated worker notes (verbatim)

These entries were moved from `.repopt/notes/worker.md` to meet the 4,000-token cap. All remain in force.

- CB-4: `minds/design/critique.README.md`; custody abort, four ordered identity-bound PNGs, recorded-only/no drift refresh.
- Creative: live `capabilities.creative === true` skips source/chests only; retain hand/preview/digest/bottom-up support/reach/receipts; survival needs source. Tests: `driver/test/creative-build-source.test.mjs minds/test/build-creative.test.js`.
- Clear: `--suite optional`; recheck after probes/before move (`AreaApproachWorkTest`); loaded clearAir is no dig authority, recheck mid-flight. Sparse absence≠air; ≤32 exact receipts.
- Usage: `minds/model-port/USAGE.md`, `driver/test/quickstart-usage-package.test.mjs`; preserve metering/replies/replay, Docker allowlist/writable `/usage`.
- Census: review AST/import/call deltas; refresh changed modules with `driver/test-support/review-send-site-census.mjs`.
- HUD: Deck `test/{hud-mirror,hud,voice-hud,ui}.test.mjs`, macos-ptt `test/*hud*.test.mjs`; cap48, successful-write events, reconnect/turn fences; Node≠Paper.
- Grounding: commit tokens on admission; pin receipt epoch/route/owner/thread; host marks shown.
- Required: [fixture notes](../../docs/worker-fixture-notes.md).
- Pose: fresh owner-only OUTLINE/loaded index. Pin queued socket+Player/menu-view through callbacks; identity-release tokens. Presence epoch retains quit/return, separate Stop; both reach native post-moderation display.
- Paper: `AGENTS.md`, `demo/run.sh`; retain watchdogs. Tailnet≠auth; no Git secrets. Fabric: `demo/fabric-server.md`. Await RCON; compare slots. Inventory needs snapshot/access/deadline.
- PCM ≤2MB; cancel on disconnect/deadline. TTS max2 retries (network/429/5xx), status retained/body redacted. Busy chat steers/echoes/drops batch (4 pending/4096B); follow gets FSF Stop. Stop/loss discard steering.
- Native: state≤16KiB/receipts≤8KiB; keep totals/truncation. Steering pins snapshots. Plans≤32KiB. Prose requires adult custody/committed observations. Cold WAMR may time out.
- Activity: bounded public events; `test/{activity,ui}.test.mjs`.
- Deck: fresh queries≠voice prewarm; strip flat app `landmark` only. `build-registry.mjs`→Slow `world_memory`; test skips/floor_y in `test/build-registry.test.mjs`.
