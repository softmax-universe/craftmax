# D1b watchdog integration requalification

Main `72b78a9c` failed `evals-unit` because #264 changed
`driver/src/creative-build-job.mjs` without refreshing the current-source D1b
captures. That was the only mismatch in the 790-file manifest. No runtime code,
acceptance assertions, or prior outputs were changed to make the check pass.

Six actual serial public CLI executions on the `72b78a9c` executable tree,
using a freshly built adapter and an isolated disposable Paper 26.4 server,
exited 0 with empty stderr. All 790 source files were checked unchanged before
and after every invocation. The pre-watchdog captures remain retrievable at
`209e5e10:docs/evidence/reply-filter/d1b-product-stories.jsonl`; the historical
regression verifies their complete original manifest against that revision.

Command: `node docs/evidence/reply-filter/d1b-watchdog-capture.mjs` with
`demo/server.sh env` exports, claim radius 16, maximum helpers 2, and
`CRAFTMAX_FILL_AREA=true`. The fresh output was promoted unchanged to
`d1b-product-stories.jsonl` only after all six validations passed. No live LLM.

Wall seconds (minor / adult):

- US-OWN-05: 164.549 / 163.566
- US-OWN-07: 12.571 / 12.473
- US-OWN-20: 2.269 / 2.282

The capture reports six invocations and zero validation failures. The server
and owner bridge were stopped after capture. These are the three selected
product stories for both classes, not full product readiness or launch proof.

## Requalification after Fabric flight (#488)

Main `b7261d9b` failed `evals-unit` because #488 changed
`adapter/.../core/BodyPort.java` and `TaskRunner.java` without refreshing the
current-source D1b captures (the only two mismatches in the 790-file manifest).
No runtime code or acceptance assertions changed. The post-watchdog captures
remain retrievable at
`cf2bf4ee:docs/evidence/reply-filter/d1b-product-stories.jsonl`; a historical
regression (`72b78a9c`) verifies their complete original manifest.

Six actual serial public CLI executions on this tree (freshly built adapter,
isolated disposable Paper 26.4, same capture script and settings as above, no
live LLM) exited 0 with empty stderr and all 790 source files unchanged before
and after each. Wall seconds (minor / adult): US-OWN-05 167.771 / 164.368,
US-OWN-07 15.499 / 14.385, US-OWN-20 4.231 / 3.99. The capture was
promoted unchanged to `d1b-product-stories.jsonl`.

## Requalification after reflex/navigation integration (#569)

Main `dcf220bf` still failed the current-source assertion after #569 changed
adapter core sources including `AreaWork.java`. The retained captures were
correct for their original `b7261d9b` executable tree, not current main. They
remain verbatim at `f3ccd9b35:docs/evidence/reply-filter/d1b-product-stories.jsonl`;
the historical regression now verifies that complete original source identity.

Six actual serial public CLI executions on the `dcf220bf` executable tree used
a freshly built adapter, Node 24, and isolated disposable Paper 26.4 with the
same capture script and settings above. All exited 0 with empty stderr; all 790
source files were unchanged before and after each invocation. No runtime code
or acceptance assertions changed, and no old output was rehashed.

Wall seconds (minor / adult): US-OWN-05 167.991 / 165.842,
US-OWN-07 15.731 / 14.130, US-OWN-20 2.612 / 2.286. The capture script reported
six invocations and zero validation failures. Its fresh output was promoted
byte-for-byte to `d1b-product-stories.jsonl`. Both the owner bridge and Paper
were stopped afterward. These remain selected three-story/both-class product
captures, not full product readiness or live-model qualification.
