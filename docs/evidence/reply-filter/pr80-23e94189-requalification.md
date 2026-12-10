# PR80 bounded exact-source requalification

Required invariant: retain six actual successful public product-story CLI runs,
with empty stderr, complete current-source manifests and unchanged roof,
conservation, shown-reply and independent world/inventory acceptance. These
product runs are not a production custody grant.

## Executed source and output

Source checkpoint: `23e941899dede74e3bfb87f32b4a817edf7ac91c`, descended from
PR80 head `6245584115b68efaa463a1dd5ccd81b50295373f`. The subsequent test-only
login mock correction and this evidence installation do not change the watched
product sources. The capture checked the full 705-path source manifest before
and after every invocation. No source hashes were refreshed in old rows.

An owned, fresh loopback Paper 1.21.8-60 fixture used ports 29665/29675/29680 and
fill_area enabled. The exact public commands were:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six exited 0 with empty stderr and passed `checkStoryExecution`. Elapsed
milliseconds in the order above: 165394, 163752, 12294, 12243, 2097, 2138.
Their real stdout and manifests replace `d1b-product-stories.jsonl`; preceding
bytes remain unchanged at `23e94189:docs/evidence/reply-filter/d1b-product-stories.jsonl`.
The installed adapter jar and built jar had identical SHA-256
`217b7fe785d4106e9e3cf1c9ace184613ffa92741c096bfc029dcd42ab87298c`.
After cleanup, independent TCP probes found all three owned ports closed.

The original current-source test failed at its complete-manifest comparison,
including missing CustodyGuard/CustodyTransaction/HelperTaskCustody paths. After
installing the actual runs, the unchanged current-source assertion passed. The
full `node --test evals/test/d1b-product-evidence.test.mjs` then passed all seven
tests with zero failures/skips, including every unchanged historical source pin.
The first capture attempt failed before story execution because evals dependencies
were not installed (`ERR_MODULE_NOT_FOUND: yaml`); no failed output was promoted.
Installing the declared evals dependencies repaired that setup failure.

## Other executed checks and limits

- `repopt doctor . --run-probes --quiz`: PASS, 149 checks.
- Java `:test :custody:test`: successful Gradle exit. Adapter 1021 tests,
  zero failures/errors/skips; custody 479 discovered, zero failures/errors and
  142 opt-in native tests skipped. Those skips are NOT native qualification.
- `:custody:test --tests '*ExactWriterProvenanceTest'`: 12 tests, zero
  failures/errors/skips, using transformed synthetic writers on a TEST ledger.
- Initial full Java run failed two Node-backed cases because connector dependencies
  were missing and a queued-login test because its replacement Player mock had
  no world. Installing connector dependencies and supplying the replacement mock's
  real fixture world/location repaired those tests without changing production
  behavior or removing an assertion.

The carried `ExactWriterProvenance` component pins contiguous defining-class,
method and descriptor paths to a private mutation anchor, including hidden and
reflection frames. It is not installed by PaperCustodyBinder and does not close
operation footprints or completeness of native resource interpretation.

Production acceptance remains unmet. PaperCustodyBinder's candidate writer and
MonitorRuntime's independent qualification predicate still deny. Complete ordinary
item/default/registry interpretation, authoritative server/plugin/world/helper
registration, both chest halves/chunks, original helper equipment/reserve PDC,
instruction/action association and exact native writer footprints must compose
under one production admission before a genuine original-session native
commit/resume can pass. All equal-content/retained-alias/stale/missing/foreign/
in-flight negatives remain mandatory. No independent exact-head approval,
required hosted CI clearance or merge is claimed by this bounded increment.
