# D1b exact-source requalification after recipe integration

Required invariant: retain six real US-OWN-05/07/20 CLI executions (minor and adult) against the complete assembled source manifest. Historical executions are not relabeled; hashes are updated only after actual successful execution.

## Drift and preserved history

The initial command `node --test evals/test/d1b-product-evidence.test.mjs` failed its current-source case (4 passed, 1 failed). The current evidence contained 633 paths; integrated HEAD `b7c4849d` requires 637. Recipe integration added RecipeWork.java, RecipePlan.java, RecipeWorld.java and craft-no-workstation.json and changed seven previously manifested files: BodyPort.java, TaskRunner.java, HelperBodies.java, config.yml, protocol.d.ts, codes.json and result.schema.json.

Every original manifest hash was independently checked against Git commit `eddd1b391700c1aeb9d994d2c399122602c1e277`: zero mismatches. The original recording is preserved byte-for-byte as `d1b-eddd1b3-product-stories.jsonl` (SHA-256 `14cac21e42266bdb5d09a70a1286e6971018ce3e40ed44dac3b79b969fe1024c`). A dedicated historical test checks its full manifest against that commit as well as its execution outputs. Existing historical tests and current-source completeness checks remain intact.

## Actual owned Paper execution

Built the integrated adapter with:

```sh
export JAVA_HOME="$(demo/jdk.sh home)"
export PATH="$JAVA_HOME/bin:$PATH"
(cd adapter && ./gradlew --no-daemon jar)
```

Gradle reported BUILD SUCCESSFUL. A new disposable loopback Paper 1.21.8 fixture used `CRAFTMAX_FILL_AREA=true`, independently allocated ports MC 34685 / RCON 46903 / adapter 54423, and isolated state below `$TMPDIR/d1b-owned-6cgxq8_y/server`. The capture controller and raw outputs remain below `$TMPDIR`; no shared server was reused.

After `demo/server.sh up` and loading its environment without printing credentials, ran serially:

```sh
node evals/stories/run.mjs --id US-OWN-05 --data-class minor
node evals/stories/run.mjs --id US-OWN-05 --data-class adult
node evals/stories/run.mjs --id US-OWN-07 --data-class minor
node evals/stories/run.mjs --id US-OWN-07 --data-class adult
node evals/stories/run.mjs --id US-OWN-20 --data-class minor
node evals/stories/run.mjs --id US-OWN-20 --data-class adult
```

All six exited 0 with empty stderr and summary `{stories:1,passed:1,failed:0,skipped:0}`. `d1b-product-stories.jsonl` retains their actual stdout, stderr, exit status and all 637 source hashes. The entire source hash map was checked unchanged after all six invocations, and `checkStoryExecution` accepted every retained output before replacement.

Roof200 measured rates at 150 ms added RTT:

| Class | Required blocks/min | Optional blocks/min |
| --- | ---: | ---: |
| minor | 142.49129367188212 | 196.37921026653694 |
| adult | 144.16238849270346 | 187.2232205470018 |

Unchanged thresholds: required >=120, optional >=150. Exact cells, stock conservation, private shown receipts and independent server assertions remain enabled. This is real disposable Paper with scripted/recorded product-story execution, not live natural-language inference or production qualification.

## Verification and cleanup

`node --test evals/test/d1b-product-evidence.test.mjs`: 6 tests passed, 0 failed, 0 skipped, including all historical identities and the complete current-source manifest. Output retained in `d1b-b7c4849-evidence.tap`.

The owned Paper PID 3245276 was stopped by `demo/server.sh down`. `demo/server.sh status` reported `paper: stopped` and all three allocated ports closed. No source files, thresholds or assertions were weakened; no commit, push or card settlement was performed.
