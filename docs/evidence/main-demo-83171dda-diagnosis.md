# Main demo repair: remaining full-catalog scheduling defect

Status: diagnosis only, not qualification or a green-main claim.

Source: 83171ddad1a3452c21521df53df1f4baf6748d1c.

## Landed repairs

- #410: golem kit shards now exit successfully without weakening shard exit or loopback checks.
- #284: six fresh D1b public CLI captures; source-manifest assertions retained.
- #411: complete story and mutation fixtures permit the two helpers required by GOL02.
- #412: isolated mesh children derive native Paper ports rather than inheriting the outer fixture's port. All six required checks passed at ecbd1ef35310cf7e6ebb5776688929e6ecbbacd0 (demo PR run 49030030266); independent cold approval was already recorded. `repopt merge-guard . --pr 412 --json` allowed `main_fix_exception`; merged as 83171dda.

## Remaining failure

Push/main demo run 49033775038 is not successful: mutation job 150823715010 failed; physical regression and stories jobs were cancelled. Earlier mutation job 150814802674 records GOL01, GOL02 and GOL03 passing before the 600000 ms watchdog expires while MIN01 is executing. Thus the remaining failure is not evidence that local helper spawn itself regressed.

`evals/stories/claims-mutation.mjs:59-63` assumes a complete catalog fits 600s, repeated three times under a 35m job. Current complete catalog has 37 executable stories, including MIN01 and MIN03 composite collectors each with an existing 1800s per-story deadline. Summed current declared story deadlines are 10770000 ms; this sum is not a measured runtime.

## Actual local timing experiment

An owned loopback Paper fixture uses MC/RCON/adapter ports 32465/32475/32480 with claim radius 8, fill-area=true and max-helpers-per-owner=2. After driver/evals/minds npm installs and a successful Gradle jar build:

    demo/server.sh up
    eval "$(demo/server.sh env)"
    /usr/bin/time -p node evals/stories/run.mjs
    demo/server.sh down

The command is a complete public catalog run, with no ID sampling, no source modifications and no increased deadline. At more than 32 minutes of execution it had genuinely passed GOL01/02/03, MIN01/02/04/05, NBR01..04 and OWN02..04; it had not yet reached the end of the catalog. MIN01 alone executed successfully after more than 12 minutes. MIN03 failed with `only the exact malformed-state strict rejection is admissible`, at `evals/stories/product-state-ingress-contract.mjs:51-52`. This failure is retained, not counted as a pass. The initial dependency-missing invocation failed immediately and is not timing evidence.

No watchdog, job budget, semantic expectation, source manifest or required gate was changed. A serial three-catalog invocation cannot fit the current 35m envelope. The next repair should preserve full unique catalog membership and all three fresh-world phases, but partition execution across bounded CI jobs with a fail-closed aggregate comparison. Merely increasing the watchdog cannot repair the job scheduling mismatch. A separate strict-ingress mismatch may emerge once scheduling no longer masks later stories; inspect the actual rejected error before choosing a fix.

## Verified local checks

- `repopt doctor . --run-probes`: 164 checks passed.
- `node --test evals/test/story-mutation-process.test.mjs evals/test/mesh-native-port.test.mjs`: 4 passed, 0 failed.

These checks do not prove full product qualification or green main.
