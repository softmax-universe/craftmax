# Required Deck implementation notes

Read before editing Deck modules. These required invariants are relocated verbatim from `.repopt/notes/worker.md` at f9d3d902b3cf9839165cfcb48193954f03e86acb (lines 92–99); relocation does not retire them.

- Deck watchdog: 20s/15 zero-progress receipts per pinned task/goal (retain goal history between jobs). Publish detection before awaiting retirement. Scoped registered publisher blocks only validated task IDs with revision CAS (never a global goal pause) and must await orchestrator producer retirement; chat.cancel/mc.stop alone are not retirement. Prepared registry/config stays unchanged; unfinished Factory rows precede terminal turnover in bounded projections. Tests `test/watchdog*.test.mjs`.

- Goal windows share zero evidence across sequential producers. A sibling with progress in the window needs 15 trailing zeros of its own. Retry typed retirement with the exact job ID and original native Stop scope.
- Terminal adapter `timed_out` partial mutations and `unknown` outcomes break stale zero streaks; repeated deadline failures without mutation evidence count as zero progress. Standalone task inactive transitions reset the window immediately, while unacknowledged retirement remains retryable.
- Receipt correlation uses the read-only Factory point lookup, not the 1s bounded UI projection: new/terminal jobs can still contribute goal progress. Lookup failures invalidate stale zero streaks; never turn missing evidence into a pause.
- Clear progress includes cumulative `cells_done` from receipt-verified removals, already-air cells and filtered cells. Build skips add no progress. Confirmed adapter `mc.torch` results use boolean `evidence.placed`. Regression: `test/watchdog-cold-review.test.mjs`.
- Completed status pulls with unchanged controller counters count as zero progress, unlike initial running admissions. Status polls use the request job ID and typed admission ownership. Definitive RPC refusals count as zero and RPC `outcome_unknown` breaks zero streaks. Retirement flights are per target; final task-list ACK rechecks successors/resumes without expanding authority. Regression: `test/watchdog-review.test.mjs`.
- Include local terminal failures and controller terminal receipts. Controller `placed`/`removed` confirm mutations. Clear verification can advance without a mutation. Unknown completions break stale zero streaks; running admissions alone never create one.
- Deck progress: `sidecar.mjs` counts confirmed mutations, not ACKs; regression `test/progress.test.mjs`. UI/drawer separate.
- Deck UI: `examples/aide-command-deck/README.md#ui-module-ownership`; self-contained HTML/IDs/ARIA/shared state; `ui-*.mjs`; deck tests.
- `activity.mjs`: public text/tool names only (8 events); window-scoped builder counts, explicit byte truncation, unknown slow-loop counts. Pair Controller/relay; retain identical consecutive tool starts. Test: `node --test examples/aide-command-deck/test/{activity,ui}.test.mjs`.
- Deck: `connector/paper/command-deck.md`; tests `examples/aide-command-deck/test/`; `AIDE2_HARNESS_V4`, Node24.12+. Pin thread/body/owner; intercept RPC before bridge, no shadow hello/turn lock. Recorded Pi≠world.
- Voice: deck README; server-only keys, pinned chat, opt-in replies, no replay. Fence response-ID cancel/late audio/permission; close tracks/context. Mic mute sets audio-track `enabled` even after late permission; independent of TTS/jobs. Pip filter gates completed turns (ignored IDs stay consumed), not acoustic privacy. `outcome.mjs` inner status owns stream/boot code/note chips; RPC/follow observations≠completion.
## Additional required Deck operations

Relocated from `.repopt/notes/worker.md` during main integration; all instructions remain active.

## Deck voice

- Deck offline: `*.test.mjs`; private v4: `v4.integration.mjs`.

- PCM: forward pre-EOF, ≤2MB, cancel on disconnect/deadline, hide provider errors; buffer MP3. `node --test examples/aide-command-deck/test/voice-pcm.test.mjs`: lifecycle≠acoustics.


- Deck: `test/{progress,inspector,ui}.test.mjs`; counts≠ACKs. Select tab before expanding; only visible Errors read. Self-contained UI/ARIA: README#ui-module-ownership.
- PTT: `examples/macos-ptt/README.md`, tests; smoke≠acoustics. Partials display-only; release-bound chat, ≤400ms final wait; identity/focus fences, no retry. Denied Speech/cloud: WAV≤1MB, server-only keys. Silent reconnect snapshots; loss cancels turns. Signals/EOF + timed SIGKILL; atomic lock, no blind PID kill.
- Activity: 8 public text/tool events; window-scoped counts, byte truncation, unknown slow-loop counts. Pair Controller/relay; retain repeated tool starts. Tests: deck `test/{activity,ui}.test.mjs`.


- Deck: `connector/paper/command-deck.md`; Node24.12+, `AIDE2_HARNESS_V4`. Pin thread/body/owner; no shadow hello/turn lock. Recorded Pi≠world.
- Voice: deck README; server-only keys, pinned chat, opt-in replies, no replay. Fence response-ID cancel/late audio/permission; close tracks/context. Mic mute sets audio-track `enabled` even after late permission; independent of TTS/jobs. Pip filter gates completed turns (ignored IDs stay consumed), not acoustic privacy. `outcome.mjs` inner status owns stream/boot code/note chips; RPC/follow observations≠completion.

## Main-integration note continuity

Relocated verbatim from `.repopt/notes/worker.md` at b3ec87c4d2f054d0bd17720be88de0628326c009; all requirements remain active.

- PCM TTS: pre-EOF, ≤2MB, cancel reads on disconnect/deadline, hide provider errors; MP3 buffered. Deck `test/voice-pcm.test.mjs`: offline≠acoustic latency.
- Deck offline: `*.test.mjs`; private v4: `v4.integration.mjs`.
- Deck UI ownership/tests: `examples/aide-command-deck/README.md#ui-module-ownership`. Inventory epoch fences live inventory/snapshots/helper ABA, not position-only updates. POST fetch/body timeout65s is uncertain; never auto-retry.
- PTT: `examples/macos-ptt/README.md`, tests; smoke≠acoustics. Partials display-only until release: ≤1.5s final wait, latest nonempty transcript else same-turn WAV≤1MB; cloud uses WAV. Fence late callbacks/focus/permission. No retry; server-only keys. Silent reconnect snapshots; loss cancels turns. Signals/EOF + timed SIGKILL; atomic lock, no blind PID kill.
- Activity: eight public text/tool events; window-scoped builder counts, explicit byte truncation, unknown slow-loop counts. Pair Controller/relay, retain repeated starts. Deck `test/{activity,ui}.test.mjs`.
- Deck: `connector/paper/command-deck.md`; Node24.12+, `AIDE2_HARNESS_V4`. Pin thread/body/owner; no shadow hello/turn lock. Recorded Pi≠world.
- Voice: deck README; server-only keys, pinned chat, opt-in replies, no replay. Fence response-ID cancel/late audio/permission; close tracks/context. Mic mute sets audio-track `enabled` even after late permission; independent of TTS/jobs. Pip filter gates completed turns (ignored IDs stay consumed), not acoustic privacy. `outcome.mjs` inner status owns stream/boot code/note chips; RPC/follow observations≠completion.
- Deck/World-Memory integration: fresh command queries≠voice prewarm; strip only flat app `landmark` metadata, never receipt-confirmed mutations.
- Deck local-auto: opt-in+marker; custody/presence revokes work; original owner/Stop-epoch cancellation survives presence loss only; no model epochs.
- Deck local-auto: opt-in+marker; custody/presence revokes work; original owner/Stop-epoch cancellation survives presence loss only; no model epochs.
- PCM: `examples/macos-ptt/README.md`.
- Deck local-auto: opt-in+marker; custody/presence revokes work; original owner/Stop-epoch cancellation survives presence loss only; no model epochs.