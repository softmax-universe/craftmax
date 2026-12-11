# Current-main D1b requalification after claim-radius integration

Required invariant: retain six genuine public CLI executions on the assembled current executable source, complete source identities, unchanged story assertions and immutable historical output. A hash-only refresh is not qualification.

Main source checkpoint: `731a78156b8a2f3069a63e791e312f65012f1e1d` (#203). Its changes to `HelperBodies.java`, `HelperCommand.java` and adapter `config.yml` invalidate the previous current-source capture. No adapter, protocol, product host, story or acceptance threshold is changed by this repair.

An owned loopback Paper 1.21.8-60 fixture used ports 29765/29775/29780, explicit claim-radius 8 for the fixed-claim scenes, survival helper policy and `CRAFTMAX_FILL_AREA=true`. The adapter was freshly built with `./gradlew --no-daemon --max-workers=2 jar -x test`. Built and deployed jar SHA256 matched: `ab254528fab0a77948d8177a42ab813a95824e8f3e7168c212e2faf421690ca8`.

A temporary capture script executed these commands serially using `spawnSync`, with a 390-second per-child bound. It retained actual stdout/stderr/exit/error and the complete 703-path source SHA256 manifest, verified unchanged before and after each execution. All six exited 0 with empty stderr and passed `checkStoryExecution` with the original wire/owner/server assertions.

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

Fresh raw capture was copied byte-for-byte to `d1b-product-stories.jsonl`; SHA256: `0431d3cb9359804ed246f831de3c5860088df35f1acf094a48ee59aba782098c`.

Previous canonical bytes remain intact in `d1b-a6c6ba91-product-stories.jsonl`; SHA256: `de430058bb4375281079861969f028dedb30211f0a7373c3f004b89bcc65ca7b`. The existing historical verification mechanism now checks those six rows against full Git source identity `a6c6ba91c037fda38796a9ca2b89644d1f782d79`, the parent of #203. Earlier historical evidence is untouched. The exact-current-source test and its manifest, both-class, view and roof-rate requirements are unchanged.

Owned Paper was stopped after capture; all three dedicated ports were verified closed. Credentials stayed outside Git. These are real disposable scripted product-path executions, not live-model, production or whole-corpus acceptance. Independent exact-head review, repository acceptance and required CI remain mandatory before landing.
