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

## Current-main integration requalification

After integrating main `014ac326`, all six public CLI commands above were run again against an owned Paper 1.21.8-60 instance on loopback ports 33971/57183/44635 with CRAFTMAX_FILL_AREA=true. Each command exited 0 with empty stderr. The capture retained actual stdout, original assertions and a complete source SHA256 manifest, verified unchanged after all six executions. The unchanged D1b evidence test then passed 14/14, including exact-source identity and historical captures. This is scripted product-path acceptance, not live-model qualification.

Current evidence SHA256: `de430058bb4375281079861969f028dedb30211f0a7373c3f004b89bcc65ca7b`.
Immutable prior PR head capture: `d1b-before-a31b963f-product-stories.jsonl`, SHA256 `8d400f3893d8337b41261c5d714279e967c48df377d807a711cd898b387c8955`.
Immutable incoming main capture: `d1b-before-014ac326-product-stories.jsonl`, SHA256 `835a4da5ce8f0c9dda2d899bf448acde5fba3620597580c76184617a77ce695c`.

Additional checks: focused profile/build 37/37, census 46/46, fast regression gate 135 metrics, repopt doctor 153 checks. Independent source/census review found no behavior or fence blocker; its sole requested change was the genuine exact-source rerun above. Final-SHA cold review and exact-head required CI remain mandatory before landing.
