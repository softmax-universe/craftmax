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

### Proposed scope correction (not yet authorized)

The prerequisite's completion metadata explicitly says "no Coglet runtime
contract changes". Its repository retargeting was authorized by automated
comment 100263, not by a new Coglet implementation. Rechecking upstream main
`9c5c08929a0031dd0e3c7120837857c35c83e790` finds no `sinceSeq`, `since_seq`, or
`wait_for_task_or_interrupt` Rust API; both inbox files above are unchanged
from the CraftMax pin. Updating the pin alone cannot resolve this mismatch.

Required invariant: preserve lossless event delivery and urgent interruption
without installing a second generic engine or silently dropping acceptance.

Suggested mechanism for the owning session: revise item 3's "lossless sinceSeq
interrupt cursor" to "use Coglet's existing append-only indexed inbox and prove
that real CraftMax interrupt events survive delayed/coalesced wakes and restart
without skipping unacknowledged rows". This uses the existing native contract
rather than importing Coworld HTTP semantics. Keep every other requirement,
including real producers, unchanged. A focused integration test must establish
those semantics; this wording is not a claim that the current WIP does so.

If literal sinceSeq/task-wait semantics are required instead, the Coglet owner
must first define and ship the missing native contract. That is cross-repository
runtime design, not a thin CraftMax wiring change. Do not add a disconnected
cursor helper, retarget this CraftMax card to Coworld, or open a partial PR under
the original all-primitives acceptance. Resume only after the owning session
records which contract item 3 means.

## Bounded verification

At WIP source commit `1464030b56d1c27629aae9f3861e2578bf635a68`:

- `bash examples/coglet-companion/build.sh --release`: exit 0, rebuilding all
  pinned embedded guests and the native companion.
- Pinned-toolchain release `cargo test --locked --release -p
  craftmax-coglet-companion --bin craftmax-coglet-companion flight::tests --
  --nocapture`: exit 0, 7 passed, 0 failed (17 filtered out). Includes
  1500ms hedge boundary, first valid reply winning, barge-in/body preservation,
  stop-generation fencing, and cancellation command admission/stale reply tests.
- `python3 examples/coglet-companion/bot_audit_smoke.py`: exit 0, actual embedded
  Face empty-room sleep, nearby-human wake, and slash-command blocking.

These are local bounded tests, not CI, live Minecraft, acoustic, provider, or
full Bot Audit completion evidence.

### Bounded retry verification

A later bounded pass added `stale_cancel_and_timer_cannot_interrupt_a_new_turn`
to the actual `flight.rs` tests. It closes an old turn, admits a new one, and
checks that delayed barge-in, Stop and hedge timer commands from the old turn
are refused without changing the new turn's pending authority or session files.

All eight `flight::tests` passed with Rust 1.100.0 in a temporary native Cargo
harness that imports the actual `flight.rs` via `#[path]`. Its dependencies use
the exact pinned Coglet source; `coglet-runtime` enables only `trace-store`,
with default features disabled. This avoids unavailable host CMake/pkg-config
for unrelated native engines. It is module-level execution, NOT a new full
companion build, guest smoke run, locked workspace test or CI result.

The dependency inspection still fails to identify a literal native sinceSeq
API on upstream main `70209f5a781c2dbcba744147a699ca30ddec3962`:
repository-wide Rust search for `sinceSeq|since_seq|wait_for_task_or_interrupt`
returns no matches, and `git diff --exit-code` from the pin to that main SHA
passes for both `sdk/fast-loop/src/inbox.rs` and
`coglets/fast-loop/src/routing_inbox.rs`. No scope correction is applied by
this test, and the existing no-partial-PR restriction remains in force.
