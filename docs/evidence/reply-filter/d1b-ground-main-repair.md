# D1b current-source requalification after GroundQuery integration

Required invariant: six real US-OWN-05/07/20 CLI executions for minor/adult must retain actual outputs and the complete current source manifest. Historical executions must not be relabeled or hash-refreshed without execution.

Main advanced to `3906838cbaf4bd66e3e3d3458c19a2dcc7ad8788` during PR175 review. Its GroundQuery integration expanded the watched manifest from 641 to 658 paths; hosted evals on the synthetic merge and the local integrated tree both rejected the old manifest. The previous palette recordings remain unchanged in Git at `08d2edcf2c5295e098846e11ffa7e5ad40ce6b74:docs/evidence/reply-filter/d1b-product-stories.jsonl`.

Suggested mechanism executed against assembled source `79c863f967`:

- Build adapter and separate protection fixture with Java21 and `./gradlew --no-daemon jar` (BUILD SUCCESSFUL).
- Start fresh owned loopback Paper1.21.8 with `CRAFTMAX_FILL_AREA=true`, isolated state, and independently allocated MC/RCON/adapter ports 40035/55781/36267.
- Run `node evals/stories/run.mjs --id <ID> --data-class <class>` serially for OWN05/07/20 × minor/adult.

All six subprocesses exited0 with empty stderr. Elapsed seconds in that order: 191.15, 174.27, 14.09, 13.23, 3.56, 4.05. Source hashes were checked unchanged after every execution; `checkStoryExecution` accepted each captured result before replacing the current JSONL. All six actual outputs and their complete 658-path hashes are retained there.

Roof200 rates at150ms added RTT (required/optional blocks per minute): minor131.1202154590545/195.75182568219165; adult143.68391947926102/190.2336334502487. Required120/optional150 floors, exact cells, inventory conservation, shown receipts and independent server assertions are unchanged. Current-source D1b regression passes1/1.

Cleanup: owned Paper PID2734889 stopped; server status reported stopped and all three allocated ports closed. This is scripted/recorded reference Paper execution, not live natural-language inference or production qualification.
