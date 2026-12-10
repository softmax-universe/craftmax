# Owner observation allowance repair qualification

Required invariant: fresh owner observations preserve the last physical away-work action without bypassing any policy refusal. Both native ports now use non-consuming admission only for `mc.query {what:"owner"}`. Repeated queries returning null do not spend work; disabled/cold/elapsed/exhausted states still refuse. Native regressions exercise both runtime admission paths and the final remaining physical action.

Source `77cdef93b216ec66deed20788ee356bf7b2efd44`: full Paper Gradle test/jar succeeded (745 tests, zero failures/errors/skips); full Fabric check/jar succeeded (256 tests, zero failures/errors/skips), parsed from XML. Type generation/typecheck and doctor (149 checks) passed.

Six NEW real public CLI executions on the isolated loopback Paper fixture passed `checkStoryExecution`, each exit 0 with empty stderr and a stable complete 682-file source manifest. Their actual outputs are installed in `d1b-product-stories.jsonl`; the previous complete capture is retained unchanged at `d21b8b7a:docs/evidence/reply-filter/d1b-product-stories.jsonl`. No historical hash or roof threshold was refreshed.

- `node evals/stories/run.mjs --id US-OWN-05 --data-class minor`: 175850 ms.
- `node evals/stories/run.mjs --id US-OWN-05 --data-class adult`: 172704 ms.
- `node evals/stories/run.mjs --id US-OWN-07 --data-class minor`: 23257 ms.
- `node evals/stories/run.mjs --id US-OWN-07 --data-class adult`: 19409 ms.
- `node evals/stories/run.mjs --id US-OWN-20 --data-class minor`: 6886 ms.
- `node evals/stories/run.mjs --id US-OWN-20 --data-class adult`: 4997 ms.

Built and deployed plugin SHA256: `a7ff8e6f872541bfa02303df5c812ecf64f1338f973e853378af7225cf6b5189`. This measured story evidence is not live-model accuracy or the second-slice Deck acceptance. No live product model calls.
