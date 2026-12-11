# Recorded action-stall audit

From the repository root, after `npm --prefix driver ci`:

    node evals/audits/run.mjs action-stalls /explicit/local/private-wire.ndjson

This reads an existing privacy-projected WireLog v1 file and writes one deterministic
JSON summary to stdout. It never collects logs, connects to Paper/models, uploads,
executes actions, retries work, or changes policy. No credentials are needed. There
is no output-file option; the tool never opens a file for writing. Do not redirect
stdout over your evidence file (the shell would truncate it before the CLI starts).

Required invariants:

- Only dispatched `mc.dig`, `mc.place`, `mc.take`, and `mc.store` enter the denominator.
  Each `(session, server, generation, body, action ID)` is counted once. Duplicate
  dispatches remain uncertain, not additional successes or additional attempts.
- `observedBadFraction` is validated `rejected` plus `failed` receipts divided by
  ALL counted dispatches. `flagged` means strictly greater than `threshold: 0.5`.
  Empty evidence has a null fraction and is not flagged; exact half is not flagged.
- `outcomes` separates done/rejected/failed from missing, ambiguous, invalid,
  redacted, error, cancelled, timed-out, before-dispatch and duplicate-dispatch
  evidence. Only done/rejected/failed are complete classifications. Incomplete,
  nonflagged evidence is NOT a healthy-run verdict. Empty completeness is vacuous
  and says nothing about activity outside the supplied evidence.
- Receipt joins follow the existing `ReportSnapshot` issuance/root-receipt contract
  and `validProjectedResult` validation, with body explicitly part of this audit's
  identity. The audit retains contradictory outcome states as uncertainty where
  `ReportSnapshot` instead refuses the snapshot. A null-body receipt must resolve
  uniquely among ALL operations issued under its session/server/generation/ID,
  including excluded operations. A pre-dispatch receipt is never discarded to
  make a later receipt look unique. Invalid framing/causal links are refused.
- Coordinate targets require explicit safe integers within the wire coordinate
  bounds in args.x/y/z and an unredacted, unique dispatch. Targets deduplicate
  within session/server/generation/body only, across operations. The aggregate
  sums scoped distinct counts: identical coordinates in separate scopes count
  separately. `repeated` is known dispatches minus distinct targets;
  `maxDispatchesPerTarget` is the largest scoped target frequency. These are NOT
  unique physical cells: the log does not carry world/dimension identity. Missing,
  hashed, string, fractional, out-of-bounds or redacted coordinates stay unknown.
- `done` is receipt completion, not proof of physical progress, usefulness or
  no-effect. `noOpCount` is always null with reason
  `not_observable_from_wire_receipts`. Rejections do not prove physical no-effect.
- Output exposes only numeric aggregates, fixed enums, booleans/null and SHA-256
  scope digests, not raw rows/IDs/bodies/servers/arguments/coordinates/text/paths.
  Digests are stable pseudonyms, not a guarantee against guessing known identities.
  Coverage is explicitly limited to supplied evidence; this is not a launch gate.

Suggested mechanism and API:

    import { auditActionStalls } from './action-stalls.mjs';
    const report = auditActionStalls(projectedRows);

The pure API validates session/causal framing and monotonic per-session timestamps,
without mutating its input. The CLI reads one regular non-symlink file through a
read-only descriptor, with fixed limits of 16 MiB total, 100,000 rows and 1 MiB per
row. It requires UTF-8 NDJSON with a final newline (zero-byte empty input is valid),
refuses blank rows and checks file metadata around a bounded read. Bad input and
usage produce only `Invalid action-stall evidence.` on stderr and exit 2. Valid
reports exit 0 whether flagged or incomplete: inspect the JSON, not the exit code,
for diagnostic findings. The command is deliberately not wired into a new gate.

Acceptance (authored fixtures, NOT measured production stall rates):

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test evals/test/action-stalls.test.mjs
    node --test ops/report/report.test.mjs connector/test/wire-log.test.mjs
    npm --prefix evals test

Every new CLI test child preloads the no-network guard. Do not blanket-guard the
existing report/wire-log suites, which intentionally exercise loopback servers.
Parent issue #141's world/fork/prompt/deadline/red-team/goal-serving work is outside
this diagnostic. Existing final-world replay is unchanged.
