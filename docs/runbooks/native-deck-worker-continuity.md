# Native Deck worker continuity

All instructions below remain active; paths are repository-root-relative.


- Required: [Dec12 worker continuity](../../docs/runbooks/pr86-dec12-worker-continuity.md), all active.
- PCM ≤2MB; cancel on disconnect/deadline. TTS max2 retries (network/429/5xx), status retained/body redacted. Busy chat <=4/4096 bytes, discarded on Stop/custody loss. Tests≠acoustics.

- Deck `test/{progress,inspector,ui}.test.mjs`: counts≠ACKs; only visible Errors read. UI: README#ui-module-ownership.

- Deck: `test/native-*.test.mjs`; release/`CRAFTMAX_INIT=1`. Node≠Paper. Stop pins owner/route; reconnect drops inventory.

- Inventory epochs fence snapshots/helper ABA; position updates preserve custody. POST timeout65s uncertain; never auto-retry.
- Voice: Deck README; pinned chat/server keys/opt-in/no replay; response-ID/late audio/permission fences, close tracks/context. Mute track `enabled` after late permission, independent TTS/jobs. Consume ignored Pip IDs≠privacy. `outcome.mjs` inner status owns chips; RPC/follow≠completion.
- PTT: `examples/macos-ptt/README.md`+tests; smoke≠acoustics. Native 24kHz PCM≤100ms → full-duplex loopback `/api/voice/pcm` → server-only Realtime STT. One-second commits yield display-only deltas; release flushes tail, joins completed items, admits once. Same-turn bounded PCM→WAV fallback only on STT failure, never admission retry. Fence callbacks/focus/permission; no client keys. Native compile/signal tests run on macOS CI.
- Activity: bounded public; `test/{activity,ui}.test.mjs`.

- CB-5: `adapter/preview.md`; owner-bound revocable approval, scoped cleanup, bare Stop, retained uncertainty; no kit ghosts.
- BQ evidence: `evals/build-quality/README.md`; refused/question may lack a target. Match specified target properties to world state; identifier-only receipts never attest property transitions.
- BQ entrance: inspect recesses; sealed frames divide inside/outside; narrow lintels need material below both jamb tops, not ground/roof infill. `evals/build-quality/test/capture.test.mjs`.

- Deck local-auto: opt-in+marker; revoke on custody/presence loss. Only pinned owner Stop survives presence loss. No model epochs.

- Homestead: `skills/cogent/README.md`; Node tests≠Paper qualification.
- Deck: retain model drafts across SSE/saves; sanitize IDs; rejoin never resumes work.
- Fabric/Paper epoch parity; observation-local snapshot fallback. Only owner Stop rotates stop_epoch.
- Cogent: `examples/cogent-e2e/EVIDENCE.md`; offline≠Paper.

