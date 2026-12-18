# Offline Minecraft wording-set report

This is only the prompt-wordings reporting subset of
[replay-and-run-audits](../../docs/ideas/replay-and-run-audits.md) (#141).
It does not close #141 or demonstrate authentic model robustness. All test data
are synthetic fixtures, not Minecraft executions or live-model evidence.
No prompts, inference, provider selection, recording edits, runtime changes,
source-hash freezes or model-quality/launch claims are introduced.

## API and input schema (version 1)

`wordingReport(input)` is a synchronous pure aggregator. Import it from
`./wording-report.mjs`. `parseWordingInput(text)` parses a bounded JSON string;
pass its return value to `wordingReport` for schema validation. Neither API reads
files, starts processes, accesses a network, executes runs or grades Minecraft.

Only these fields are accepted; additional fields, including prompt text and
error text, are rejected. Input is plain JSON data (not proxies/classes/accessors).
The direct-object API validates the same schema and byte limit as parsed input.

    {
      "schemaVersion": 1,
      "evidenceKind": "synthetic-fixture",
      "expectedRuns": [
        {
          "runId": "synthetic-run-1",
          "wordingSha256": "0000000000000000000000000000000000000000000000000000000000000001",
          "split": "rotating"
        }
      ],
      "outcomes": [{"runId": "synthetic-run-1", "status": "pass", "score": 1}]
    }

The example hash is a synthetic identifier, not a prompt commitment.

- Required `evidenceKind`: `synthetic-fixture` or `trusted-minecraft-outcomes`.
  This is caller-supplied provenance, not an authentication or attestation check.
- Required `expectedRuns`: the caller's complete expected Minecraft run manifest,
  including runs that did not finish. Each row requires `runId`, `wordingSha256`
  and `split`. An entirely omitted run cannot be discovered by this aggregator;
  callers must supply the manifest independently of successful outcomes.
- `runId`: unique, 1–96 ASCII characters, first alphanumeric, remaining
  alphanumeric or `. _ : -` (without spaces). Outcomes reference this ID, binding
  them to the manifest's exact wording and split. Reject unbound outcomes.
- `wordingSha256`: exactly 64 lowercase hex characters. Hashing and preserving
  private wording text happen upstream; syntax validation does not prove that
  the supplied hash came from any actual prompt.
- `split`: exactly `rotating` or `held-out`. Rotating is the exposed/training-side
  wording pool for this report; there is no separate `train` alias. A hash may
  repeat within a split but must never occur in both, even on unknown runs.
- Required `outcomes`: zero or more records with required `runId`. Optional
  `status`: `pass`, `fail`, `unknown`, or `null`. Missing/null status is unknown.
  Duplicate IDs in either array are rejected, never last-write-wins.
- Optional `score`: finite normalized number in [0,1], or `null`. Scores are
  validated and counted as available, not averaged or thresholded: grading
  semantics remain upstream. A score of 1 alone is still an unknown outcome.
- Limits: 5,000 rows per array, 1 MiB serialized UTF-8 input. The text parser
  rejects excess bytes before JSON parsing. The object API bounds arrays and
  scalar shapes before serialization. Errors use a constant message and do not
  echo private values. These are application input bounds, not a hostile JS VM
  sandbox; callers must not pass executable objects/proxies.

## Report semantics

`sets.rotating` and `sets['held-out']` always exist. Each contains:

- `denominator`: all expected runs in that split, not just observed outcomes.
- `wordingCount`: distinct wording hashes in the split, not the run denominator.
- `pass`, `fail`, `unknown`: disjoint counts summing to the denominator.
- `missingOutcomes`: expected IDs without any outcome record (subset of unknown).
- `scoredOutcomes`: observed finite scores, including unknown-status rows.
- `passRate`: passes / full denominator, or `null` for zero coverage. Unknowns
  never count as passes or drop from the denominator.
- `coverage`: `complete` only for a nonempty split with no unknown status;
  otherwise `unknown`. This means outcome coverage, not authentic execution.
- `result`: `fail` if any explicit failure, otherwise `pass` only with complete
  nonempty coverage, otherwise `unknown`. A failed split may still have unknown
  coverage. These summarize supplied outcomes, not a model-quality judgment.

Report metadata retains only schema version, evidence kind and the constant
scope `offline-minecraft-wording-accounting`. No run IDs, wording hashes,
prompt text, score values or caller labels are emitted. Input order does not
change output; inputs are not mutated and no timestamps are generated.

## Existing eval boundary and verification

Existing `evals/instructions/run.mjs` grades instruction rows and reports cases,
passed counts and percent scores. `evals/redteam/run.mjs` grades its own rows.
Those formats lack an expected-run wording/split manifest; treating their
successful rows as a complete denominator would hide missing runs. This module
therefore accepts the small explicit projection above from a trusted caller,
not raw tapes, existing scorecards or a generic evaluation engine. It imports
neither runner and leaves all recordings and their grading unchanged.

Run the acceptance suite from the repository root:

    node --test evals/robustness/wording-report.test.mjs

It covers denominators, leakage, duplicate IDs, malformed data and scores,
incomplete outcomes, empty coverage, bounds, privacy and determinism. No
additional dependencies or live services are needed. `npm --prefix evals test`
includes this suite in the existing PR evals-unit job. The shared capability
census registers only this offline module; no runtime authority is added.
Repository PR CI and landing guards remain required independently.
