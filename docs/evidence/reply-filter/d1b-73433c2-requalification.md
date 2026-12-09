# D1b current-source requalification after PR71

Required invariant: retain six real public CLI executions against the current complete source manifest; never relabel historical executions or update only their hashes.

Main commit `73433c2` changed adapter/driver sources after the prior PR108 requalification. The old records remain unchanged in Git at `73433c2:docs/evidence/reply-filter/d1b-product-stories.jsonl`. This diagnostic PR changes no paths in the retained execution-source manifest.

Suggested mechanism used: build the current adapter with Java 21, start fresh owned loopback Paper 1.21.8 with CRAFTMAX_FILL_AREA=true, and execute each of US-OWN-05, US-OWN-07 and US-OWN-20 serially via `node evals/stories/run.mjs --id <ID> --data-class <minor|adult>`. All six actual processes exited 0 with empty stderr. Their unmodified stdout, exit status and complete source hashes are retained in `d1b-product-stories.jsonl`; source bytes were verified again after capture. The owned Paper server was stopped.

This repairs inherited source-evidence drift required by CI; it does not identify or repair the reported live WebSocket failure. It is disposable reference Paper evidence, not production-host qualification.
