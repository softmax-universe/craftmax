# Colympics reset-proof offline API

This is only the paired-outcome comparison slice of [idea #130](../../docs/ideas/colympics-and-village-challenges.md).
The idea remains open: no event catalog/12-event port, village jobs, new acts,
runner, live models, or Paper qualification ships here. This API does not run or
reset a world and is not a regression score or launch gate.

## Required invariant

`comparePaired(input)` in `paired.mjs` compares one event's left and right arms
only when their trusted starting snapshot SHA-256 digests match and all bindings,
clocks and independent outcomes are valid. Refusal returns `status: 'refused'`,
`comparison: null` and error codes. Unknown is never a pass, a loss, or a tie.
A confirmed world failure (`outcome: 'fail'`) remains a failure, including when
both arms tie on failure. Collector/execution errors, skips and missing outcomes
remain unknown rather than receiving a score. Raw bounded JSON arms survive
validation failures unchanged in `arms[].raw`; malformed non-JSON/over-limit
inputs are refused before a copy can be retained (the caller retains originals).

The caller is trusted host code, not a model. It must independently collect the
starting world and result, bind both to the event/actor/policy/run, and provide
its separately held expected identities in `bindings`. Do not accept policy
self-reports or give a policy access to this trusted input channel. A matching
hash proves byte equality of the supplied snapshots, not collector authenticity,
world completeness, a physical reset, or success. `source: 'trusted-world'` is a
schema discriminator, not authentication. The API cannot authenticate arbitrary
JSON; it does not introduce signatures or a new evidence custody subsystem.

## Input and output

All fields below are required, unknown fields are rejected:

    {
      eventId: 'cargo',
      timeBudgetMs: 600000,
      bindings: [leftBinding, rightBinding],
      arms: [leftArm, rightArm]
    }

A binding is `{eventId, actorId, policyId, runId}`. IDs are 1–128 ASCII letters,
digits, underscores, dots, colons or hyphens, starting with a letter/digit.
Two distinct run IDs are required; actor/policy identities may be the same for
repeat runs. Each arm is:

    {
      binding,
      start: {binding, sha256},
      status: 'completed',
      elapsedMs: 500,
      evidence: {
        source: 'trusted-world', binding,
        outcome: 'pass', observedAtMs: 499
      },
      error: null
    }

`sha256` is 64 lowercase hexadecimal characters, computed over exact starting
snapshot bytes by the collector. Use Node `createHash('sha256').update(bytes)`
and `.digest('hex')`, the same raw SHA-256 representation used by replay world
envelopes. Existing counterfactual `trial-world.mjs` grades its own saved-world
observations/idle cases; this comparator does not replace that runner or pretend
its structured snapshot projection is a byte-exact starting capture. No existing
exported general-purpose starting-snapshot byte hasher was available to reuse.

Arm status is `completed`, `failed`, or `skipped`; error is null or a nonempty
string; evidence may be null (unknown). An outcome is `pass`, `fail`, or `unknown`.
Only error-free completed arms with valid independently collected pass/fail
outcomes compare. Binding equality is checked at arm, start, and outcome against
the host's expected binding. Budget is an integer 1–600000 ms; elapsed time and
observation time are nonnegative safe integers, with observation <= elapsed <=
budget. Times are collector-observed offsets since the bound run began, not
policy estimates. Exceeding any limit refuses comparison rather than awarding a
win to the other arm.

A comparison returns `status: 'compared'`, the event ID, both arm reports, and
`comparison: {left: 'win'|'loss'|'tie', right: ...}`. Pass beats fail; equal known
outcomes tie. Runtime is bounded by 10000 expanded JSON nodes, depth 16 and
262144 UTF-8 bytes of strings/keys. Functions, getters, cycles, sparse arrays,
nonfinite numbers and lossy JSON types are refused; use parsed plain host data.
There is no I/O, wall-clock polling, action dispatch or model call.

## Offline verification

    node --test evals/colympics/paired.test.mjs
    npm --prefix evals test

Tests write and hash actual temporary snapshot files: identical bytes compare,
CRLF versus LF rejects. They exercise all identity boundaries, budget violations,
failed prefixes, missing/skipped/unknown outcomes and malformed/bounded inputs.
These are offline fixtures, not native-world evidence. The suite is included in
the existing evals test command/CI; no separate full runner is added.
