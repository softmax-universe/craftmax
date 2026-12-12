# PR263 current-main integration

Main advanced to `dc9a64a7` while PR263 awaited human adjudication of the non-required GitGuardian false positive. This introduced a canonical D1b recording conflict. Both parent recordings remain byte-identical in `d1b-pr263-a6bfba88-product-stories.jsonl` and `d1b-main-dc9a64a7-product-stories.jsonl`, with historical full-manifest tests. Canonical output is not rehashed historical output.

Required invariant: real successful public commands against unchanged current source; complete original stdout/stderr, exit status and source manifests; unchanged acceptance and physics guards.

The merged adapter passed 1087 Java tests (zero failures/errors/skips) and built its jar. `repopt doctor . --run-probes --quiz` passed 161 checks after retaining current main's de-duplicated worker/judge notes instead of union-reintroducing superseded notes. Main's linked runbook instructions remain active.

On 2026-12-11 all six public commands executed serially on an owned disposable loopback Paper 1.21.8 server (29865/29875/29880, survival helper, fill_area enabled), through `d1b-pr263-capture.mjs` using Node 24.12.0. Every invocation exited 0, empty stderr, passed `checkStoryExecution`, and retained an identical complete 731-file manifest verified before and after execution:

    US-OWN-05 minor: 163.817 seconds
    US-OWN-05 adult: 162.908 seconds
    US-OWN-07 minor: 12.171 seconds
    US-OWN-07 adult: 12.183 seconds
    US-OWN-20 minor: 3.065 seconds
    US-OWN-20 adult: 2.186 seconds

Fresh output was promoted to `d1b-product-stories.jsonl`. No behavior or thresholds were changed to resolve the conflict. This is scripted native Paper evidence, not live-model accuracy.
