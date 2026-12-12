# D1b requalification for the Paper 26.4 upgrade

Required invariant: canonical D1b rows qualify the actual current product source.
Main `77167dbf` rows (Paper 1.21.8) are retained byte-for-byte as
`d1b-main-77167dbf-product-stories.jsonl` and validated against that Git object.

The upgrade changes `plugin.yml` (api-version 26.4), `driver/src/owner.mjs`
(tick_end default) and `evals/stories/villager.mjs`. Six fresh public CLI
executions (US-OWN-05/07/20, minor and adult) ran against an owned disposable
Paper 26.4 build 53 fixture with a ViaProxy 3.5.0 owner bridge. All exited 0 with
empty stderr and passed `checkStoryExecution`; the source manifest was unchanged
before and after. Throughput, conservation and exact-cell thresholds are unchanged.
