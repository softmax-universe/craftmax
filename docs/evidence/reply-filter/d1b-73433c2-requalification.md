# D1b current-source requalification after PR71

Required invariant: retain six real public CLI executions against the current complete source manifest; never relabel historical executions or update only their hashes.

Main commit `73433c2` changed adapter/driver sources after the prior PR108 requalification. The old records remain unchanged in Git at `73433c2:docs/evidence/reply-filter/d1b-product-stories.jsonl`. This diagnostic PR changes no paths in the retained execution-source manifest.

Suggested mechanism used: build the current adapter with Java 21, start fresh owned loopback Paper 1.21.8 with CRAFTMAX_FILL_AREA=true, and execute each of US-OWN-05, US-OWN-07 and US-OWN-20 serially via `node evals/stories/run.mjs --id <ID> --data-class <minor|adult>`. All six actual processes exited 0 with empty stderr. Their unmodified stdout, exit status and complete source hashes are retained at `29887159d1e006ffe3ecd582471f3b4838db0c2b:docs/evidence/reply-filter/d1b-product-stories.jsonl`; source bytes were verified again after capture. The owned Paper server was stopped.

Base integration: main's PR138 independently requalified the newer PR115 creative-placement source. The merge retains main's newer six executions in the current JSONL, rather than overwriting them with this earlier source manifest. See `d1b-5215f53-requalification.md`. The unchanged exact-source evidence test passes against the merged tree; no hashes or captured outputs were relabeled.

This repairs inherited source-evidence drift required by CI; it does not identify or repair the reported live WebSocket failure. It is disposable reference Paper evidence, not production-host qualification.
