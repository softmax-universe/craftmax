# D1b current-source requalification after PR108

Required invariant: retain real public CLI executions of US-OWN-05, US-OWN-07 and US-OWN-20 for both authenticated data classes against the current executable tree. Source hashes alone are not requalification; historical records must not be relabeled.

PR109 already requalified the PR103 TaskRunner change at `43e323806700fddbcd65b9736828efeb3017c478`. PR108 subsequently changed adapter sources, making that retained manifest historical again. The previous six records remain unchanged in Git at `267b066eaaccd8cc32403d0ca0a69690f3e23dbe:docs/evidence/reply-filter/d1b-product-stories.jsonl`.

Suggested mechanism used: build the `267b066eaaccd8cc32403d0ca0a69690f3e23dbe` adapter with Java 21 (`./gradlew --no-daemon jar`), start a fresh owned loopback Paper 1.21.8 fixture with `CRAFTMAX_FILL_AREA=true`, then invoke serially:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six real invocations exited 0, with empty stderr and one passed story each (zero failures/skips). Each record contains actual stdout/stderr/exit status and the complete 633-path source manifest required by `evals/test/d1b-product-evidence.test.mjs`. Source bytes were checked again after capture. Main advanced to `895e61e231f9b3601d080c197e0f6c4b0a1adf6f` during execution; that intervening commit changes only project/worker notes, with no changes to any captured source path.

The roof200 measurements at 150 ms added RTT were:

| Class | Required blocks/min | Optional blocks/min |
| --- | ---: | ---: |
| minor | 143.6710732928081 | 195.61497367423055 |
| adult | 144.36828420676827 | 196.74650180733212 |

Both modes retain their unchanged thresholds (required >=120, optional >=150), exact-cell/inventory conservation, private shown receipt and server audit assertions. The five D1b evidence tests pass against the replacement records. The owned Paper fixture was stopped after capture. This is disposable reference Paper evidence, not production-host qualification; the owner-descoped 300-helper proof is unchanged.
