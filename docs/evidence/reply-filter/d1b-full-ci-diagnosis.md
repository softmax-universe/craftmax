# D1b full-dispatch diagnosis (Part of #71)

## Required invariant

No completion or merge until the assembled tree has truthful both-class product evidence, independent review, green exact-head CI, squash merge, and remote-main readback. A green PR-only workflow does not waive a failed full dispatch. Inherited failures remain failures; source inheritance is not a claim that main was executed successfully.

## Reviewed product evidence

Independent final proof/docs review at cc26a1dcf8281c9328d9b37fac26ea4806e044ad found no evidence-correctness blockers. Reviewer ran 48 evidence/story-map tests, 3 roof tests, generated tool-doc check, and independently checked complete historical 612-path and current 617-path manifests. All six current OWN05/07/20 x minor/adult records passed. Roof rates recomputed from wall times: minor140.6648/196.3714 and adult144.0718/196.5893 required/optional, above120/150 at150ms added RTT. Retained failures remain reported, including full local minds1313pass/1fail with ratio1.1008634645447248>1.10.

## Actual full CI result

Full workflow_dispatch https://github.com/softmax-universe/craftmax/actions/runs/48058787277 at exact cc26a1d FAILED. The automatic PR workflow48058665172 succeeded but skipped the scheduled/full-only jobs; it is not a substitute. Full-dispatch driver, minds, evals, adapter, connector, and physical regression jobs succeeded. Repopt dispatch48058799600 also succeeded. Full-dispatch failures below were read from actual failed logs, with independent source-diff diagnosis.

### Direct D1b integration bug fixed in this follow-up

Mutation baseline reached OWN05 but failed `roof requires advertised mc.fill_area`: only regression-gate-physical had enabled that capability. The stories/mutation job now enables CRAFTMAX_FILL_AREA at job scope for both complete catalog groups. The mutation harness copies process.env into each baseline/mutant/restored Paper environment, so every restart inherits it. Other matrix groups remain false. No product source or evidence manifest bytes changed.

New parsed-workflow regression failed before the configuration fix (actual undefined vs required expression), then passed. Combined workflow/mutation/current+historical evidence tests15/15 pass; generated tool docs and net diff whitespace checks pass. This is not a claim that the full physical mutation sequence passed: its new exact-head CI outcome must be read separately.

### Inherited failures requiring specialist remediation

Suggested mechanisms below are not waivers or mandatory implementation choices:

- Opening identity, all interaction transports and both policy kit variants: driver/conformance/opening.test.mjs:37-41 deep-compares the entire owner object across restart. Actual difference is delegation_epoch; DelegationCommands.java:16,24-25 generates in-memory UUID epochs. Both test and producer are unchanged from a211774. Delegation/opening owner should separate persistent identity/settings from intentionally invalidated authorization epoch. Do not preserve stale authority to satisfy equality. Policy kits correctly fail unexpected exits; do not relax their verifier. Actual optional/give equivalence passed in both policy variants.
- Survival, all advanced transports and both policy kit variants: driver/conformance/survival.test.mjs:80 expects protected but receives out_of_reach. BlockWorld.java:318 checks visibility before protection dispatch at249-261. These sources are unchanged from a211774. Survival owner should establish reachable/unobstructed geometry before the denial probe; retain reach negatives. Exact obstructing ray was not independently reproduced.
- Jobs/stories scorecards: evals/gate/run.mjs:12,17,26 requires an actual baseline ref, but shallow workflow checkouts in paper-conformance-shard and paper-stories-and-soak do not supply origin/main. Logs report zero metrics and unavailable-ref failure, not measured regression. CI/gate owner should fetch and pin the actual comparison commit; never substitute HEAD or bootstrap on missing history. Configuration defect is inherited from a211774.
- Team construction: evals/jobs/team-paper.test.mjs:80,112 reports needs-help/no_supported_frontier instead of done. Relevant build controller/test sources are unchanged from a211774. Build/team owner must inspect support observations and frontier selection while preserving exact hut and fair paired timing.
- Bridge-gap: driver/bench/golem.test.mjs:48-50 receives out_of_reach during prelude placement, then completeness assertion at17 sees9 rather than10 rows. Relevant sources are unchanged from a211774. Path-world owner should establish a valid reachable prelude; do not reduce row count or weaken reach checks.

## Suggested landing sequence

Route inherited blockers to their existing specialist owners or create prerequisite remediation cards, then integrate their fixes without overwriting sibling work, requalify every changed product-manifest byte through real execution, and rerun full exact-head CI. Obtain independent review of any new assembled tree before squash merge. PR27 must stay open while those gates are red; #71 remains open.
