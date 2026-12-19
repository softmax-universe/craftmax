# Worker fixture and transport notes

Required invariant: these are active worker instructions, not retired evidence.
Read the relevant entries before touching ExpectedDelta, trace, bubbles, FSF, HUD,
CB-4, send-site census, creative builds, SDK hello, floor clearing or usage packaging.
The worker-note index links here to keep the loaded note below its unchanged
4,000-token cap; relocation does not weaken safety or qualify physical proof.

Provenance: entries below were relocated verbatim from `.repopt/notes/worker.md`
lines 3–16 at main commit `4549f72860c4faf7909c7892b51b43d501b716ae`.
Only blank separators were removed; their commands and restrictions remain active.

- ExpectedDelta: `connector/README.md`; tests `connector/test/expected-delta*.test.mjs`.
- Trace: `examples/flightdeck/test/trace.test.mjs`; local≠adapter outcomes.
- HUD: `node --test examples/{flightdeck,macos-ptt}/test/*hud*.test.mjs`; fence late turns.
- CB-4: `minds/design/critique.README.md`; custody abort, four ordered identity-bound PNGs, recorded-only/no drift refresh.
- Census: `driver/test-support/send-site-census/`; review identities, then `node driver/test-support/review-send-site-census.mjs --write-reviewed-snapshot`. Tests never refresh. Builders adding new `.mjs` files are pre-authorized to add only those files' exact entries without a shared-wall ask; see `AGENTS.md#send-site-census-scope`.
- Creative build: live `capabilities.creative === true` alone skips source/chests. Keep preview/digest, bottom-up support/reach/receipts; survival needs source. Tests: `driver/test/creative-build-source.test.mjs minds/test/build-creative.test.js`.
- SDK hello: plain bad_args retry once/same socket; pose opt-in.
- Clear: `connector/area-clear.README.md`, `--suite optional`; floor before reads/flight, cap/fallback parity. `clearAir`: authorized loaded no-op, not dig authority; recheck during flight. Sparse absence≠air; ≤32 exact receipts.
- Head bubbles: `HelperBubblesTest`; private before spawn. Mocks≠rendering.
- FSF: Deck `fsf-{body,intent}.md`, `test/fsf-*.test.mjs`; native projection closes on custody loss, no v4 tasks.
- HUD tests: `examples/flightdeck/test/{hud-mirror,hud,voice-hud,ui}.test.mjs`, `examples/macos-ptt/test/*hud*.test.mjs`. Cap48; successful-write events; reconnect/turn fences; Node≠Paper.
- Usage: `minds/model-port/USAGE.md`; preserve metering/replies/replay. Run its tests + `driver/test/quickstart-usage-package.test.mjs`; align Docker allowlist/writable `/usage`.
