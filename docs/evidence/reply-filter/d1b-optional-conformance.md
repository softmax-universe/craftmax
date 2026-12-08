# D1b required-give conformance correction

Part of #71, not closure of #71. This addendum addresses the independent review of PR27 at de1bfc0e58ebfbdb284371c4ed2506dab62a7bab.

The optional suite previously asserted that mc.give was not advertised, which contradicted the authorized required primitive. The correction preserves both collect runs and their exact receipt/world/inventory equivalence comparison, then tests required give separately through Connector.act. In every none/each/all optional configuration it checks advertisement, a done/given receipt for one item, helper loss via wire plus independent owner-equipment/server views, and owner gain via the actual client inventory and server Inventory NBT. RCON only resets/grades the owned fixture; it is not a delivery mechanism. No production runtime bytes or six-story source hashes changed.

Executed on an owned loopback Paper 1.21.8 fixture:

    export CRAFTMAX_STATE="$PWD/../paper-state"
    demo/server.sh up
    eval "$(demo/server.sh env)"
    node --test driver/conformance/optional.test.mjs

Final result: 16 tests passed, zero failed/skipped, including imported survival coverage and all six optional configurations. Retained TAP: d1b-optional-paper-pass.tap.

An initial attempt failed the new server predicate in all six configurations: `inventory.*` excludes the receiving hotbar. The actual receipt, helper loss and client gain had already passed. Corrected the grader to inspect exact owner Inventory NBT (id and count); no production behavior or acceptance requirement was weakened. The failed TAP is retained as d1b-optional-paper-initial-fail.tap.

Additional checks:

- `node --test driver/test/optional-acts.test.mjs`: 22 passed.
- `node --test evals/test/d1b-product-evidence.test.mjs`: passed; all six original product executions still match current source bytes.
- `cd adapter && ./gradlew test`: 551 tests, zero failures/errors/skips, independently counted from JUnit XML. Initial local run failed because connector/node_modules lacked ws; `npm --prefix connector ci --no-audit --no-fund` installed the declared dependency, then the complete suite passed. This was setup, not a code fix.
- Adapter jar and protection fixture jar built successfully. The source-change `git diff --check` passed before adding retained TAP artifacts; this was not a clean check of the complete commit. The verbatim initial-failure TAP contains trailing whitespace from the assertion diff. It is deliberately preserved, not represented as whitespace-clean source.

Independent final-head review, exact-head CI and squash-merge/readback remain landing requirements, not claims of this addendum.
