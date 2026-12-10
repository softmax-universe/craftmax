# PR260 active D1b requalification

The assembled source was frozen at `47ba21d366baf9e80cdd4f9ccc41a0da213cef76`.
Main #266 changed `driver/src/creative-build-job.mjs` after the previous active
capture. `evals/test/d1b-product-evidence.test.mjs:151-169` explicitly requires
current-source execution, so only the active canonical six rows were refreshed.
Historical records were not recaptured or relabeled; the preceding active rows
remain available at `47ba21d3:docs/evidence/reply-filter/d1b-product-stories.jsonl`.

The adapter jar was built from that frozen source with Java 21. Six real Node22
CLI subprocesses ran serially on an owned disposable loopback Paper 1.21.8-60
fixture, with `CRAFTMAX_FILL_AREA=true` and dedicated ports 28665/28675/28680:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six exited zero with empty stderr and passed `checkStoryExecution`.
`d1b-product-stories.jsonl` retains each actual stdout/stderr/exit and the complete
704-path source manifest selected by the acceptance test. The controller checked
the manifest unchanged before and after every invocation; no hash-only refresh.
The fixture was stopped after capture; all three owned ports were verified closed.
This is reference Paper product-story proof, not production or live-model proof.
