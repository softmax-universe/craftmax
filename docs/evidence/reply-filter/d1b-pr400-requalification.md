# D1b current-source requalification after main integration

Required invariant: retain original executions and source identity; qualify current source with actual public CLI runs, not edited hashes or relaxed assertions.

At PR #400 source head `08988143e009f966a8f026f45d6023dbedea54a7` (main `95ea01c4` integrated), the canonical capture still described pre-PTT-HUD source. The exact-source test failed on HelperBodies.java. Per owning-session direction, six new executions were captured with the unchanged `d1b-pr263-capture.mjs` against an owned disposable Paper 26.4 server, `CRAFTMAX_FILL_AREA=true`, default claim radius 8, Node 24.23.0, and the adapter built from this checkout.

Commands:

    npm --prefix driver ci --no-audit --no-fund
    npm --prefix minds ci --ignore-scripts --no-audit --no-fund
    npm --prefix connector ci --no-audit --no-fund
    npm --prefix evals ci --no-audit --no-fund
    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon jar)
    CRAFTMAX_FILL_AREA=true PAPER_XMX=2G demo/server.sh up
    eval "$(demo/server.sh env)"
    npx --yes --package=node@24 node docs/evidence/reply-filter/d1b-pr263-capture.mjs

All six exited 0, empty stderr, `checkStoryExecution` passed. The 735-path source manifest was unchanged before/after every child. Elapsed seconds in US-OWN-05/07/20 minor/adult order: 161.869, 163.440, 12.611, 12.440, 3.210, 2.183.

The new outputs initially became canonical `d1b-product-stories.jsonl`. On integration of main `3ca86d58` (D2 product story changes), they were retained byte-for-byte as `d1b-pr400-f636e858-product-stories.jsonl` and verified against `f636e858`. Main's newer exact-source canonical capture was accepted unchanged; its current-source test passes on the integrated tree. Prior canonical bytes are retained unchanged in `d1b-pr399-be7d0649-product-stories.jsonl` and verified against their original Git source `be7d0649`. No product source or acceptance threshold changed. Earlier attempts (missing evals dependency, disabled fill_area, interrupted parent) were excluded, not relabeled as successful evidence.
