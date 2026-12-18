# Issue 1116: fresh-request acknowledgement

## Retained observation

Read-only dashboard: `http://100.93.192.73:8790/api/runs/2026-12-18T14-14-02.203Z`.
CraftMax `4a603592795f4fec99eb2cd42c8455b5791cf31b`, train
`326f0bd0e88c8fbeb9f86bff11491087b23a6fea`, adaptive / flat, L0:come-here.

The report gives first reply 8142 ms and first action 4707 ms. Condensed events:

| seq | Unix ms | observation |
| --- | --- | --- |
| 17 | 1797603263093 | prompt: come here |
| 18 | 1797603263530 | chat admission (not a user-visible reply) |
| 60 | 1797603267800 | mc.goto dispatched |
| 70 | 1797603268735 | done / arrived |
| 96–97 | 1797603271238 | latency-budget failure |

Movement dispatched and arrived before the reported first reply. The dashboard
omits raw model/deck noise; this does not establish individual Fast/Slow model
latency or prove that Fast returned null in this particular turn. Attempts to
read the training host over SSH failed public-key authentication. No credentials,
server policy, process or independent gate was changed.

## Source-level defect and focused repair

The Fast concierge instruction explicitly made acknowledgement optional for *all*
plan requests. Thus a fresh request could legitimately receive no early reply and
wait for Slow or completion. The preceding #1105 repair permits Slow to speak
after a silent Fast handoff; it does not require an early Fast acknowledgement.

For a fresh plan request, the prompt now requires brief nonempty intent speech,
with a come-here example. Quick follow-ups/confirmations may still be silent;
stop, answer and clarify routes, model source/correlation validation, malformed
fallback and receipt-authorized completion remain unchanged. This is a Minecraft
product prompt change, not a deterministic intent router or fabricated progress.

A missing STEER_REPLACE import in the existing concurrent module prevented the
base product crate from compiling. The single import restores its existing
steering branch without changing steering behavior.

## Verification and limits

`cargo test --manifest-path coglets/minecraft-product/Cargo.toml --test concierge
fresh_come_here_requires_fast_ack_before_slow_and_body` fails on the old prompt
(after restoring the missing import), then passes with this repair. The regression
checks the generated prompt and an authored Fast response: speech before any body
action, Slow acknowledgement context, and duplicate-result idempotence. The full
product crate suite also passes.

These are prompt-contract and MemoryHost handoff tests, not live-model latency or
Fabric world proof. Historical root-cause attribution and sustained wall-clock
improvement remain unverified without raw same-turn model events and a live rerun.
Latency thresholds and independent world gates are deliberately unchanged.
