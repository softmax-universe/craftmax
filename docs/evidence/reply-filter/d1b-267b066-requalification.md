# D1b source requalification after adapter integration #108

Required invariant: retain actual successful public CLI executions of US-OWN-05,
US-OWN-07 and US-OWN-20 for minor and adult, binding the complete current-source
manifest and preserving all unchanged wire, owner, server and roof-rate checks.
A hash-only update is not an execution. This does not qualify PR71 job custody
or add replay support for these stories.

## Source drift

The original TaskRunner #103 mismatch was refreshed by #109 while this card was
interrupted. On resumed main `267b066eaaccd8cc32403d0ca0a69690f3e23dbe`, the unchanged
`node --test evals/test/d1b-product-evidence.test.mjs` again failed (4 pass,
1 fail): #108 introduced `HelperHud.java` (633 paths versus the previous 632)
and changed AreaWork.java, BodyPort.java, FlightStepper.java, BlockWorld.java
and HelperBodies.java. These changes affect the executable adapter, so no
irrelevance assumption or assertion weakening was used.

The previous artifact is preserved unchanged at
`267b066eaaccd8cc32403d0ca0a69690f3e23dbe:docs/evidence/reply-filter/d1b-product-stories.jsonl`
(SHA-256 `c77aed4dba15e4d6a4397395f33805d7535ab97bccdff3d5769928108bd5424b`).

## Fresh unattended execution

Suggested mechanism: install the driver, connector, minds and evals dependencies,
build using the pinned Java 21 (`demo/jdk.sh home`) and
`(cd adapter && ./gradlew --no-daemon test jar)`, then start an owned loopback
Paper 1.21.8 fixture using `demo/server.sh up`, `CRAFTMAX_FILL_AREA=true` and
separate ports 34665/34675/34680. Load `demo/server.sh env` without printing secrets.
Run serially for each ID and each class:

    node evals/stories/run.mjs --id ID --data-class CLASS

Collect the complete `git ls-files` path set used by the unchanged evidence test
before execution, retain each real child process stdout/stderr/exit/error, and
verify all source bytes still match afterward. Do not synthesize story output.
The first attempt failed before running a story because evals' yaml dependency
was missing; it was retained locally, dependencies installed, and a separate
fresh six-case capture was made. No failed story was relabeled as a success.

On 2026-12-09 all six fresh invocations exited 0 with error null and empty stderr,
one passing story and summary each, no skips, and all three views passing.
The replacement `d1b-product-stories.jsonl` binds all 633 current source paths;
SHA-256 is `909ecfc3cf2c32152ee8d0c7cbad5c59825a7b19ae4a99b770b0e94f65cd0464`.

| Class | Required wall ms / blocks per minute | Optional wall ms / blocks per minute |
| --- | --- | --- |
| minor | 82009.267123 / 146.32492669398002 | 61127.573921 / 196.31075192855764 |
| adult | 82792.30704500001 / 144.94100271269954 | 60964.00154699999 / 196.83747286090858 |

Both modes placed 200 cells per class with 150ms added RTT (259 required / 109
optional actions). Required >=120 and optional >=150 floors remain unchanged.
Transfers passed correlated receipts, owner gain/helper loss, claim-boundary
and no-drop assertions for both classes. No live inference ran. Production
source, fixtures, recorded model replies, timeouts, tests and gates are unchanged.

The adapter test/jar build passed. The unchanged D1b evidence suite passed 5/5;
doctor passed 125 checks, story/readiness/status tests passed 36/36, and catalog
coverage reported 75 stories. The owned Paper process was stopped by the exit
trap; independent connections to all three owned ports returned ECONNREFUSED.
This is disposable reference Paper evidence, not production-host qualification.
