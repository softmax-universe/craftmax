# PR263 D1b exact-source requalification at 7c91c19b

Six actual public CLI executions passed against a disposable loopback Paper 1.21.8 build 60 using the PR263 interaction source at `7c91c19bc6214139919b35ed1abb5f8cf611532c`. No production source was edited for this qualification. This is scripted product-path evidence, not live-model acceptance or qualification of every interaction safety case.

## Diagnosis and historical custody

The previous current capture had six successful executions but a 712-file source manifest. PR263 has 728 files in the exact-source test's scopes: four additional adapter Java files and twelve additional interaction examples. Existing paths also include interaction changes. Reusing those outputs with refreshed hashes would not establish execution of the changed source.

`evals/stories/d1-evidence.mjs` captures fourteen different D1 commands and uses a different source scope; it is not the six-command D1b capture tool. The retained `d1b-pr263-capture.mjs` therefore invokes the public CLI serially, checks the full D1b source manifest before and after every command, retains actual stdout/stderr/exit status without transformation, and calls `checkStoryExecution` for every result. It refuses to overwrite an existing fresh capture.

The preceding `d1b-product-stories.jsonl` is preserved byte-for-byte as `d1b-main-04d07d79-product-stories.jsonl`, verified identical to the file in `04d07d79313faf227ffb81354170294966196641`. All 712 historical paths and hashes match that revision. A new historical regression validates the complete historical manifest against that Git source; none of its hashes or outputs were relabeled. The old PR263 report remains historical and unchanged.

The historical test label `pre-connector-auth-and-presence` was renamed to `pre-connector-routing-and-presence`; its public Git SHA and archive are unchanged. No secret-scanner ignore rule was added.

## Actual execution

Environment: Node 24.12.0 via `npm exec --yes --package=node@24.12.0 -- ...`, checksum-pinned Temurin Java 21 from `demo/jdk.sh`, default survival policy, `CRAFTMAX_FILL_AREA=true`. Owned state: `../paper-pr263`; loopback MC/RCON/adapter ports: 29865/29875/29880. `adapter/./gradlew jar --console=plain` completed successfully. Built and installed adapter jars were byte-identical with SHA-256 `029f7f8b34e7d80f80850a84b45c26c6420f8c0bc83a9a6c6c87cfa353c779bf`.

Each row below is the actual command `node evals/stories/run.mjs --id ID --data-class CLASS`:

| ID | Class | Exit | Seconds | Stderr |
| --- | --- | ---: | ---: | --- |
| US-OWN-05 | minor | 0 | 165.135 | empty |
| US-OWN-05 | adult | 0 | 164.514 | empty |
| US-OWN-07 | minor | 0 | 12.926 | empty |
| US-OWN-07 | adult | 0 | 12.774 | empty |
| US-OWN-20 | minor | 0 | 2.389 | empty |
| US-OWN-20 | adult | 0 | 2.097 | empty |

All six passed `checkStoryExecution`. `d1b-product-stories.jsonl` now contains these six real execution rows, with complete identical 728-file manifests captured before execution and rechecked after each command. A final independent hash comparison against working-tree bytes passed for every row before promotion. Raw stdout and stderr are retained inside the JSONL; hashes were not substituted onto old executions. Both US-OWN-05 runs passed the unchanged required/optional 150 ms RTT throughput gates.

To reproduce, build the adapter, start the owned server with the environment above, evaluate `demo/server.sh env`, then run the retained capture runner with Node 24. It writes `d1b-pr263-fresh-product-stories.jsonl`; validation and promotion to the current capture are explicit separate steps.

## Verification

- Before fresh execution promotion: 18/19 D1b tests passed; the current-source case failed on the complete reviewed source manifest. Actual output: `d1b-pr263-before-fresh.log`.
- After promotion: `node --test --test-reporter=tap evals/test/d1b-product-evidence.test.mjs` passed **19/19**, zero failures. Actual output: `d1b-pr263-exact-source.tap`.
- `node --test --test-reporter=tap evals/test/d1b-security-provenance.test.mjs` passed **1/1**.
- The owned Paper was stopped; ports 29865, 29875 and 29880 were verified closed.

Dependency installation reported moderate npm advisories (driver: six; evals: seven). No dependency manifest/lockfile, scanner policy, acceptance threshold, or production source was changed. Broader CI and interaction safety qualification remain outside this evidence-only repair.
