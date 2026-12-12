# PR263 final D1b exact-source requalification

## Failure attribution

On head `56c8ae64434a84293b0901ecdc0b52469ea58032`, Actions run `48782783757`, evals-unit job `149975590828` failed only the current-source D1b test: the retained capture lacked PR263 interaction source files. Its bytes matched current main `6d4d76a7fc2061fa24c1236dcf75dcc559cb6f24`; the PR's extra source makes that inherited capture stale, not valid evidence for this PR. The prior note-budget, aide2-wire and image-foundation failures already passed on this head.

The preceding current capture is preserved byte-for-byte as `d1b-main-6d4d76a-product-stories.jsonl`. The historical test binds its complete manifest and each hash to that exact Git revision. It is not relabeled as a current-source execution.

## Required invariant

All six public story commands must actually execute against the current source and pass `checkStoryExecution`, retaining original stdout/stderr/exit status and the complete source manifest. No hash-only refresh, acceptance change, timer-only workaround, custom circuit custody, or global physics suppression is permitted.

## Reproduction mechanism

Build with `export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test jar)`. Start an owned disposable Paper with `CRAFTMAX_FILL_AREA=true`, survival helper policy and loopback ports 29865/29875/29880. Evaluate `demo/server.sh env`, then run `npm exec --yes --package=node@24.12.0 -- node docs/evidence/reply-filter/d1b-pr263-capture.mjs`. The runner refuses an existing fresh output, verifies the full source manifest before and after each command, and retains every invocation, including failures. Promote only after all six pass.

## Actual results

All six real invocations exited 0 with empty stderr and passed `checkStoryExecution`. Each retained a complete identical 729-file source manifest, checked before and after execution:

| Story | Class | Seconds |
| --- | --- | ---: |
| US-OWN-05 | minor | 166.626 |
| US-OWN-05 | adult | 164.016 |
| US-OWN-07 | minor | 15.780 |
| US-OWN-07 | adult | 15.214 |
| US-OWN-20 | minor | 3.555 |
| US-OWN-20 | adult | 3.657 |

The fresh rows are promoted to `d1b-product-stories.jsonl`; raw output and original complete manifests remain in those rows. The adapter build ran 1072 tests with zero failures, errors or skips. `repopt doctor . --run-probes` passed all 161 checks before the evidence update.

After capture, the owned Paper was restarted with the existing creative-helper opt-in, and `CRAFTMAX_INTERACT_PAPER=1 node --test connector/paper/interact.test.mjs` passed 1/1 (zero skips). This exercises unchanged dust propagation and delayed TNT preservation acceptance. The owned Paper was stopped and all three ports returned connection-refused.
