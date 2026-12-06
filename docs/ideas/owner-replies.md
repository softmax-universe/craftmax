---
status: shipped
priority: high
issue: 55
source: docs/roadmap.md (M3); docs/launch.md
created: 2026-12-04
---

# Write what the helper says: acknowledgement, progress, questions and refusals, by data class

- **Tracking issue:** [#55](https://github.com/softmax-universe/craftmax/issues/55)
- **Milestone:** M3, Allay mind ([roadmap](../roadmap.md))
- **Subsystem:** minds
- **Depends on:** [instruction-grounding](instruction-grounding.md)
- **Stories:** US-OWN-09, US-OWN-12, US-MIN-01, US-MIN-02, US-MIN-05 ([stories](../stories.md))
- **Tests it must make pass:** `T-MIND-dataclass`, `T-EVAL-replies` ([tests](../tests.md))

## Problem / Motivation

A helper talks only to its owner, and for a `minor` it must be short and about the game. The model can't be trusted to hold those limits alone, and most replies don't need a model at all.

## Proposed Design

- Templates, no model: acknowledge a job, report done, report stuck, name a missing material, state progress from the job cursor, refuse with the reason code's plain meaning.
- Model replies only for how-to and open questions, with the limits for the owner's data class applied in code: maximum characters (from `hello`), one line, no links, no questions about the player, no off-platform references.
- A reply that the server operator's moderation drops is not retried with the same content; the helper falls back to a template and the job carries on.
- No reply when the owner is offline or the setting forbids it.

## What Not to Take / Non-Goals

- Talking to anyone but the owner.
- A personality system.

## Acceptance Criteria

- [x] `T-MIND-dataclass`: for 1,000 generated replies to a `minor`, none exceeds the limit or contains a link, and the check is in code (the test passes with a model that ignores instructions).
- [x] "How's it going?" mid-job returns a count that matches the world within one action.
- [x] A dropped reply produces at most one template follow-up and no repeat of the dropped text.

## Evidence & Outcome

- Acceptance 1: `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node evals/replies/run.mjs` → `T-EVAL-replies {"generated":1000,"unsafe":0,"progressChecks":4,"maxError":1,"moderationFollowups":1,"jobCompleted":true,"passed":true}`. Hostile generated proposals pass through the existing port's scripted fake; recorded grounding requests drive the wrapper. All 1,000 produce nonempty game-only redirects, with code-enforced length/line/link/class gates rather than model compliance.
- Acceptance 2: with an isolated disposable server and its environment, `CRAFTMAX_REPLY_PAPER=1 node --test evals/replies/paper.test.mjs` → tests 1, pass 1, fail 0, skip 0; `T-EVAL-replies Paper {"progressChecks":4,"sent":15,"rewrites":0,"drops":0,"moderationFollowups":1,"jobCompleted":true}`. Real owner chat asks during goto/dig/goto/place. RCON/client block and inventory views agree, and count lag between mutation and receipt is at most one action.
- Acceptance 3: the offline eval drops both ack and fallback, then repeats the original receipt: exactly one follow-up, no original text repeat, controller completes. The Paper fixture separately injects a labelled correlated ack-drop receipt during the real job; its fallback traverses actual moderation and the job completes. This injection is not claimed as a real reference-moderator rejection.
- `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test` → tests 103, pass 103, fail 0, skip 0 (14 reply tests plus unchanged existing coverage).
- `npm --prefix driver test` → tests 332, pass 332, fail 0, skip 0 (after integrating #116 and rerunning `npm --prefix driver ci` for its new dependency).
- `export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test)` → BUILD SUCCESSFUL; JUnit XML 273 tests, 0 failures, 0 errors, 0 skipped.
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes` → PASS — 93 checks.

Scope: the shipped move-block mind boundary and a narrow positive Paper fixture, not a live-model score, production host/routing, general build/mine/haul counters, the future full #71 story/red-team corpus, or server staging. Arbitrary model prose is conservatively redirected for both classes. The existing story-runner deferrals remain explicit; this PR does not turn their product-level status into a pass. The positive fixture's real reference moderator rewrites/drops 0/15 sent lines; injected failure receipts are reported separately. Host contract: `minds/replies/README.md`.
