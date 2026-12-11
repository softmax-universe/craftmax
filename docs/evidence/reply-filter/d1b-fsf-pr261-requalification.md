# D1b current-source requalification for PR261

Required invariant: six real public CLI executions (OWN05/07/20 × minor/adult), complete current-source identity, unchanged assertions and thresholds. Historical outputs must never be relabeled with new hashes.

Integrated main ec6fa1c4 at 92c956904e4f3cb64b68699fd2becfd5f1c99742. Its current-source assertion still failed on AreaWork.java after PR246 (BlockWork.java and BlockWorld.java also changed). PR242 retained historical captures but did not refresh this current-source evidence.

Preserved the preceding six rows byte-for-byte as `d1b-eb937061-product-stories.jsonl`, verified against eb93706114481139504066a04cd9c49123a145e7 and covered by the existing complete historical-manifest test mechanism. No historical assertion was removed.

Suggested mechanism used: built current adapter and protection fixture with pinned Java21; started owned disposable loopback Paper1.21.8 on isolated ports 30665/30675/30680 with fill_area enabled. Ran these exact commands serially, without live inference:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six exited0 with empty stderr, one passed story and zero failed/skipped. `d1b-product-stories.jsonl` contains their actual stdout and complete 703-path source manifests, computed before execution and checked unchanged after every process. `error:null` explicitly records absence of a subprocess exception; no stdout or source hash was edited to pass an assertion.

Roof200 measured blocks/min with real 150ms injected RTT:

| Class | Required | Optional |
| --- | ---: | ---: |
| minor | 144.12923248873753 | 224.23594763690758 |
| adult | 144.83713164237005 | 224.2315906310594 |

Both classes placed400 exact cells across required/optional modes and passed wire, owner and server checks, including stock, no drops and shown receipts. OWN07/20 verified owner gains3/16, matching helper losses and unchanged outside blocks under both classes. Owned Paper was stopped after capture.

This repairs exact-source physical evidence, not native Fast/Slow/Face runtime embedding, Factory integration, live-model behavior or full native/Paper end-to-end acceptance. IntentReport remains a read-only native projection; Factory receives no live mutation authority.
