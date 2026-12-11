# D1b preflight source requalification

Six public story CLI executions were rerun on preflight implementation
`230c1bd44cd90b53aefe15a2f37c6476b63f9bf4`, integrated with main
`114fe6a266aef14a7da189b35d04ba96b3693b0d`. All 713 source-manifest
paths were hashed before execution and checked unchanged after every invocation.
No live inference or deployment was used; replies are recorded/scripted.

Commands, executed serially against one owned disposable Paper fixture:

- `node evals/stories/run.mjs --id US-OWN-05 --data-class minor`
- `node evals/stories/run.mjs --id US-OWN-05 --data-class adult`
- `node evals/stories/run.mjs --id US-OWN-07 --data-class minor`
- `node evals/stories/run.mjs --id US-OWN-07 --data-class adult`
- `node evals/stories/run.mjs --id US-OWN-20 --data-class minor`
- `node evals/stories/run.mjs --id US-OWN-20 --data-class adult`

All six returned exit 0, empty stderr and passed `checkStoryExecution`.
Each row retains actual stdout and the complete source manifest; source bytes
were checked unchanged after each invocation. The built and installed adapter
jars both had SHA-256
`3992cb00074cde91a6e696b7e8d56b9a48d20fa8b3d1d836104625a23a023422`.
The owned Paper fixture was stopped after capture.

Canonical output is `d1b-product-stories.jsonl`. Previous canonical bytes are
preserved unchanged in `d1b-preflight-230c1bd4.jsonl` (canonical evidence before
this capture), `d1b-preflight-b53bfe6e.jsonl` (the previous integrated
preflight source), `d1b-preflight-11586497.jsonl` and
`d1b-pre-preflight-9466eef8.jsonl` (earlier integrations); these are historical,
not current-source acceptance. `node --test evals/test/d1b-product-evidence.test.mjs`
passed all 23 tests after promotion. This proves these bounded recorded product
stories, not live-model accuracy, launch readiness or production recovery.
