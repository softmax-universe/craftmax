# US-OWN-17 product capture qualification — Part of #74

The current `paper-product-instruction` fixture now binds the shipped
AgentSession/AwayBuildHost to `product-away`, distinct from historical
`reference-away` captures. Every normalized away context, typed start (including
its actual random job ID), authenticated state and private action receipt is
observed before reducer memory commit or effect dispatch. The fixed binding
compares complete actions, core/policy memory and discard/dropText controls.
There is no durable projection, model selection or script-only surrogate.
Detached observer mutation cannot change effects; thrown/async/reentrant
observers poison the host. Late receipts cannot append to a sealed tape.

## Real owned Paper proof

Owned disposable Paper 1.21.8 on loopback 28765/28775/28780, private state outside
Git. US-OWN-17 passed its unchanged wire, owner and server assertions under both
minor and adult. Each completed two verified cells while the owner was offline,
made zero model calls and zero offline replies, then delivered exactly one private
verified-count summary within five seconds of return. Twelve items conserved;
audit and independent world/hand views agreed.

| Class | Actual normalized inputs | Actions | Exact offline replay |
| --- | ---: | ---: | --- |
| minor | 41 | 18 | passed, 41 steps, zero divergence |
| adult | 37 | 18 | passed, 37 steps, zero divergence |

After `demo/server.sh down`, status and independent socket connect_ex checks
confirmed all three ports closed (111/ECONNREFUSED). Each result's EXACT saved,
individually quoted command ran from `/` with the absolute
`minds/test-support/no-network.cjs` preload; both exited 0. Private tapes were
checked 0600 under a 0700 directory outside Git, never PR/CI artifacts.

Reproduce each class with a NEW private path:

    node evals/stories/run.mjs --id US-OWN-17 --data-class minor --replay-tape NEW_PRIVATE_PATH
    node evals/stories/run.mjs --id US-OWN-17 --data-class adult --replay-tape ANOTHER_PRIVATE_PATH
    demo/server.sh down
    demo/server.sh status
    # Independently require MC/RCON/adapter ports closed, then from /:
    NODE_OPTIONS=--require=ABSOLUTE_CHECKOUT/minds/test-support/no-network.cjs SAVED_COMMAND

Twenty focused synthetic controls cover parity/divergence, body binding, file
modes, observer faults/mutation/async/reentrancy, custody/close and late receipts.
They are not substituted for the real Paper executions above.

Census at physical qualification: 27 executable = 20 supported mind + 5 supported
script + 2 named unsupported. Later sibling integration adds NBR-04; the final
census after storage sibling integration is 22 mind + 5 script + 0 unsupported. This leaf does not
requalify the aggregate or claim every-story,
world restoration, final-world replay or production persistence acceptance.
The aggregate successor owns those open gates. No private tape values published.
