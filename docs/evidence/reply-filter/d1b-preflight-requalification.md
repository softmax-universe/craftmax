# D1b preflight source requalification

Six public story CLI executions were rerun on the preflight implementation
integrated with main `9466eef8cfa7cb5ed8a2f2b5050546ed5880c93e`.
The working source revision before capture was `d6b61f1a`.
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
`78b894a154f6aae9119af76350e022aff019fcad65674229533f46bad0b4aa85`.
The owned Paper fixture was stopped after capture.

Canonical output is `d1b-product-stories.jsonl`. Previous canonical bytes are
preserved unchanged in `d1b-pre-preflight-9466eef8.jsonl`; they are historical,
not current-source acceptance. `node --test evals/test/d1b-product-evidence.test.mjs`
passed all 17 tests after promotion. This proves these bounded recorded product
stories, not live-model accuracy, launch readiness or production recovery.
