# Bot Audit wiring status

This work is partial, not product acceptance. The pinned Coglet revision is
`9f4495f97588b57a5c3456413504f1a56164f7a6`.

Available wiring in this branch:

- The process-local concierge enables the upstream 1500ms hedge and returns
  timer requests. `concierge_timer` forwards a caller-delivered timer; it does
  not schedule one or dispatch inference by itself.
- `concierge_barge_in` and `concierge_stop` forward distinct upstream generation
  events. These are not connected to audio capture or a physical body Stop.
- The Face profile enables upstream room policy for Pip, excluding Dot as a
  human. Trusted local callers can submit presence and human-turn events.
  A live Minecraft presence producer is not installed by this change.
- Native tests exercise upstream hedge/reply fencing and dual cancellation.
  `python3 examples/coglet-companion/bot_audit_smoke.py` exercises the actual
  embedded Face guest's empty-room sleep and slash-command blocking.

Required invariant: generic agent policy remains in Coglet, not a second
CraftMax engine. Do not describe exposed event entry points as end-to-end
voice, scheduling or model-provider integration.

## Missing prerequisite

Card `t_47a56078e2134ef2` was retargeted to
`softmax-universe/cocraft-coworld-factory` PR #39, commit `4b1abb87`, rather
than shipping a Coglet sinceSeq interrupt primitive. The pinned Coglet
`coglets/fast-loop/src/routing_inbox.rs:20-28` admits recorded inbox indexes
and calls `read_rows` with offsets/indexes; `:56-57` requires contiguous
recorded rows. No sinceSeq interrupt feed contract exists at that pin.

The owning session must resolve that cross-repository scope mismatch before
this card can honestly claim all requested primitives are wired. Existing
OutcomeTracker, live-state TaskBoard and watchdog behavior must be wired via
actual world/turn events, not duplicated here or represented by unused helpers.

Suggested mechanism: establish the intended upstream interrupt feed contract,
then connect the real product/daemon event producers and test their paths.
This document is not an alternate acceptance checklist or a waiver.
