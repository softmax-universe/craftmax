# Active worker instructions: Deck, PTT and voice

Required invariant: read this runbook before Deck/PTT/voice work. All relocated safety and acceptance instructions remain active.

Provenance: `.repopt/notes/worker.md` at `44226857` (main integration), section `Deck voice` through EOF, copied verbatim.

## Deck voice

- Required: PCM TTS forwards pre-EOF, ≤2MB, cancels reads on disconnect/deadline, hides provider errors; MP3 buffered. Suggested: Web stream/bounded Node pipeline. `node --test examples/aide-command-deck/test/voice-pcm.test.mjs`: offline≠acoustic latency.


- Deck: `test/{progress,inspector,ui}.test.mjs`; counts≠ACKs. Select tab before expanding; only visible Errors read. Self-contained UI/ARIA: README#ui-module-ownership.
- PTT: `examples/macos-ptt/README.md`, `test/*.test.mjs`; `launch.sh --check`≠acoustics. Speech partials display-only; release-bound `/api/chat`, ≤400ms final wait, identity-fenced callbacks. Foreground hold/focus discard/no retry. Denied Speech or `CRAFTMAX_PTT_STT=cloud`: WAV≤1MB; server-only credentials.
- Activity: 8 public text/tool events; window-scoped counts, byte truncation, unknown slow-loop counts. Pair Controller/relay; retain repeated tool starts. Tests: deck `test/{activity,ui}.test.mjs`.


- Deck: `connector/paper/command-deck.md`; Node24.12+, `AIDE2_HARNESS_V4`. Pin thread/body/owner; no shadow hello/turn lock. Recorded Pi≠world.
- Voice: deck README; server-only keys, pinned chat, opt-in replies, no replay. Fence response-ID cancel/late audio/permission; close tracks/context. Mic mute sets audio-track `enabled` even after late permission; independent of TTS/jobs. Pip filter gates completed turns (ignored IDs stay consumed), not acoustic privacy. `outcome.mjs` inner status owns stream/boot code/note chips; RPC/follow observations≠completion.

- CB-5: `adapter/preview.md`; owner-bound revocable approval, scoped cleanup, bare Stop, retained uncertainty; no kit ghosts.