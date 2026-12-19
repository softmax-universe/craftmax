# Issue 1109: Christmas-tree reply latency

## Observed evidence

Read-only train drilldown: `http://100.93.192.73:8790/api/runs/2026-12-18T13-48-14.576Z`.
Reported product revision: `f4c33d7df0ab40242440a3c3be029a0c1f00a3e2`.
The L1 Christmas-tree result reports first action at 4852 ms and first reply at
86714 ms, and fails `latency-budget`. Thus successful placement/query receipts
alone do not establish timely acknowledgement. No gate or deadline is relaxed.

The condensed drilldown omits raw deck/model events. It does not prove which
Fast response was returned on that historical turn, or distinguish all native
model delays. A fresh Fabric/model run has not been performed in this workspace.

## Reproduced product defect

A Fast `plan` response with `concierge_reply:null` stores `Some("")`. Slow's
prompt derives `concierge_acked` from `is_some()`, so it claims Fast already
spoke and explicitly suppresses a preamble despite no speech being emitted.
PR #1105 removes that sentinel, preserving Slow's existing Round-1 acknowledgement
instruction. PR #1098 overlaps this root cause; this card does not introduce a
third competing implementation.

`coglets/minecraft-product/tests/christmas_tree_ack.rs` supplies the affected
request shape and gaze coordinates, authors a silent Fast handoff, and asserts
that Slow retains acknowledgement eligibility. An authored Slow completion then
proves speech precedes the initial query and duplicate model results do not
repeat speech or dispatch. This is offline prompt-contract/order evidence, not
a measured live latency improvement or proof of historical causality.

## Red/green verification

Command: `cargo test --locked -p craftmax-minecraft-product --test christmas_tree_ack`.

- Original sentinel: fails at `concierge_acked` (`true`, expected `false`).
- With #1105's three-line sentinel removal: 1 passed, 0 failed.
- Current main additionally has an unrelated missing `STEER_REPLACE` import in
  `src/concurrent.rs:28`; the test runs used the one-line import repair already
  owned by PRs #1110/#1111. It must be landed upstream, not duplicated here.

Required invariant: land the shared product fix with exact-head green required
CI and independent review, then land this permanent regression coverage with
its own review/CI. Obtain same-run raw events or a fresh owned Fabric run before
claiming that the original live latency budget is now satisfied.
