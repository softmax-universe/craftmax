# D1b current-source requalification after PR119

Required invariant: retain six actual public CLI executions with the complete current-source manifest; do not relabel historical output or update hashes alone.

The PR122 synthetic CI merge included main `736a6588` (PR119), introducing recipe execution sources after the PR138 physical qualification. The unchanged D1b evidence test correctly rejected the older manifest. Those older captures remain in Git at `23449312ee73f3aaade84031d67eeef87a3663fc:docs/evidence/reply-filter/d1b-product-stories.jsonl`.

Suggested mechanism used: integrate main, build the current adapter/protection fixture with Java21, and start fresh owned loopback Paper1.21.8 at isolated state `.paper-d1b/state` and ports29765/29775/29780 with fill_area enabled. Execute `node evals/stories/run.mjs --id <ID> --data-class <class>` serially for OWN05/07/20, each under minor and adult. All six processes exited0 with empty stderr and passed status. The actual unmodified stdout, exit status, command and all637 source SHA-256 values are in the current `d1b-product-stories.jsonl`. Source bytes were checked after every process; no assertions, thresholds or executable sources changed during capture. Paper was stopped after capture.

This qualifies the existing stock-backed D1b paths only. It is not physical recipe/smelting proof, production-host qualification, a live-model run, or evidence identifying/repairing the reported WebSocket incident. No watchdog was weakened.
