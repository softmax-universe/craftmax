# D1b preflight source requalification

Six public story CLI executions were rerun on the preflight implementation
rebased onto main `dc497dc7a0421f75fd8b05d9b02163a2ea015072`.
The working source revision before capture was
`b53bfe6ec50b9f7e8e3e7b825a2e1242b7ea06d0`.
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
`1f80386e4a1132f5467f8871e85845799af753a6e7444f8bf5db61384882c7e9`.
The owned Paper fixture was stopped after capture.

Canonical output is `d1b-product-stories.jsonl`. Previous canonical bytes are
preserved unchanged in `d1b-preflight-11586497.jsonl` (the prior preflight head)
and `d1b-pre-preflight-9466eef8.jsonl` (the earlier main integration); these are historical,
not current-source acceptance. `node --test evals/test/d1b-product-evidence.test.mjs`
passed all 17 tests after promotion. This proves these bounded recorded product
stories, not live-model accuracy, launch readiness or production recovery.
