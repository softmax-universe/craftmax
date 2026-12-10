# Active worker instructions: Deck, PTT and voice

Required invariant: read this runbook before Deck/PTT/voice work. These instructions remain active; relocation does not retire or weaken any safety or acceptance restriction.

Provenance: `.repopt/notes/worker.md`, source `ec6fa1c4a1463136dbb701db417f176372354332`, heading `Deck voice` through EOF. The original section below is verbatim.

## Deck voice

- Required: PCM TTS forwards pre-EOF, ≤2MB, cancels reads on disconnect/deadline, hides provider errors; MP3 buffered. Suggested: Web stream/bounded Node pipeline. `node --test examples/aide-command-deck/test/voice-pcm.test.mjs`: offline≠acoustic latency.


- Deck progress: `sidecar.mjs` counts confirmed mutations, not ACKs; regression `test/progress.test.mjs`. UI/drawer separate.
- Deck UI: `examples/aide-command-deck/README.md#ui-module-ownership`; self-contained HTML/IDs/ARIA/shared state; `ui-*.mjs`; deck tests.
- PTT: `examples/macos-ptt/README.md`, `test/*.test.mjs`; `launch.sh --check`≠acoustics. Speech partials display-only; release-bound `/api/chat`, ≤400ms final wait, identity-fenced callbacks. Foreground hold/focus discard/no retry. Denied Speech or `CRAFTMAX_PTT_STT=cloud`: WAV≤1MB; server-only credentials.
- `activity.mjs`: public text/tool names only (8 events); window-scoped builder counts, explicit byte truncation, unknown slow-loop counts. Pair Controller/relay; retain identical consecutive tool starts. Test: `node --test examples/aide-command-deck/test/{activity,ui}.test.mjs`.


- Deck: `connector/paper/command-deck.md`; tests `examples/aide-command-deck/test/`; `AIDE2_HARNESS_V4`, Node24.12+. Pin thread/body/owner; intercept RPC before bridge, no shadow hello/turn lock. Recorded Pi≠world.
- Voice: deck README; server-only keys, pinned chat, opt-in replies, no replay. Fence response-ID cancel/late audio/permission; close tracks/context. Mic mute sets audio-track `enabled` even after late permission; independent of TTS/jobs. Pip filter gates completed turns (ignored IDs stay consumed), not acoustic privacy. `outcome.mjs` inner status owns stream/boot code/note chips; RPC/follow observations≠completion.

- CB-5: `adapter/preview.md`; owner-bound revocable approval, scoped cleanup, bare Stop, retained uncertainty; no kit ghosts.