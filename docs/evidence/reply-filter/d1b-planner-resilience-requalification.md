# D1b planner resilience integration requalification

Required invariant: retain real current-source CLI executions, not rehashed prior
outputs, with the complete source manifest and all existing assertions unchanged.

On `44346b172727aa6ec41b397665684f4b28c66d4c`, built the adapter jar and ran
all six ordinary public CLIs serially against an owned disposable loopback
Paper 26.4 server (native 30666, owner bridge 30665, RCON 30675, adapter 30680),
with `CRAFTMAX_FILL_AREA=true`. No live model was selected. Each command exited
0 with empty stderr, one passed story, zero failures and zero skips:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

Actual stdout/stderr, exits, commands and the complete 790-path source manifest
are retained in `d1b-product-stories.jsonl`. All manifest bytes were verified
unchanged after execution. The historical watchdog-qualified artifact remains
in Git at `cf2bf4ee:docs/evidence/reply-filter/d1b-product-stories.jsonl` and is
independently checked against that revision by the historical evidence test.
No recorded output was relabeled with a new hash. No runtime source, launch
threshold, acceptance assertion or required gate was weakened.

Stopped the owned Paper and bridge after capture. This is physical qualification
of these three stories for both authenticated classes, not full product readiness,
launch proof or live-model reliability proof.
