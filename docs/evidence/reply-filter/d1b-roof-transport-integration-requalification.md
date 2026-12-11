# D1b roof and transport integration requalification

Required invariant: retain six real public CLI executions on the full current source manifest, preserving historical executions and original identities. A hash-only refresh is not qualification.

PR #308 integrated main `9466eef8` (adapter transport/auth/tracing) in `0a2b0aa9`. The only census conflict was the `connector/aide2.mjs` AST identity; main entries and the owned continuation module remain intact. The merged aide2 diff against main contains only continuation guidance. The changed `TokenFile.java` invalidates the previous execution manifest. The former canonical capture is preserved byte-for-byte as `d1b-6df1b240-product-stories.jsonl`, with a historical test binding its full original source identity to `6df1b2401008e413a192c9debedab935a2283770`.

Suggested mechanism used: a freshly built adapter on owned disposable loopback Paper 1.21.8-60, ports 32865/32875/32880, claim radius 8, survival policy, default minor class (each story sets/verifies its authenticated class), and `CRAFTMAX_FILL_AREA=true`. Built/deployed jar SHA256: `f3a9385eceb8ca9d66258e772f65dad11e2e51189a74983a08b31c5ea2c768b9`. Linux x64, Node 22.23.5.

All six real public CLIs ran sequentially, bounded to 390 seconds each:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All returned exit 0, empty stderr and passed unchanged `checkStoryExecution`; all 709 source hashes were checked before/after every execution. First execution started 2026-12-11 04:20:10 UTC. Canonical SHA256: `9a45246c8a61560a277d75a7328cf2e150b5573ed411a0a25b0d6442ee8df998`.

Roof throughput with actual 150ms added RTT:

| Class | Required blocks/min (gate 120) | Optional blocks/min (gate 150) |
| --- | ---: | ---: |
| minor | 143.67214990695257 | 224.09805428292995 |
| adult | 144.9465716922746 | 224.14379334374723 |

The initial invocation failed before any story execution because minds dependencies were missing; it is not counted. Dependencies were installed, and a fresh owned world was used for all six successful executions. Its failed output remains in worker scratch. The successful owned server stopped and all three ports were verified closed; no credentials entered Git.

Verification: D1b 23/23, continuation contracts 5/5, selected exact census/fixture/mutation tests 6/6, transport/auth integration 9/9, core JUnit 36/36, Fabric RoofClearTest 4/4, doctor with probes/quiz 161 checks. Fabric uses Java 25 and checksum-verified Gradle 9.9.4; the repository Paper wrapper is not compatible with Java 25.

These are scripted Paper product-path executions, controlled Fabric native-port fixtures and guidance contracts, not live Fabric roof acceptance, live-model behavior or whole-corpus acceptance. Exact-head cold review and hosted CI remain required before landing; no validator or gate was weakened.
