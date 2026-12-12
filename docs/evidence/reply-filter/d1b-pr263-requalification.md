# PR263 current-source D1b capture and unqualified interaction checkpoint

Required invariant: retain six actual public CLI executions and their complete current-source identities; never refresh hashes without execution or waive Paper safety. The preceding capture remains unchanged in Git at `b551000e84966ace184b6f4c5cba9c962b7b1643:docs/evidence/reply-filter/d1b-product-stories.jsonl`.

Six fresh commands ran sequentially on owned loopback Paper 1.21.8-60, ports 29365/29375/29380, default survival policy and `CRAFTMAX_FILL_AREA=true`:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six exited 0 with empty stderr, passed `checkStoryExecution`, and retained actual stdout plus the same complete 725-file source manifest, checked before and after each command. Elapsed seconds in the order above: 164.381, 169.806, 13.205, 12.593, 2.270, 2.406. The unchanged exact-source D1b regression passed 1/1. This is scripted product-path evidence, not live-model or production acceptance. The Paper server was stopped and all three ports were closed.

Interaction checkpoint is NOT qualified for landing. Java tests passed 1052/1052, schema tests 485/485, doctor passed 154 checks, and the original repaired Paper counterexamples passed 1/1 before adding a stronger regression. Native physics now observes intermediate RCON removal before an identical replacement, comparator/repeater pulses reject before mutation, and the candidate observer guard cancels synchronous priming/ignition. However, a delayed repeater escapes the synchronous guard: observer at (2,78,0) facing east, repeater at (1,78,0) facing east with delay=4, TNT at (0,78,0). After settling placement, ignite returns done; 1200ms later the TNT block is gone and a primed TNT entity exists. The preserved assertion in `connector/paper/interact.test.mjs` fails for that exact case. No safety guarantee, timeout, threshold or review requirement was weakened.

Final exact-head independent review and real CI remain mandatory. The configured subscription Codex CLI exhausted its usage during the candidate repair; no final approval exists and no paid fallback was requested. Do not land this checkpoint or interpret the passing D1b/Java results as safe observer acceptance.
