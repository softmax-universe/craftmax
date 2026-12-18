# PR707 flight NO_PATH: current-source D1b requalification

PR #707 changes `adapter/src/main/java/com/softmax/craftmax/adapter/core/TaskRunner.java`
(return no_path promptly on FlightStepper NO_PATH), which is in the D1b source
manifest. The current-source D1b evidence test correctly rejected main's prior
rows (`evals-unit` failure).

Required invariant: canonical D1b rows must contain real successful public CLI
outputs bound to the complete current source manifest; never refresh hashes alone
or relabel historical executions.

The adapter was built from the integrated tree (main d50f36b70 plus PR707) with
`./gradlew jar`, then these commands ran serially against an owned disposable
loopback Paper 26.4 server with `CRAFTMAX_FILL_AREA=true`:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six exited 0 with empty stderr. Elapsed ms in order: 163751, 159991, 12554,
12295, 2721, 2293. The complete source manifest was hashed before execution and
verified unchanged after every invocation. Main's previous rows remain in Git at
`c0e6ad7bc:docs/evidence/reply-filter/d1b-product-stories.jsonl` and are retained
by a historical exact-source test entry. No assertion, threshold or safety gate
changed. This is scripted native product-story qualification, not live-model or
production acceptance.
