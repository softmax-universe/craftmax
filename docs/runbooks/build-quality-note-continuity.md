# Required note continuity

Required invariant: all instructions below remain active. This is a verbatim
relocation for the 4,000-token note cap, not retirement or a policy change.
Suggested mechanism: load the indexed section when working on its topic.

Source: `4e5b72af2f09d6f9208fe298b078074367774b1b` `.repopt/notes/worker.md:2-21` and
`.repopt/notes/judge.md:9-12`.

## Worker: creative builds, HUD, census, clearing, FSF

- CB-4: `minds/design/critique.README.md`; pluggable port + host AbortSignal for Stop/disconnect/replacement/expiry/kill. Image bytes/order bind recordings; text-only keys unchanged. Never refresh to hide drift.
- Send-site census: `driver/test-support/send-site-census/`. After identity review: `node driver/test-support/review-send-site-census.mjs --write-reviewed-snapshot`. Preserve AST/call/import audit; tests never refresh, unchanged packages never rewrite.
- Creative mc_build: only live `capabilities.creative === true` skips source/chest. Preserve preview mode/digest, bottom-up/support/reach/receipt fences; survival needs source. Tests: `driver/test/creative-build-source.test.mjs`, `minds/test/build-creative.test.js`.
- HUD: `node --test examples/{flightdeck,macos-ptt}/test/*hud*.test.mjs`. Turn IDs fence late updates.

- HUD: `node --test examples/flightdeck/test/hud.test.mjs` (no Paper/model); review census after transport edits.
- SDK hello: retry bad_args once, plain, same socket; fixtures opt into pose.
- Clear floors: filter before allocation/approach/read; keep box cap/fallback parity. `--suite optional`: recorded structures/full-depth floor comparison.
- ExpectedDelta: `connector/README.md`; tests `connector/test/expected-delta*.test.mjs`.
- Trace: `examples/flightdeck/test/trace.test.mjs`; local≠adapter outcomes.
- HUD: `node --test examples/{flightdeck,macos-ptt}/test/*hud*.test.mjs`; fence late turns.

- CB-4: `minds/design/critique.README.md`; custody abort, four ordered identity-bound PNGs, recorded-only/no drift refresh.
- Census: `driver/test-support/send-site-census/`; review identities, then `node driver/test-support/review-send-site-census.mjs --write-reviewed-snapshot`. Tests never refresh.
- Creative build: live `capabilities.creative === true` alone skips source/chests. Keep preview/digest, bottom-up support/reach/receipts; survival needs source. Tests: `driver/test/creative-build-source.test.mjs minds/test/build-creative.test.js`.
- SDK hello: plain bad_args retry once/same socket; pose opt-in.
- Clear: `connector/area-clear.README.md`, `--suite optional`; floor before reads/flight, cap/fallback parity. `clearAir`: authorized loaded no-op, not dig authority; recheck during flight. Sparse absence≠air; ≤32 exact receipts.
- Head bubbles: `HelperBubblesTest`; private before spawn. Mocks≠rendering.
- FSF: `node --test examples/flightdeck/test/fsf-*.test.mjs`; bind before start; opaque wire JSON preserves floats; leases: `fsf-body.md`.
- HUD tests: `examples/flightdeck/test/{hud-mirror,hud,voice-hud,ui}.test.mjs`, `examples/macos-ptt/test/*hud*.test.mjs`. Cap48; successful-write events; reconnect/turn fences; Node≠Paper.


## Rendered critique

- CB-4: run `node --test minds/test/creative-critique.test.js minds/test/model-images.test.js` with the no-network guard. Verify exact four PNG inputs, hostile replies, capped revisions and late-reply cancellation; reviewed/exhausted outputs remain drafts. Recorded geometry improvement is not live vision, owner approval or Paper execution proof.

## Judge: Deck HUD, trace and FSF

Source: the same integration SHA, `.repopt/notes/judge.md:4-8`.

- Deck HUD: player PTT only, never helper status; cursor → partials → final 2s → blank. Verify exact Host/Origin, 48-unit single-line labels, live 3s TTL, successful-send dedupe, retry/clear/serialized teardown, ordered previews and late-turn fences. Node tests != live Paper proof.
- Trace: `examples/flightdeck/test/trace.test.mjs`; attempts≠receipts, missing counts≠zero.
- FSF != native: pin identity/routes, fresh reconnect appearance; no replay/false task claims. Pause needs same-route adapter Stop receipt, never local/refused.
- Deck HUD: player PTT only, never helper status; cursor → partials → final 2s → blank. Verify exact Host/Origin, 48-unit single-line labels, live 3s TTL, successful-send dedupe, retry/clear/serialized teardown, ordered previews and late-turn fences. Node tests != live Paper proof.

## Repaired-main integration instructions

Source: `59bb82ce` merged notes; instructions remain active verbatim.

### Worker

- ExpectedDelta: `connector/README.md`; tests `connector/test/expected-delta*.test.mjs`.
- Trace: `examples/flightdeck/test/trace.test.mjs`; local≠adapter outcomes.
- HUD: `node --test examples/{flightdeck,macos-ptt}/test/*hud*.test.mjs`; fence late turns.

- CB-4: `minds/design/critique.README.md`; custody abort, four ordered identity-bound PNGs, recorded-only/no drift refresh.
- Census: `driver/test-support/send-site-census/`; review identities, then `node driver/test-support/review-send-site-census.mjs --write-reviewed-snapshot`. Tests never refresh.
- Creative build: live `capabilities.creative === true` alone skips source/chests. Keep preview/digest, bottom-up support/reach/receipts; survival needs source. Tests: `driver/test/creative-build-source.test.mjs minds/test/build-creative.test.js`.
- SDK hello: plain bad_args retry once/same socket; pose opt-in.
- Clear: `connector/area-clear.README.md`, `--suite optional`; floor before reads/flight, cap/fallback parity. `clearAir`: authorized loaded no-op, not dig authority; recheck during flight. Sparse absence≠air; ≤32 exact receipts.
- Head bubbles: `HelperBubblesTest`; private before spawn. Mocks≠rendering.
- FSF: Deck `fsf-{body,intent}.md`, `test/fsf-*.test.mjs`; native projection closes on custody loss, no v4 tasks.
- HUD tests: `examples/flightdeck/test/{hud-mirror,hud,voice-hud,ui}.test.mjs`, `examples/macos-ptt/test/*hud*.test.mjs`. Cap48; successful-write events; reconnect/turn fences; Node≠Paper.


### Judge

<<<<<<< HEAD
- Trace: `examples/flightdeck/test/trace.test.mjs`; attempts≠receipts, missing counts≠zero.
- FSF adapters != native: pin routes; fresh reconnect; no replay. Pause needs same-route adapter Stop receipt. FSF-3 != Work; terminal IDs never revive; no builder claims. `examples/flightdeck/fsf-{body,intent}.md`.
- Deck HUD: active-task/housekeeping filters, busy-only Speaker fallback, send-success dedupe, retry/idle clear, serialized teardown. Voice: exact Host/Origin, 48-char single-line labels, 3s TTL, blur/cancel clear, cross-request admission/gesture fences (also late listening). Node tests != live Paper HUD proof.
=======
- Trace: `examples/aide-command-deck/test/trace.test.mjs`; attempts≠receipts, missing counts≠zero.
- FSF adapters != native: pin routes; fresh reconnect; no replay. Pause needs same-route adapter Stop receipt. FSF-3 != Work; terminal IDs never revive; no builder claims. `examples/aide-command-deck/fsf-{body,intent}.md`.
- Deck HUD: player PTT only, never helper status; cursor → partials → final 2s → blank. Verify exact Host/Origin, 48-unit single-line labels, live 3s TTL, successful-send dedupe, retry/clear/serialized teardown, ordered previews and late-turn fences. Node tests != live Paper proof.
>>>>>>> dfbe6ca51e2441d319f60a2c74ce223dc7a49050

## Project relocated 2026-12-11

Required invariant: verbatim relocation for the note cap.

- `mc.*` wraps `coworld-minecraft` act kinds (`goto/dig/place/take/store/...`); collect/clear_area/fill_area/blueprint optional, disabled by default. Helpers launch on AIDE; next transition Wasm coglets (`softmax-universe/coglet`), pure fast-loop/model replies as events. `driver/test/fixtures/coworld-act-kinds.mjs` is a frozen naming reference: coworld `bot/` is retired for server-hosted worlds in favour of CraftMax (`docs/CRAFTMAX-MIGRATION.md` upstream); do not keep tracking it as a dependency. Consult upstream `docs/{OSS-SKILLS,CAPABILITIES}.md`; place product-neutral protocol/runtime in coglet. MIT/Apache-2.0 only; `adapter/core/`/`wire/` zero Bukkit/Paper imports (`./gradlew check`). Reference `adapter/` + `docs/demo/` disposable Paper1.21.8 fixture, never shipped to host.

## Worker relocated 2026-12-11

Required invariant: verbatim relocation for the note cap.

- Voice: deck README; server-only keys, pinned chat, opt-in replies, no replay. Fence response-ID cancel/late audio/permission; close tracks/context. Mic mute sets audio-track `enabled` even after late permission; independent of TTS/jobs. Pip filter gates completed turns (ignored IDs stay consumed), not acoustic privacy. `outcome.mjs` inner status owns stream/boot code/note chips; RPC/follow observations≠completion.
- Physical stories: `evals/test/replay-roof.test.mjs`, `small-jobs-product`, `product-owner-replies`. Roof200: both classes/Paper/fill_area, shown-receipt rate. Retain pre-effect host/script captures, checkpoints/ACK IDs, real parent fsync before effects, late-receipt fences/source assertions; failed/private prefixes≠world/story pass. Keep DirectMindHost/core Stop/replan captures/product text gates.
