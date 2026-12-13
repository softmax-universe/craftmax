# Active worker instructions retained at Dec12 integration

Relocated verbatim from .repopt/notes/worker.md at 3a26ef21. All instructions remain active.

## Deck voice

- Fast clarifications use typed `waiting_on_user` and suppress Slow until the answer; never infer routing from punctuation. Goal titles unwrap concierge handoffs only for display. TTS route retries once before headers, never partial PCM or an already-exhausted provider retry series. Guarded by Flightdeck `test/{fast-concierge,native-telemetry,voice}.test.mjs`.

- Mandatory active instructions: [Deck cap continuity](../../docs/runbooks/pr86-worker-deck-cap-continuity.md). All relocated instructions remain in force.
- PCM TTS: pre-EOF, ≤2MB, cancel reads on disconnect/deadline, hide provider errors; MP3 buffered. Deck `test/voice-pcm.test.mjs`: offline≠acoustic latency.
- Deck offline: `*.test.mjs`; private v4: `v4.integration.mjs`.



- Deck UI ownership/tests: `examples/aide-command-deck/README.md#ui-module-ownership`. Inventory epoch fences live inventory/snapshots/helper ABA, not position-only updates. POST fetch/body timeout65s is uncertain; never auto-retry.
- PTT: `examples/macos-ptt/README.md`, tests; smoke≠acoustics. Partials display-only until release: ≤1.5s final wait, latest nonempty transcript else same-turn WAV≤1MB; cloud uses WAV. Fence late callbacks/focus/permission. No retry; server-only keys. Silent reconnect snapshots; loss cancels turns. Signals/EOF + timed SIGKILL; atomic lock, no blind PID kill.
- Activity: eight public text/tool events; window-scoped builder counts, explicit byte truncation, unknown slow-loop counts. Pair Controller/relay, retain repeated starts. Deck `test/{activity,ui}.test.mjs`.
- Deck: `connector/paper/command-deck.md`; Node24.12+, `AIDE2_HARNESS_V4`. Pin thread/body/owner; no shadow hello/turn lock. Recorded Pi≠world.

- CB-5: `adapter/preview.md`; owner-bound revocable approval, scoped cleanup, bare Stop, retained uncertainty; no kit ghosts.
- BQ evidence: `evals/build-quality/README.md`; refused/question may lack a target. Match specified target properties to world state; identifier-only receipts never attest property transitions.
- BQ entrance: inspect recessed planes; sealed frames separate enclosed interior/exterior. Narrow doorway lintels need material below both jamb tops, not ground-level infill or roof-only planes. Guard: `node --test evals/build-quality/test/capture.test.mjs`.

- Deck/World-Memory integration: fresh command queries≠voice prewarm; strip only flat app `landmark` metadata, never receipt-confirmed mutations.
- Deck local-auto: opt-in+marker; custody/presence revokes work; original owner/Stop-epoch cancellation survives presence loss only; no model epochs.

- Fabric epochs match Paper; snapshot fallback is observation-local; only owner Stop rotates stop_epoch.
- Homestead: `skills/cogent/README.md`; pure Node tests are not Paper qualification.