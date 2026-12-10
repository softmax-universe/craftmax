# PR255 current-source D1b requalification

Required invariant: six actual public CLI executions, complete current-source identities, original story assertions and historical output preserved. No hash-only refresh or acceptance waiver.

Source checkpoint: `979cac66` (PR255 integrated with main `2ea01743`). An owned loopback Paper 1.21.8-60 fixture used ports 29765/29775/29780, default survival policy and CRAFTMAX_FILL_AREA=true. The unchanged adapter was built with `./gradlew --no-daemon --max-workers=2 jar -x test`; no adapter/spec/SDK source changed in this PR.

A temporary capture script ran each command below via spawnSync with a 240-second bound, retained actual stdout/stderr/exit, checked the complete 703-file manifest before and after every child, and invoked checkStoryExecution before publishing the six records. All six exited 0, stderr was empty, and every story retained wire/owner/server views and its original pass assertions.

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

Current evidence: `d1b-product-stories.jsonl`, SHA256 `8d400f3893d8337b41261c5d714279e967c48df377d807a711cd898b387c8955`.
Previous bytes: `d1b-before-979cac66-product-stories.jsonl`, SHA256 `5709687e737373a1aef08e5d89671e1923925dc1949fb0b2ac540f2d00a58fe8`.

The unchanged current-source D1b test passed (1/1). Full local historical D1b execution hit a 90-second bound; no full historical-suite pass is claimed. Full census passed 46/46; merged profile/World-Memory/FSF focused tests passed 89/89; connector suite reported 501 tests, 490 passes, zero failures (remaining tests skipped). Repopt doctor passed 150 checks after note compression. These are disposable scripted Paper and offline tests, not live-model/production acceptance. Required exact-head CI remains mandatory.

The owned Paper was stopped after capture; all three ports were verified closed. Credentials remain outside the repository and are removed after cleanup. Prior captures remain immutable historical evidence.
