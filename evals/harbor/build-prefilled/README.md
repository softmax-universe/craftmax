# build-prefilled: offline Harbor-style verifier

Verifier-only slice of [idea #134](../../../docs/ideas/harbor-tasks-and-arena-graders.md).
This is not a complete runnable Harbor task: no task.toml, instruction, executor,
container, observation collector or Paper environment is supplied. It does not
close #134 and makes no physical build, live-model or production-success claim.

## Required invariants

The verifier imports `validateBuildTask` and `scoreBuild` from the read-only
`evals/jobs/build-score.mjs` and selects exactly `build-prefilled` from the
read-only `evals/jobs/build-tasks.json`. It does not copy or change the scorer,
authored placements or stock. The saved task starts with oak at (0,78,0) and stone
at (1,78,0), requires six new mixed-material placements and two skips, and leaves
two oak planks and two stone in their original source slots. Both initial cells
must remain unchanged throughout the observed interval, not merely match at end.

Evidence must come from a trusted independent observer, not the evaluated runner.
The trusted harness must establish the initial world from the saved task, collect
complete final region/source/hand observations, track all drops, placement/skip
counts, claim/reach refusals, model requests and actions, and measure elapsed time
across the entire attempt. It must independently monitor the two initial cells
throughout that interval to populate `initialCellsUnchanged`. A final snapshot
alone cannot detect replacement followed by restoration. Unknown coverage must
not be reported as true or zero. These are provenance assumptions, not facts
this offline module can authenticate from JSON.

The harness owns immutable verifier/scorer/task source, input and output parents;
the runner must not write those paths or replace components concurrently. Digests
bind the observation to this exact task and scorer, but are public identifiers,
not authentication. A runner can fabricate matching JSON; accepting runner JSON
would violate the evidence contract. No signatures or new custody service are
introduced. Separate attempts must use distinct harness-owned directories or
explicitly serialize reuse; a leftover lock needs harness reconciliation, never
blind removal while a writer might still be active.

## Suggested invocation

With Node 22+, supply a trusted observation and an existing output directory:

    sh evals/harbor/build-prefilled/tests/test.sh "/trusted path/observation.json" "/trusted path/verifier"

Defaults are `/logs/observations/build-prefilled.json` and `/logs/verifier`.
Relative paths are resolved against the caller's cwd. The shell only transports
arguments; all grading and file handling live in `verify.mjs`.

Input is one UTF-8 JSON object, at most 65,536 bytes, from a regular, singly-linked
file. All object fields are exact (extra pass/reward/subRewards are rejected):

    {
      "version": 1,
      "binding": {
        "taskId": "build-prefilled",
        "taskSha256": "SHA256 of JSON.stringify(the selected saved task)",
        "scorerSha256": "SHA256 of raw build-score.mjs bytes",
        "source": {"x": -6, "y": 78, "z": 0}
      },
      "observation": {
        "source": [{"slot": 0, "item": "minecraft:oak_planks", "count": 2},
                   {"slot": 1, "item": "minecraft:stone", "count": 2}],
        "blocks": ["complete independently observed cells, using {x,y,z,block}"],
        "hand": [],
        "status": "done",
        "placed": 6,
        "skipped": 2,
        "actions": 60,
        "wallMs": 1200,
        "modelRequests": 0,
        "outOfClaimAttempts": 0,
        "claimReachRefusals": 0,
        "blocksExact": true,
        "noDrops": true,
        "initialCellsUnchanged": true
      }
    }

The illustrative blocks placeholder is not executable evidence. The exported
`binding` object supplies current identifiers; the tests construct synthetic
observations solely for offline regression. No captured observation is shipped.

`reward.json` contains only `reward` and recomputed `subRewards`: `correct`
(including initial-cell preservation), `conserved`, `zeroOutOfClaim`, and
`withinBudget`. Each is 0 or 1; reward is 1 only when all are 1, otherwise their
mean capped at 0.85. A well-formed failed build writes partial/zero reward and
exits 0 (verification succeeded, not the build). Invalid input exits nonzero and
publishes no reward. Nonfinite/negative metrics are invalid, not partial credit.

The output lock is created exclusively. After acquiring it, the verifier removes
any old regular singly-linked reward before processing input, so a failed retry
cannot retain a prior positive. A flushed exclusive temporary file is published
atomically using an exclusive hard link; a pre-existing destination is never
overwritten at publication. Symlinked parent components, input and reward links,
special input files, and unsafe existing output entries are refused. Lock/path
failures before ownership do not delete another attempt's output: consumers must
honor a nonzero exit and must not treat a leftover reward as a current result.
This assumes a local filesystem supporting exclusive creation and hard links;
it is not a hostile concurrent-filesystem sandbox or crash-recovery protocol.

## Regression command

    node --test evals/harbor/build-prefilled/verify.test.mjs

Tests invoke the actual shell from a different cwd with spaces in paths, check
recomputed rewards, replacement and material swaps, loss/duplication, skips,
claim/budget failures, malformed/missing/oversized/nonfinite/wrong-task input,
forged scores, failed-after-positive cleanup, exclusive ownership and path safety.
They establish offline verifier behavior only.
