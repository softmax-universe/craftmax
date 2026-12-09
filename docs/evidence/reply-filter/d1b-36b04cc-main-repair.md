# Main CI repair: current-source D1b requalification and fixture admission

## Required invariant

Keep the current-source D1b manifest test and all story thresholds intact. Retain
actual public CLI results for OWN05/07/20 under both authenticated classes; never
relabel historical output with new hashes. Fixed wire-load probes remain fixture
transport evidence, not Paper capacity or launch acceptance, and must not retry
refused actions or bypass Connector admission.

## Diagnosis

Main demo run 48278469827 failed the 70-round fleet retention test because the
fixture slept a fixed 11ms instead of checking the Connector's separate
connection/body deadlines. Timers can wake early; small populations can revisit
a body before its 55ms gap. The fixture now waits on the monotonic admission
deadlines within each exclusive connection shard. Single-body short rounds and
slower connection deadlines both fail against the original implementation and
pass after the repair. The reviewed census delta is confined to the fleet AST
and calls digest/count; classification, imports and send sites are unchanged.

The same run's evals-unit rejected the stale D1b manifest after CB-3 added
`driver/src/creative-build-job.mjs`. Main then advanced to
`36b04ccaa6535bd38da6ac8363c3bbcf62236559` (#163), changing additional watched
sources. A partial capture on the earlier base was discarded, not reused.

All three build transport shards also failed to import Connector's `ws` package
from the newly added CB-3 conformance case (job 148214445156 for WS). They now
install Connector dependencies before that suite, with a workflow regression
requiring the install on build shards. No suite, gate, timeout or limit is removed.

## Suggested mechanism used

Built the integrated main adapter and protection-fixture jars with Java21.
Started a fresh owned loopback Paper1.21.8 fixture with isolated state,
`CRAFTMAX_FILL_AREA=true` and ports30665/30675/30680. Used its actual
`demo/server.sh env` connection configuration. Ran serially:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six subprocesses exited0 with empty stderr and a passed story. The replacement
`d1b-product-stories.jsonl` retains their actual stdout, exit results and complete
638-path SHA256 manifest, measured before execution and verified after every
run. No watched source was edited during capture. The previous six records remain
unchanged in Git at `36b04cca:docs/evidence/reply-filter/d1b-product-stories.jsonl`.
Paper was stopped after capture. No live model/provider was selected.

Roof200 blocks/min at150ms added RTT:

| Class | Required | Optional |
| --- | ---: | ---: |
| minor | 144.21655980886987 | 195.14220179847808 |
| adult | 143.84469138096634 | 196.60892594240153 |

Required>=120 and optional>=150 floors, exact cells, stock conservation, private
shown receipts and matching audit checks remain unchanged. This is disposable
reference Paper evidence, not production-host or launch-scale qualification.

## Requalification after main advanced to 8df91b2c

Before landing, main's #166 changed `AreaWork.java` and `HelperBodies.java`,
invalidating the prior manifest. Rebuilt the integrated adapter and protection
fixture, started fresh isolated loopback Paper on the same ports, and reran all
six public commands above. Each subprocess exited 0 with empty stderr and a
passed story. The replacement records retain actual stdout and the complete
638-path manifest, verified unchanged after every execution. Paper was stopped.
The prior records remain in Git at `4cb7cb25`.

The subsequent integration of main `c57670c8` changed no watched manifest path.
Fresh Roof200 measurements at 150ms added RTT (blocks/min):

| Class | Required | Optional |
| --- | ---: | ---: |
| minor | 140.51870685438556 | 195.3028750013208 |
| adult | 143.35587331033614 | 196.97804422694912 |

No threshold, source check, suite or safety limit changed. Main also exceeded
its worker-note hygiene budget after new notes landed; redundant entries were
removed while retaining their fuller canonical guidance in the same file.

## Palette integration and current evidence

Main `f2a9c37f` (#148) subsequently added the build palette and changed watched
sources. Integration retains that main commit's actual six 641-path captures
byte-for-byte, not this repair's older 638-path results. Their fresh owned-Paper
provenance is documented in `../creative-palette.md#current-assembled-qualification`.
The unchanged current-source D1b regression passes on the combined tree. This
repair's captures remain historical at `d75802a8`; no output was rehashed or
relabeled. Duplicate Deck/daemon notes from the union merge were removed while
retaining equivalent guidance and the unchanged 4000-token cap.
