# D1b preflight source requalification

Six public story CLI executions were rerun on the preflight implementation
integrated with main `6d4d76a7fc2061fa24c1236dcf75dcc559cb6f24`.
The working source revision before capture was
`f198e734615d45765c22236e6cb61d3a9830cf34`.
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
`2333f70cf9fad35d512f097330accba98c9082fed67ded439f2473810f006201`.
The owned Paper fixture was stopped after capture.

Canonical output is `d1b-product-stories.jsonl`. Previous canonical bytes are
preserved unchanged in `d1b-preflight-b53bfe6e.jsonl` (the previous integrated
preflight source), `d1b-preflight-11586497.jsonl` and
`d1b-pre-preflight-9466eef8.jsonl` (earlier integrations); these are historical,
not current-source acceptance. `node --test evals/test/d1b-product-evidence.test.mjs`
passed all 23 tests after promotion. This proves these bounded recorded product
stories, not live-model accuracy, launch readiness or production recovery.
