# Owner-pose integration qualification

Required invariant: six real product-story CLI executions must retain their actual outputs and complete current-source identities. Historical hashes and thresholds must not be refreshed.

On source `70b992d158556c36c4e8e96f3a060851736feeda`, a fresh isolated loopback Paper fixture executed US-OWN-05/07/20 for minor and adult. All six passed `checkStoryExecution`, with exit 0, empty stderr, and all 702 measured files checked unchanged before/after every execution. The built and deployed plugin SHA256 was `287fac2ae4d533f610eaaf62b83583f016dd7f40f6adc5caadf9873c70f01b2f`. Actual capture ran 2026-12-09T20:50:30.437Z through 20:56:23.763Z. Durations (05 minor/adult,07 minor/adult,20 minor/adult): 162848,162964,11913,11820,1804,1778 ms.

These actual outputs replace canonical `d1b-product-stories.jsonl`; previous bytes remain at `70b992d1:docs/evidence/reply-filter/d1b-product-stories.jsonl`. They are not relabelled or deleted. Earlier hosted evals-unit failure on70b992d1 is retained as `owner-pose-70b992d1-ci-evals-fail.log.gz`: old canonical manifest did not include integrated main sources; the fresh execution fixes this evidence mismatch, without weakening its test.

Assembled source tests: driver type generation/typecheck passed; driver 1879 tests,1878 passed,1 skipped; AIDE scale46,42 passed,4 skipped; network-guarded minds1481/1481; instruction unit15/15 and recorded instruction eval passed. Paper full Gradle test/jar passed, actual XML920 tests,zero failures/errors/skips; Fabric full check/jar passed, XML266,zero failures/errors/skips. Doctor149 checks passed with existing section-budget warnings after removing duplicate/out-of-line note prose. Raw outputs are retained as `owner-pose-70b992d1-*.log.gz`.

Independent blind-first review approved source70b992d1 against origin/main for this adapter/spec slice. It does not qualify the separate connector/Deck slice, live-model accuracy, or unexecuted future skills. Final evidence-only head still requires its own exact-head review and hosted required checks before landing.
