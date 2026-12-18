# Waterline protocol D1b requalification

The water-surface protocol extension changes selected D1b source bytes, so the
active exact-source acceptance required real new executions. Previous captures
remain unchanged in Git at base `196fa3f5f62942906d5b3e4386d99c2ad0201010`.

Production sources were frozen at `ec98bd4c7d5d583703e9a7e27a851815924be7b7`.
The Paper adapter jar was rebuilt with the pinned Java 25 toolchain. Six actual
Node 22 CLI subprocesses ran serially on a fresh owned loopback Paper 26.4-53
fixture, with fill_area enabled and ports 28665/28666/28675/28680:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six exited zero with empty stderr. The complete 790-path manifest selected
by the acceptance test was checked unchanged before and after each execution.
Only those six actual rows replace the active canonical capture; no hash-only
refresh or synthetic output was used. The focused D1b current-source acceptance
passed. The owned fixture was stopped after capture.

These are reference Paper product-story executions, not live-model waterline
behavior proof. Separate offline regressions passed: 10 WaterSurfaceFabricTest
cases, 27 OwnerSnapshotLoadedOnlyTest cases, both Rust water_grounding tests,
the complete Minecraft product Rust suite, and the planner prompt-budget test.
The fast regression gate passed all 135 measured metrics.

## Requalification after merging main f7175f96

The original waterline captures predated main's reflex core changes. Main's
new captures in #590 in turn lacked this branch's three changed schema/type
files. Neither capture was relabeled: the current artifact was replaced only
after six new serial public CLI executions against a freshly built Paper
adapter on the merged executable tree. Main's captures remain at
`d405e1cc:docs/evidence/reply-filter/d1b-product-stories.jsonl`, with a historical
exact-source regression against `dcf220bf`.

Using the same capture script, Node 22, isolated loopback Paper 26.4-53,
claim radius 16, max helpers 2 and fill_area enabled, all six exited 0 with
empty stderr, zero validation failures, and all 790 source files unchanged
before and after each execution. Wall seconds (minor/adult): US-OWN-05
167.721/164.289, US-OWN-07 12.775/12.499, US-OWN-20 2.328/2.269.
The fresh artifact was promoted byte-for-byte, and the current-source test
passed. Paper and the owner bridge were stopped afterward. Fresh Fabric
mock tests passed 38/38 and Rust water_grounding passed 2/2; these do not
claim live-model island completion.

## Requalification after merging main 7c359247

The prior worker's resolved integration was recovered and published unchanged
at `1f48d23f7`. Its canonical captures were stale, so six new serial public CLI
executions ran against that frozen executable tree on the owned Paper 26.4-53
fixture, using fill_area=true, claim radius 16 and max helpers 2. Every execution
checked the complete 815-path source manifest unchanged before and after running.
All six exited 0 with empty stderr and zero story failures. Wall seconds
(minor/adult): US-OWN-05 165.60/163.88, US-OWN-07 12.44/12.24,
US-OWN-20 2.16/2.24. Original output rows were published at `fd4130de`;
Paper and its owner bridge were stopped afterward. An initial attempt with the
server's default fill_area=false refused US-OWN-05 and was not promoted.
These are reference product-story executions, not live-model island proof.
Fresh Fabric mock tests pass 38/38, Rust water_grounding passes 2/2, the full
Minecraft product Rust suite passes, and the fast gate passes 135 metrics.
## Requalification after merging main at 28e2f2d6

Main changed `spec/v0.1/ops/mc.place.json`, so the prior current-source capture
was not relabeled. Its six actual executions remain at `fd4130de` against
`1f48d23f`, with a historical source regression. On frozen merged source
`28e2f2d6`, the Paper jar was rebuilt with Java 25 and six actual public CLI
executions ran serially on owned loopback Paper 26.4-53, fill_area=true, claim
radius 16, max helpers 2. Every execution checked all 815 source paths unchanged
before and after. All six exited 0 with empty stderr. Wall seconds (minor/adult):
US-OWN-05 165.03/163.17, US-OWN-07 12.82/12.44, US-OWN-20 2.16/2.19.
Actual stdout was promoted unchanged; no hash-only or synthetic refresh.
These are reference Paper product-story executions, not live-model island proof.

## Requalification after integration at 197778d8

Main's later source changes invalidated the active capture. Six new serial
public CLI executions ran against the frozen integration tree `197778d8`,
using owned loopback Paper 26.4-53, fill_area=true, claim radius 16 and max
helpers 2 on ports 28665/28666/28675/28680. The capture script checked all
825 selected source files unchanged before and after each execution. All six
exited zero, with empty stderr and no validation failures. Wall seconds
(minor/adult): US-OWN-05 165.879/163.722; US-OWN-07 13.063/12.406;
US-OWN-20 2.468/2.275. Actual output was promoted byte-for-byte. Previous
captures remain in Git and historical exact-source assertions are retained.
Fabric targeted tests, Rust water_grounding, full adapter test+jar, generated
types, note limits and all 166 doctor checks passed. These reference product
stories do not claim live-model waterline behavior or island completion.

## Requalification after merging main 6c148bee (#915)

Main's creative-approach deadline change (#915) altered adapter sources, so the
prior capture failed the exact-source D1b test in the merge queue. Six new serial
public CLI executions ran against the frozen merged tree (825 selected source
files, verified unchanged before and after each run) on owned loopback Paper
26.4-53 with fill_area=true, claim radius 16, max helpers 2, rebuilt Java 25
adapter jar. All six exited 0 with empty stderr and no validation failures.
Wall seconds (minor/adult): US-OWN-05 166.301/163.879, US-OWN-07 12.579/12.43,
US-OWN-20 2.362/2.334. The first attempt failed in 0.2s per run on missing
node deps (ajv) and was discarded; no hash-only or synthetic refresh. Actual
output promoted byte-for-byte; Paper stopped afterward. Reference product
stories only, not live-model island proof.

## Requalification after merging main 76d1c660

Main advanced again (clearAir/fountain/tree changes, adapter sources) and
invalidated the prior capture. Six new serial public CLI executions ran against
the frozen merged tree (825 selected source files, verified unchanged before
and after each run) on owned loopback Paper 26.4-53 with fill_area=true, claim
radius 16, max helpers 2 and a rebuilt Java 25 adapter jar. All six exited 0
with empty stderr and no validation failures. Wall seconds (minor/adult):
US-OWN-05 165.977/161.62, US-OWN-07 12.601/12.575, US-OWN-20 2.305/2.341.
Actual output promoted byte-for-byte; Paper stopped afterward. Reference
product stories only, not live-model island proof.

## Requalification on merged source bfdf09e9

Main's StructureQuery source changes invalidated the prior exact-source capture.
Six fresh serial public CLI executions ran against frozen `bfdf09e9` on owned
loopback Paper 26.4-53, rebuilt adapter jar, fill_area=true, claim radius 16,
max helpers 2, ports 28665/28666/28675/28680. All 825 source paths were checked
unchanged before and after each execution. All six exited 0 with empty stderr
and zero validation failures. Wall seconds (minor/adult): US-OWN-05
164.624/164.016; US-OWN-07 12.547/12.284; US-OWN-20 2.366/3.027.
Actual rows were promoted byte-for-byte. Prior captures remain unchanged in Git.
These are reference product-story executions, not live-model island proof.

## Requalification on merged source 0d9f565a

Main's placement-rails and natural-resource adapter changes (#908) invalidated
the prior exact-source capture. Six fresh serial public CLI executions ran
against the merged tree (826 source paths, verified unchanged before and after
each execution) on owned loopback Paper 26.4-53 with a rebuilt adapter jar,
fill_area=true, claim radius 16, max helpers 2, ports 28665/28666/28675/28680.
All six exited 0 with empty stderr and zero validation failures. Wall seconds
(minor/adult): US-OWN-05 164.672/165.31; US-OWN-07 12.6/12.426; US-OWN-20
2.268/2.323. Actual rows were promoted byte-for-byte. Prior captures remain
unchanged in Git. Reference product-story executions, not live-model island proof.

## Requalification on merged source a7379181

Main advanced past #979 (reflex-policy sources added to the manifest, #756).
Six fresh serial public CLI executions ran against the merged tree (827 source
paths, verified unchanged before and after each execution) on owned loopback
Paper 26.4-53 with a rebuilt adapter jar (adapter tests passed), fill_area=true,
claim radius 16, max helpers 2, ports 28665/28666/28675/28680. All six exited 0
with empty stderr and zero validation failures. Actual rows were promoted
byte-for-byte. Prior captures remain unchanged in Git. Reference product-story
executions, not live-model island proof.
