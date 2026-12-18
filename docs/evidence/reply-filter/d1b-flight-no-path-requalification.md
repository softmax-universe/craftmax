# PR707 flight NO_PATH: current-source D1b requalification

PR #707 changes `adapter/src/main/java/com/softmax/craftmax/adapter/core/TaskRunner.java`
(return no_path promptly on FlightStepper NO_PATH), which is in the D1b source
manifest. The current-source D1b evidence test correctly rejected main's prior
rows (`evals-unit` failure).

Required invariant: canonical D1b rows must contain real successful public CLI
outputs bound to the complete current source manifest; never refresh hashes alone
or relabel historical executions.

The adapter was built from the integrated tree (main d50f36b70 plus PR707) with
`./gradlew jar`, then these commands ran serially against an owned disposable
loopback Paper 26.4 server with `CRAFTMAX_FILL_AREA=true`:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six exited 0 with empty stderr. Elapsed ms in order: 163751, 159991, 12554,
12295, 2721, 2293. The complete source manifest was hashed before execution and
verified unchanged after every invocation. Main's previous rows remain in Git at
`c0e6ad7bc:docs/evidence/reply-filter/d1b-product-stories.jsonl` and are retained
by a historical exact-source test entry. No assertion, threshold or safety gate
changed. This is scripted native product-story qualification, not live-model or
production acceptance.

## Requalification at 99b6ed335 (main #539 protocol.d.ts change)

After integrating main's #539, `driver/src/protocol.d.ts` changed, so the prior
rows (exact-source 11f34ed7d, retained historically in Git) no longer matched
the current manifest. The adapter was rebuilt from 99b6ed335 and the six public
CLI commands above were re-executed serially against a fresh owned disposable
loopback Paper 26.4 (`CRAFTMAX_FILL_AREA=true`) using
`d1b-99b6ed33-capture.mjs`; all six exited 0 with empty stderr and passed
`checkStoryExecution`, with the 827-file manifest verified unchanged around each
invocation. A first attempt without `CRAFTMAX_FILL_AREA=true` failed US-OWN-05
("roof requires advertised mc.fill_area") and was discarded as a fixture
misconfiguration, not a product result.

## Requalification at main dc8b61789 (#1049 AreaWork evidence refresh)

Main's #1049 refreshed `d1b-product-stories.jsonl` for sources without PR707's
TaskRunner change, so merging main conflicted on that file and its test. The
conflict was resolved by re-capturing, not by rehashing: the adapter was rebuilt
from the merged tree, and `d1b-ccb5493c-capture.mjs` re-ran the six public CLI
commands above serially against a fresh owned disposable loopback Paper with
`CRAFTMAX_FILL_AREA=true`. All six exited 0 with empty stderr and passed
`checkStoryExecution`, with the source manifest verified unchanged around each
invocation. Main's #1049 rows remain in Git at
`506d25a0a:docs/evidence/reply-filter/d1b-product-stories.jsonl` and are retained
by a historical exact-source test entry. No assertion, threshold or safety gate
changed.
## Conflict-only integration of main 7c61708a5

Both prior captures remain at their original Git revisions (20a654203 and
7c61708a5), with historical tests. Rebuilt the integrated adapter and ran
`d1b-7c61708a-integration-capture.mjs` serially against a fresh owned Paper
26.4 fixture with `CRAFTMAX_FILL_AREA=true`. All six public CLI executions
exited 0, empty stderr, and passed `checkStoryExecution`; the 827-file source
manifest stayed unchanged. Elapsed seconds: 164.921, 162.928, 12.697, 12.302,
2.195, 2.239. Fixture teardown succeeded. No feature logic or thresholds changed.

## Conflict-only integration of main 4b0068e (run 52)

Preserved the original captures at 3e95d822 and 4b0068e via historical tests.
Rebuilt the integrated adapter; TaskRunnerTest passes. The new
`d1b-run52-integration-capture.mjs` executed all six public CLI commands serially
against an owned disposable loopback Paper 26.4 fixture on private ports
30665/30666/30675/30680 with fill_area enabled. All exited 0 with empty stderr,
passed checkStoryExecution, and retained an unchanged 827-file source manifest.
Elapsed seconds: 167.530, 163.681, 12.715, 12.758, 3.400, 3.083.
Fixture teardown succeeded. Repopt doctor: 166 checks pass. No feature logic,
thresholds, or safety gates changed; no repeat cold review was run.

## Conflict-only integration of main 5b616704 (run 55)

Preserved captures at ab001595 and 5b616704 via original-source historical
entries, combining both branches' prior history. Rebuilt the integrated adapter;
TaskRunnerTest passes. `d1b-run55-integration-capture.mjs` ran all six public CLI
commands serially against an owned disposable loopback Paper 26.4 fixture with
fill_area enabled. All exited 0 with empty stderr and passed checkStoryExecution;
the 827-file source manifest stayed unchanged. Elapsed seconds: 164.654,
164.055, 12.600, 12.867, 2.361, 2.390. Fixture teardown succeeded.
D1b evidence tests: 155/155 pass. Repopt doctor: 166 checks pass. Fast gate passes.
No feature logic, thresholds, or safety gates changed; no repeat cold review.

## Conflict-only integration of main 4a6035927 (run 59)

Main advanced (#594 server-event evidence, #1086, #1101, #1105, #582) and conflicted again on
`d1b-product-stories.jsonl` and its historical-entry list. Both prior captures remain at their
original Git revisions (a46d9ac49 and bd840f2e4) via historical test entries. Rebuilt the
integrated adapter and ran `d1b-run59-integration-capture.mjs` serially against an owned
disposable loopback Paper 26.4 fixture with fill_area enabled. All six public CLI commands exited
0, empty stderr, passed checkStoryExecution; the 829-file source manifest stayed unchanged.
Fixture teardown succeeded. No feature logic, thresholds or safety gates changed; no repeat cold review.
