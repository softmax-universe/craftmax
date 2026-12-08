# D1b merchant/replay integration (Part of #71)

## Required invariant

Both required owner-only `mc.give` and optional native `mc.trade` remain intact on the assembled tree. Preserve every product assertion, security gate, historical failed execution and source identity. Completion still requires independent exact-final-head approval, green full exact-head CI, same PR27 squash merge, and remote-main/#71 readback. No merge is claimed here.

## Integration and executable verification

Integrated main 5fade0283268bd01d86c909c1574d62f373251fa into prior reviewed head 97b2d8f5453700d565cbdd55496a00118b777ab0 as merge 1cd16f3. Resolved the eight contract/type/docs/test conflicts as the union of both operations; regenerated driver/SDK declarations and tool reference. Independent integration review found the remaining operation-count assertion still expected 32; the focused schema suite reproduced 33 != 32. Fixed the assertion to 33 and reran successfully. No sibling trade registration/example/evidence was discarded.

Historical six-row evidence at 97b2d8f is copied verbatim to `d1b-97b2d8f-product-stories.jsonl` and verified against that revision's original Git bytes. Current `d1b-product-stories.jsonl` comes from six new real public CLI processes, not hash replacement. `d1b-5fade02-product-processes.log` retains process exits/timing. All six OWN05/07/20 x minor/adult exit 0, empty stderr, with complete 625-path manifest matching assembled source. The two roof modes retain exact-cell/source/inventory/audit/receipt/display assertions and 150ms added RTT:

| Class | Required blocks/min | Optional blocks/min |
| --- | ---: | ---: |
| minor | 144.29675469025284 | 196.55604670345159 |
| adult | 144.7702905067129 | 196.55828314821554 |

Approved product floors remain 120/150; typed-build engineering budget is separate and unchanged.

Executed checks: full Java Gradle test/jar succeeds (605 tests, zero failures/errors/skips); driver full suite 1682 pass/1 existing skip; AIDE evidence 42 pass/4 existing skips; driver typecheck and regenerated artifact checks pass. Focused historical/current evidence plus exhaustive security provenance passes. Merge-union notes were split into sections and duplicate text consolidated without raising hygiene caps; current doctor --run-probes --quiz passes 125 checks, zero errors/warnings.

## Security boundary

`d1b-security-provenance.md` and `evals/test/d1b-security-provenance.test.mjs` account for every scalar in the line flagged by GitGuardian incident 42747904. All 621 high-entropy values are recomputed SHA256 of original source at a7d7202; remaining values are public failed-story metadata. No real credential is present on that reported line. Exact private detector substring is not exposed by GitHub. GitGuardian classification/readback still requires its supported authorized workflow; neither this document nor passing provenance test changes that incident.

## Suggested remaining mechanism

Fresh full evals pass 628 with one existing skip (629 total), census 33/33, and required-give Paper exam 4/4 with zero skips; owned Paper stopped afterward. The initial give invocation without the explicit environment opt-in skipped all four and is not counted as physical proof. The explicit `CRAFTMAX_GIVE_PAPER=1` rerun supplies the passing physical record. Obtain blind-first exact-head review, push/read back the final head and dispatch full `demo.yml` plus hygiene CI. Resolve GitGuardian through its authorized false-positive workflow with the exhaustive proof. Only merge after all acceptance gates are met; do not close #71.
