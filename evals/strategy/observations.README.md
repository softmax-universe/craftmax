# Trusted milestone fixtures → advisory strategy episodes

`test/observations.mjs` is an offline Minecraft fixture adapter, not a runtime
observation producer. Keeping the implementation under the fixture test directory
avoids registering a new runtime module or editing shared capability registries.
It imports the existing `DecisionPrinciples` unchanged. Nothing imports this
adapter from the scheduler, connector, action executor or Paper plugin. No model,
strategy engine, inferred alternative, action or live inference is introduced.

Required invariant: missing, conflicting, stale or foreign evidence cannot become
zero progress or update strategy memory. `trusted:true` is a caller assertion, not
a signature or authentication mechanism. Supply plain fixture data and fresh
trusted host context; never deserialize player/model text as trusted measurements.

## Input contract

Each snapshot has exactly these fields:

    {owner, world, body, job, principle, actor, delegationEpoch,
     trusted:true, milestone, day, resources, goal}

IDs use `[A-Za-z0-9_:-]` (1..96 characters). `milestone`, `day` and counts are
integers in 0..1e9. Resource totals must also be <=1e9. `resources` is 1..64
explicit `{kind:'inventory'|'stall', container, item, count}` entries. Each
(kind, container, item) tuple must be unique. Aggregate multiple slots of the
same item in the same container in the trusted producer, not in this bridge.
Include explicit zero counts: an absent entry is unknown, not an empty stack.
`goal` is `{id, count}`: a measured cumulative counter in stable integer units,
not an estimated fraction, target prose, threat score or task-success claim.

A pair must have identical owner/world/body/job/principle/actor/delegation epoch,
resource tuple set and goal ID, adjacent milestone numbers and nondecreasing day.
Resource delta is exactly after-total minus before-total across the explicitly
selected inventory/stall entries. Thus transfers within the selection net to
zero; this measures net stock, not gross production or causal attribution. Goal
delta is after-counter minus before-counter (signed, including measured loss).
Do not compare changing selections or units. Counts/sums within the bounds have
exact integer arithmetic; no clamping, rounding or default zeros are used.

`milestoneEpisode(scope, before, after, context)` returns `{status:'known',
episode}` or `{status:'unknown'|'refused'}`. The episode uses `milestone:N` as ID,
N as the existing store's cycle, and only its unchanged structural fields.
Context extends the existing store contract with `body`, `job`, `principle`, and
`milestone` naming the current measurement. Owner snapshots use
`delegationEpoch:null`. Delegate snapshots require the same current epoch on
both sides and valid adult/explicit-minors delegation in fresh context. Epoch or
actor changes cannot span an interval, even if both epochs were valid.

## Store integration and reopen

Suggested fixture mechanism:

1. Project an initial adjacent pair with `milestoneEpisode`; require `known`.
2. Construct `DecisionPrinciples` with `{resourceFloor:0, goalFloor:0}`: even
   +1 in integer stock/counter units is healthy progress. The bridge rejects
   nonzero floors rather than applying the generic store's default +1 tolerance.
   Explicitly seed it using the resulting episode and
   deliberate host rationale/alternative via its existing `add()` method.
3. Construct `new TrustedMilestones(scope, store, initialAfterSnapshot)`. It owns
   a detached store copy and one body-scoped measured baseline. The baseline
   must match the store's last cycle/day and a known principle/job.
4. Call `observe(before, after, freshContext)` at milestones. In addition to pair
   validation, before must exactly match the retained baseline (resource ordering
   is irrelevant). Duplicate/backward milestones return `stale`; gaps/conflicting
   baseline data return `unknown`. Refusals never move the cursor or write the
   store. A valid later retry may supply corrected trusted evidence. An actually
   missing interval cannot be skipped to manufacture a stasis window; explicitly
   start a new host-seeded fixture/store instead of resuming across the gap.
5. Persist `snapshot()` explicitly using the fixture host's existing checkpoint
   mechanism. Reopen with `TrustedMilestones.restore(checkpoint, scope)` and
   fresh authority. This envelope retains the scope, raw baseline and unchanged
   store evidence/window. No context/delegation authority is persisted. There is
   no adapter file writer, timer, automatic reload or action replay. The host
   owns bounded JSON I/O, path handling and single-writer exclusion. Store-only
   save/load cannot preserve the bridge's body scope and measurement baseline.

The wrapper forwards accepted episodes to the unchanged store. Positive stock or
goal progress retains exact evidence/cursor but clears the advisory stasis window
through the store's validated snapshot/restore API. Thus declining +2,+1,0 cannot
revise after only one stagnant interval. Three declining nonpositive stock/goal
intervals revise only to a supplied alternative; absent
an alternative the store retires. Healthy resource or goal progress does not
revise. `recommend()` remains advisory and rechecks fresh body/owner authority.
A revised/retired bridge can reopen for inspection; it does not automatically
seed measurements for a new job/principle. Establish a new explicit host fixture.

## Verification and limits

    node --test evals/strategy/observations.test.mjs minds/strategy/test/principles.test.js

The path-scoped `strategy-observations` workflow runs this same offline command.
Fixtures exercise signed deltas, depletion/healthy progress, duplicate/backward
milestones, malformed/oversized/missing/conflicting evidence, foreign scope/job,
Stop/owner absence/delegation changes and disk checkpoint reopen.

This does not qualify Paper-backed observations, real helper allocation,
production scheduling/persistence, rising-threat policy inference, or the idea's
outstanding multi-day physical acceptance. No fabricated physical evidence is
used or claimed. Reference: `minds/strategy/README.md` and
`docs/ideas/robo-cortex-strategy-layer-decision-principles.md`.
