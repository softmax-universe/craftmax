# Active Deck voice worker instructions

Relocated from .repopt/notes/worker.md; these instructions remain required.

- Deck offline: `*.test.mjs`; private v4: `v4.integration.mjs`.
- PCM: forward pre-EOF, ≤2MB, cancel on disconnect/deadline, hide provider errors; buffer MP3. `node --test examples/aide-command-deck/test/voice-pcm.test.mjs`: lifecycle≠acoustics.
- Deck: `test/{progress,inspector,ui}.test.mjs`; counts≠ACKs. Select tab before expanding; only visible Errors read. Self-contained UI/ARIA: README#ui-module-ownership.
- PTT: `examples/macos-ptt/README.md`, tests; smoke≠acoustics. Partials display-only; release-bound chat, ≤400ms final wait; identity/focus fences, no retry. Denied Speech/cloud: WAV≤1MB, server-only keys. Silent reconnect snapshots; loss cancels turns. Signals/EOF + timed SIGKILL; atomic lock, no blind PID kill.
- Activity: 8 public text/tool events; window-scoped counts, byte truncation, unknown slow-loop counts. Pair Controller/relay; retain repeated tool starts. Tests: deck `test/{activity,ui}.test.mjs`.
- Deck: `connector/paper/command-deck.md`; Node24.12+, `AIDE2_HARNESS_V4`. Pin thread/body/owner; no shadow hello/turn lock. Recorded Pi≠world.
- Voice: deck README; server-only keys, pinned chat, opt-in replies, no replay. Fence response-ID cancel/late audio/permission; close tracks/context. Mic mute sets audio-track `enabled` even after late permission; independent of TTS/jobs. Pip filter gates completed turns (ignored IDs stay consumed), not acoustic privacy. `outcome.mjs` inner status owns stream/boot code/note chips; RPC/follow observations≠completion.
