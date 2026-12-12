# D1b requalification of integrated roof and creative-held repairs

Required invariant: six real public story CLI executions must match the complete current executable source; retain historical captures and unchanged validators. Hash-only refresh is not qualification.

Source checkpoint: `1cc61dbf6e0f8c8a9731839e402d6d24efa90829`, combining PR #308's roof approach repair with main `e7facd4dcb81baebf0dbdf4c363eaf3a8c9b7471` (creative-held repair). Historical roof-only capture remains byte-for-byte in `d1b-6cba453d-product-stories.jsonl`; historical creative-held capture remains in `d1b-pre-roof-integration-product-stories.jsonl`. The historical test checks both against their original complete source identities. Earlier historical evidence remains intact.

An owned disposable loopback Paper 1.21.8-60 fixture ran on ports 29865/29875/29880, claim radius 8, survival helper policy, default minor class (each story sets and verifies its authenticated class), and `CRAFTMAX_FILL_AREA=true`. Fresh adapter build: `demo/jdk.sh home`, then `./gradlew --no-daemon --max-workers=2 jar -x test`. Built and deployed jar SHA256 both matched `6a4401c5e7967cccb414562811beae8d67e5d97a474869985133983a03a5f7c3`.

A temporary capture script ran the following six actual public CLIs serially, with a 390-second child bound, retaining actual stdout/stderr/exit/error and checking the complete 709-path source SHA256 manifest before and after each execution. All six exited 0 with empty stderr and passed the unchanged `checkStoryExecution` validator:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

Host: Linux x64, Node 22.23.5. Roof rates at actual 150ms added RTT:

| Class | Required blocks/min | Optional blocks/min |
| --- | ---: | ---: |
| minor | 145.6713268275463 | 213.48200016779916 |
| adult | 144.81331067202257 | 224.19846278042627 |

Fresh capture copied byte-for-byte to `d1b-product-stories.jsonl`; SHA256 `87f71165a1fb26052e324ac3ae21dc20210318fe8dbf97b769088e9918f69e77`. Paper was stopped and all three ports verified closed. Credentials remained outside Git.

An earlier attempt on this new checkout failed before product execution because minds dependencies were absent. That failed prefix was retained in scratch, not counted as qualification; dependencies were installed and the complete six-run capture above used a fresh world. These are scripted Paper product-path runs, not live-model, live Fabric, or whole-corpus acceptance. Exact-head cold review and repository CI remain required.
