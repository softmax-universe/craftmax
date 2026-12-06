# Full-suite runner missing-file gate

Review remediation for PR #116, based on `4df76bf4166fae1e37b7178566e28d91e6fa6f65`.

`node --test driver/test/conformance-runner.test.mjs` against that unchanged runner:

    not ok 13 - default runner refuses missing blocks, proxy=false
    not ok 14 - default runner refuses missing blocks, proxy=true
    not ok 16 - default runner refuses missing sight, proxy=false
    not ok 17 - default runner refuses missing sight, proxy=true
    # tests 34
    # pass 30
    # fail 4

After removing only the obsolete slice-4 exception, `npm --prefix driver test`:

    # tests 214
    # pass 214
    # fail 0
    # cancelled 0
    # skipped 0

The 34 no-server subprocess regressions use isolated runner copies and missing configs. They require a missing-suite diagnostic for each of the eleven shipped suites under both default and transparent-proxy invocation, plus explicit selection; unknown selection must exit 2. Stub suites throw if execution incorrectly begins. Existing pointing and faults gates remain present. No production suite files are moved during testing.

`PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes`:

    [repopt doctor] PASS — 93 checks passed (softmax-universe/craftmax)

The proxy and six fault scenarios are unchanged from the existing twenty-run evidence. Fresh complete transparent-proxy execution and exact-head hosted CI are reported on the PR, separately from historical pinned transcripts.
