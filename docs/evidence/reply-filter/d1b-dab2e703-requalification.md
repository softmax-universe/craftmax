# D1b requalification after Command Deck base integration

Required invariant: six actual public CLI story executions retain complete current-source identities, unmodified process output, and all existing physical assertions. No hash-only refresh or gate waiver.

The original PR162 CI run48284453730 failed `evals/test/d1b-product-evidence.test.mjs:66`: the earlier manifest omitted CB-3's `driver/src/creative-build-job.mjs`. The same failure was reproduced on pristine main36b04cca. PR162 was then integrated onto that main; capture source is `dab2e70309e8d2a6b2d97901cbd2d973d5a96a31`. The old six records remain unchanged in Git at `36b04cca:docs/evidence/reply-filter/d1b-product-stories.jsonl`.

Suggested mechanism executed: build the current adapter and protection fixture with Java21, start fresh owned loopback Paper1.21.8 with fill_area enabled on29965/29975/29980, and run `node evals/stories/run.mjs --id <ID> --data-class <class>` serially for OWN05/07/20 × minor/adult. All six actual subprocesses exited0 with empty stderr. Their raw stdout, exit codes and complete638-path source manifests replace the current JSONL; source hashes were rechecked after every process. The owned Paper was stopped after capture.

Process elapsed seconds in that order:174.13,200.97,16.34,14.34,3.57,2.69. Roof at150ms added RTT retained all exact-cell, inventory, shown-receipt and server-audit assertions. Minor measured148.4129 required /193.6970 optional blocks/min; adult128.9498 /157.2625. Existing120/150 floors and all tests remain unchanged.

This is disposable reference Paper evidence for the existing D1b product paths, not a live model run, production-host qualification, or MBP Command Deck rejection proof. The latter remains a separate postmerge check.
