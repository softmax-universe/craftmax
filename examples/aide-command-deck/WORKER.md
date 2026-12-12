# Deck watchdog implementation notes

Required invariants for `watchdog*.mjs`, `native-deck.mjs` (`watchTurn`) and `sidecar.mjs` projection. Tests: `node --test examples/aide-command-deck/test/{watchdog*,native-watchdog}.test.mjs`.

- 20s / 15 zero-progress receipts per pinned task or goal. Goal windows retain history across sequential producers; a sibling with progress needs 15 trailing zeros of its own.
- Publish `watchdog.stall` (paused:false) before awaiting retirement; `paused:true` only after acknowledged retirement. `chat.cancel`/`mc.stop` alone are not retirement; fail closed on refusal and retry scoped.
- Native turns: `native-deck.mjs` binds one watchdog per admitted turn, inspects on every `action.result`, and Stops with the owner's `stop_epoch` through `NativeProduct.pause`; a refused Stop closes the product so the producer stays fenced.
- Registered control coglet (`watchdog-control-coglet.mjs`, publisher path only) blocks validated task IDs with revision CAS; never a global goal pause or global Controller shutdown. Typed build/clear jobs are retired by exact job ID (`stopJob`).
- Terminal `timed_out` partial mutations and `unknown` outcomes break stale zero streaks; lookup failures invalidate zero streaks. Missing evidence never pauses.
- Clear progress counts `cells_done`; controller counters use high-water marks; observation ops never count.
- Scope note: the native launcher has no `CreativeBuilds`/`AreaClears` bridge, so `watchdog-control*.mjs` typed-job retirement is library-level (tested via `stopJob`) until a native launcher wires those controllers; native turns are covered by `native-deck.mjs` `watchTurn`.
- A successor turn clears every prior stall for its body, paused or not.
- Scope note: a watchdog Stop is an ordinary safety Stop. If the adapter refuses it, Connector's existing fail-closed `safety-stop-refused` transport retirement applies exactly as for an owner Stop; the watchdog adds no softer path (a refused Stop is not physical quiescence).
- Known limits (by design, per the 15-consecutive-zero spec): a position change counts as progress, so A-B-A oscillation is not detected; the streak is goal-level, so sibling-producer progress resets it; native turns are standalone tasks, so evidence does not span turn boundaries.
