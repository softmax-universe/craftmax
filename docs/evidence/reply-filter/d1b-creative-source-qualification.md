# Creative mc_build: current-source product qualification

Required invariant: retained D1b product executions must match all covered current sources; historical recordings must not be relabeled or have hashes refreshed without execution.

At implementation head `6539093bf4a064065b4bc7ff52e6f8d6df14292d`, rebuilt the adapter with Java 21 and launched a fresh owned loopback Paper 1.21.8 server with fill_area enabled. Executed all six public CLI processes serially: `node evals/stories/run.mjs --id <ID> --data-class <minor|adult>` for US-OWN-05, US-OWN-07 and US-OWN-20. All exited 0 with empty stderr and passed `checkStoryExecution`. Every execution retained the identical complete 702-file source SHA-256 manifest before and after execution. Real unmodified process stdout replaces `d1b-product-stories.jsonl`; preceding recordings remain unchanged in Git at the implementation head.

Elapsed milliseconds (minor/adult): OWN05 164192/163031, OWN07 12703/12472, OWN20 2377/2096. Exact world cells, required/optional roof throughput, conservation and wire/owner/server assertions remained mandatory; no thresholds or tests were weakened. Paper was stopped after capture. This is scripted/recorded reference Paper qualification, not live-model accuracy or production-host qualification.

The first capture attempt failed before world execution because minds dependencies were missing (`ajv`); it was not promoted. Installing the locked dependencies resolved that setup failure. The successful capture followed on the same fresh fixture, which the failed import never connected to.
