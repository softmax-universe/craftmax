# D1b current-source requalification for client-adapter block evidence

Required invariant: six actual public story CLI executions retain unmodified
stdout/stderr/exit and a complete source manifest; old executions are not rehashed.

PR #511 changes `driver/src/protocol.d.ts` and `spec/v0.1/events/mc.state.json`,
so its prior canonical capture failed the current-source assertion. The prior
Fabric-flight capture remains byte-for-byte in Git at
`f3ccd9b3:docs/evidence/reply-filter/d1b-product-stories.jsonl` and is checked as
historical evidence by `evals/test/d1b-product-evidence.test.mjs`.

On executable tree `7f39b067` (main `1e5176ff` integrated), a freshly built adapter
ran on isolated owned Paper 26.4 / ViaProxy 3.5.0, loopback ports
28665/28666/28675/28680, with fill-area enabled. No live model was used.
`d1b-pr511-capture.mjs` serially ran the unchanged public commands:

    node evals/stories/run.mjs --id <US-OWN-05|US-OWN-07|US-OWN-20> --data-class <minor|adult>

All six exited 0 with empty stderr and passed `checkStoryExecution`. The complete
790-file source snapshot was equal before and after each process. Wall seconds
(minor / adult): US-OWN-05 169.536 / 165.748; US-OWN-07 14.669 / 12.876;
US-OWN-20 2.628 / 2.497. Actual rows were promoted unchanged to
`d1b-product-stories.jsonl`; the source manifest was not edited after capture.
Paper and the owner bridge were stopped after capture, with all four ports closed.

This is disposable reference Paper evidence for these three product stories,
not physical client-adapter qualification, full product readiness, or launch proof.
