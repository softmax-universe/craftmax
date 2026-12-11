# Required Deck implementation notes

Read before editing Deck modules. These required invariants are relocated verbatim from `.repopt/notes/worker.md` at f9d3d902b3cf9839165cfcb48193954f03e86acb (lines 92–99); relocation does not retire them.

- Deck watchdog: 20s/15 zero-progress receipts per pinned task/goal (retain goal history between jobs). Publish detection before awaiting retirement. Scoped registered publisher blocks only validated task IDs with revision CAS (never a global goal pause) and must await orchestrator producer retirement; chat.cancel/mc.stop alone are not retirement. Prepared registry/config stays unchanged; unfinished Factory rows precede terminal turnover in bounded projections. Tests `test/watchdog*.test.mjs`.

- Terminal adapter `timed_out` partial mutations and `unknown` outcomes break stale zero streaks; repeated deadline failures without mutation evidence count as zero progress. Standalone task inactive transitions reset the window immediately, while unacknowledged retirement remains retryable.
- Receipt correlation uses the read-only Factory point lookup, not the 1s bounded UI projection: new/terminal jobs can still contribute goal progress. Lookup failures invalidate stale zero streaks; never turn missing evidence into a pause.
- Include local terminal failures and controller terminal receipts. Controller `placed`/`removed` confirm mutations; `skipped`/`cells_done` do not. Unknown completions break stale zero streaks; running admissions alone never create one.
- Deck progress: `sidecar.mjs` counts confirmed mutations, not ACKs; regression `test/progress.test.mjs`. UI/drawer separate.
- Deck UI: `examples/aide-command-deck/README.md#ui-module-ownership`; self-contained HTML/IDs/ARIA/shared state; `ui-*.mjs`; deck tests.
- `activity.mjs`: public text/tool names only (8 events); window-scoped builder counts, explicit byte truncation, unknown slow-loop counts. Pair Controller/relay; retain identical consecutive tool starts. Test: `node --test examples/aide-command-deck/test/{activity,ui}.test.mjs`.
- Deck: `connector/paper/command-deck.md`; tests `examples/aide-command-deck/test/`; `AIDE2_HARNESS_V4`, Node24.12+. Pin thread/body/owner; intercept RPC before bridge, no shadow hello/turn lock. Recorded Pi≠world.
- Voice: deck README; server-only keys, pinned chat, opt-in replies, no replay. Fence response-ID cancel/late audio/permission; close tracks/context. Mic mute sets audio-track `enabled` even after late permission; independent of TTS/jobs. Pip filter gates completed turns (ignored IDs stay consumed), not acoustic privacy. `outcome.mjs` inner status owns stream/boot code/note chips; RPC/follow observations≠completion.
