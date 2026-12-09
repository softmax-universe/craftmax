# D1b requalification after native Paper recipe support

Required invariant: retain actual executions of the public OWN05/07/20 CLI for
both authenticated classes, with the complete unchanged current-source manifest.
Never refresh source hashes on retained outputs or weaken exact-source assertions.

Main 736a6588430d9eaed60f8208f0f3f6112c60cc00 (PR119) added native recipe
work and changed adapter/spec sources after PR138's physical requalification.
The unchanged D1b test consequently failed at its complete-manifest assertion
(evals/test/d1b-product-evidence.test.mjs:66). The offline mc_recipe feature
changes no paths in that manifest. Previous six outputs remain unchanged in Git
at 736a6588430d9eaed60f8208f0f3f6112c60cc00:docs/evidence/reply-filter/d1b-product-stories.jsonl.

Suggested mechanism used: built adapter tests/jar/protectionFixtureJar with
Java21; started a fresh owned disposable loopback Paper1.21.8 server with isolated
state and ports34665/34675/34680 and CRAFTMAX_FILL_AREA=true. Ran serially:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six processes exited0 with empty stderr, one passed story and zero
failures/skips each. The JSONL contains their actual stdout, not synthesized
results. The complete637-path SHA256 manifest was taken before execution and
verified unchanged after every command. Source was at integrated head12d0d45d;
the concurrent merge of prose-only PR151 changed no captured source paths.
No executable source, thresholds, story expectations or assertions were changed
for this recapture, and no live inference was selected.

Roof200 blocks/min at150ms added RTT:

| Class | Required (floor120) | Optional (floor150) |
| --- | ---: | ---: |
| minor | 144.7414690020008 | 195.99707486667847 |
| adult | 144.19176685347833 | 196.33155187071083 |

Both modes/classes passed the existing exact-world/material/private-receipt
assertions; OWN07/20 likewise passed their existing owner-transfer assertions.
The owned server was stopped after capture. The five unchanged D1b tests pass.
This proves the named disposable reference stories only, not native recipe
execution, creative-orientation, production deployment or launch-scale behavior.
