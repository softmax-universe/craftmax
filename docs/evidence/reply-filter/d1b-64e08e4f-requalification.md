# Current-main D1b requalification after survival-breaking, class, combat and gate/portal integration

Required invariant: retain six genuine public CLI executions on the assembled current executable source, complete source identities, unchanged story assertions and immutable historical output. A hash-only refresh is not qualification.

Main source checkpoint: `64e08e4f8fffe6f1c9ad91aeed4b79b936d30b91` (#288). Since the previous capture, #274, #276, #280, #189, #277, #282 and #278 changed sixteen manifest paths under `adapter/src/main` (new `core/BreakTime.java`, `paper/HelperCombat.java`, `paper/HelperInteractions.java`, `paper/PlayerClasses.java`, `paper/SurvivalBreak.java` among them, plus adapter `config.yml`), which invalidated the previous current-source capture. No adapter, protocol, product host, story or acceptance threshold is changed by this repair.

An owned loopback Paper 1.21.8-60 fixture was started with `demo/server.sh up` on ports 29765/29775/29780, with explicit claim-radius 8 for the fixed-claim scenes, survival helper policy (`creative-helper: false`), `default-class: minor` (the fixture default; each story sets the authenticated class itself with `helper class Owner <class>` and asserts it on the wire) and `CRAFTMAX_FILL_AREA=true`. The adapter was freshly built with `./gradlew --no-daemon --max-workers=2 jar -x test` on the pinned Temurin 21 from `demo/jdk.sh`. Built and deployed jar SHA256 matched: `691b3c9057162a2c8278d9b521d28c5f786a512b0af3848f08b5cc72ef34c2f1`.

A temporary capture script executed these commands serially using `spawnSync`, with a 390-second per-child bound, on a clean tracked tree. It retained actual stdout/stderr/exit/error and the complete 709-path source SHA256 manifest, verified unchanged before and after each execution. All six exited 0 with empty stderr and passed `checkStoryExecution` with the original wire/owner/server assertions.

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

Roof blocks/min with the real 150 ms injected RTT:

| Class | Required | Optional |
| --- | ---: | ---: |
| minor | 145.96422517959996 | 223.36308849205352 |
| adult | 146.79160711360015 | 225.4238133236097 |

Fresh raw capture was copied byte-for-byte to `d1b-product-stories.jsonl`; SHA256: `e22b241cefdec2f0135063b21dd02809c818f5aab44ce852e36be3bed8aaccc5`.

Previous canonical bytes remain intact in `d1b-731a7815-product-stories.jsonl`; SHA256: `0431d3cb9359804ed246f831de3c5860088df35f1acf094a48ee59aba782098c`. The existing historical verification mechanism now checks those six rows against full Git source identity `731a78156b8a2f3069a63e791e312f65012f1e1d`, the checkpoint they were captured on. Earlier historical evidence is untouched. The exact-current-source test and its manifest, both-class, view and roof-rate requirements are unchanged.

Owned Paper was stopped after capture; all three dedicated ports were verified closed and the fixture state, including its generated credentials, was deleted. Credentials stayed outside Git. The capture host was macOS arm64 with Node 26.5.0. These are real disposable scripted product-path executions, not live-model, production or whole-corpus acceptance. Independent exact-head review, repository acceptance and required CI remain mandatory before landing.
