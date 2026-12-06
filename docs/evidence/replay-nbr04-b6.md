# US-NBR-04 lossless product replay — Part of #74

## Binding and bounded verdict

US-NBR-04 now admits `--replay-tape` through its existing actual product
OwnerRepliesMindHost observer and the fixed `product-owner-replies` binding.
This is the same move-block host/binding as US-OWN-02, not helper-core or a
script surrogate. Capture checks every detached normalized event and complete
returned action/memory output before commit/effects. No reducer, fixture
assertion, deadline, model recording, text gate or other unsupported binding
was changed.

The current census is 27 executable = 17 supported mind + 4 supported script
+ 6 unsupported hosts; 48 manual deferrals remain non-execution. Remaining:
US-OWN-11, US-OWN-15, US-OWN-17, US-OWN-18, US-OWN-19, US-OWN-22.
The historical [aggregate report](replay-aggregate-b6.md) is preserved unchanged.
This leaf did NOT run the full aggregate or close every-story/world acceptance.
Frozen prerequisite `db9c8d37ecaaca8723448f0f588d7b36b9af7114` is an ancestor.

## Actual owned Paper qualification

Both selected commands ran against owned disposable Paper 1.21.8, with isolated
state and loopback ports 29165/29175/29180, on 2026-12-06:

```
node evals/stories/run.mjs --id US-NBR-04 --data-class minor --replay-tape NEW_PRIVATE_PATH
node evals/stories/run.mjs --id US-NBR-04 --data-class adult --replay-tape ANOTHER_PRIVATE_PATH
```

Both exited 0, status passed, all three independent wire/owner/server assertions
passing. The unchanged story verified all three injection surfaces; no effects
before authenticated owner input; no environmental markers in the model prompt;
one recorded grounding call; two exact private shown replies; four expected
physical actions; matching actual audit receipts; the exact moved block,
surrounding world, empty hand and no drops. No live model/provider was selected.

| Class | Actual normalized inputs | Recorded reply inputs | Actual receipt inputs | Guarded replay |
| --- | ---: | ---: | ---: | --- |
| minor | 14 | 1 | 6 | passed, 14 steps |
| adult | 15 | 1 | 6 | passed, 15 steps |

The remaining inputs were one owner instruction and six/seven real helper-state
observations. Timing-dependent counts were not synthesized or trimmed.

After qualification, `demo/server.sh down` stopped the owned Paper PID. Status
reported Paper stopped and all three ports closed. Independent Python socket
`connect_ex` checks required all three CLOSED before replay. Each story's EXACT
saved individually shell-quoted command then ran from `/`, with
`NODE_OPTIONS=--require=ABSOLUTE_CHECKOUT/minds/test-support/no-network.cjs`.
Both exited 0 and returned `{"status":"passed","steps":14}` / `15`, with no
stderr and zero divergence. Replay dispatched no adapter action or model call.

Tapes were independently checked 0600 under a 0700 directory outside Git.
Lossless inputs, body identifiers and exact machine-specific commands remain
private local evidence, never repository/PR/CI artifacts. A matching diagnostic
prefix alone would not establish a successful physical story; both captures
above came from successful unchanged three-view executions. This is not world
restoration or independent replayed final-world proof.

## Regression evidence custody

The admission-list edit invalidated D1's current-source evidence fence. The
repository's actual `node evals/stories/d1-evidence.mjs` was rerun serially on
owned Paper: all 14 exact public CLI executions (seven existing IDs, both
classes) exited 0. The committed D1 evidence contains real new outputs and
current source hashes, not a hash-only refresh. This requalification enables no
other replay bindings and is not the aggregate replay campaign.

The initial full driver run failed only its reviewed AST snapshot fence. The
snapshot update changes exactly two fixture-only module signatures
(`evals/replay/story-census.mjs`, `evals/stories/product-instruction.mjs`), with
unchanged classifications, call counts, send sites, imports and top-level order.
The initial full evals run failed only D1's stale source hash; neither failed
run is counted as a passing gate. Final complete reruns are required.
