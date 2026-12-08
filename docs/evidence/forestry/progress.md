# Forestry candidate — not shipped

PR #47 remains draft. This is an incomplete implementation, not acceptance evidence.

Current real Paper fixture: `CRAFTMAX_FORESTRY_PAPER=1 node --test evals/jobs/forestry-paper.test.mjs`
using an owned disposable Paper 1.21.8 server and ordinary helper wire acts.
RCON prepares a raised-soil ledge so the original root support is actually visible;
ordinary flat-ground buried soil cannot be inferred by the classifier.

The latest executed fixture cut all five oak logs and recovered all four dirt
scaffold blocks through actual `mc.dig`, with the ledger empty and inventory
containing five oak logs, four dirt and the carried oak sapling. It then refused
replanting because the original soil was occluded from the cleanup stance
(`original-soil-changed`). A subsequent change returns to the last confirmed cut
stance for a fresh planting scan when soil is omitted. That change is NOT yet
physically verified. The fixture's contradictory base-air assertion was corrected.
Physical interruption/resume and independent scaffold world assertions remain to add.

An independent cold review requested changes on the current candidate:

- Pause during scaffold-support discovery can leave `tree` set before
  `scaffoldPlan` exists; pause/resume can then copy undefined. Do not treat a
  classified tree as a fully initialized access plan. Add a regression with a
  six-log oak and omitted discovery support (-3,63,0).
- Cancel followed by pause before Stop acknowledgement overwrites cancellation
  with pause, allowing resume to harvest again. Make cancellation monotonic and
  regress both command orders.
- Multi-view cut coverage can retain earlier air when a cell changes to glass
  and is omitted in later views. Positive old observations are not atomic
  current build-protection evidence. Resolve this without x-ray or inventing air.
- Wide preflight must also claim-check staging waypoint base+(-4,0,0) before any
  placement. The dispatch guard refuses the out-of-claim move, but currently only
  after the first dirt placement. Regress claim min.x=-3.

The review ran all 40 targeted forestry tests successfully, but did NOT approve.
The full minds suite passed on an earlier safety revision, before the final
wide-platform and replant-stance edits. Full adapter Gradle tests passed after
installing connector dependencies. Required final exact-head test gates remain.

PR CI on ef3790e88893a899fd39c94ec4bead85bb4f27f6 passed physical regression,
regression-gate, adapter/minds units, Paper smoke and hygiene, but evals-unit and
aggregate demo failed: D1 story source fingerprints are stale after changes to
minds/core and adapter Java. Re-run `evals/stories/d1-evidence.mjs` against owned
Paper only after source/docs under its fingerprint paths are final. Never merely
rewrite the hashes. Fourteen real both-class public CLI invocations are required.

Still required: address cold-review findings, complete physical forestry proof
including interruption and matching sapling, rerun full test gates, regenerate
real D1 evidence, obtain exact-head independent approval, mark proposal/index
shipped, green PR CI, and merge the same PR #47. Do not count generic regression
CI or simulated block-world tests as forestry acceptance.
