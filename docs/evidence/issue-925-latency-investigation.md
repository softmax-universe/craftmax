# Issue 925: first-action latency investigation (incomplete)

Status: diagnosis only. No product fix or live acceptance is claimed.

## Verified evidence

- Reported CraftMax revision: `6a00fdd4681fe84787b612d3fb8b4c933b0b6f39`.
- Training run: `2026-12-17T19-24-33.192Z`, adaptive suite, flat world;
  training revision `624f9f05ffb3b0b8b64cc2910c0ea80dd1dcc730`.
- Dashboard run record for `stone-fountain` reports first reply at 177 ms
  and first action at 20,392 ms. The action budget is 20,000 ms.
- Condensed trace records prompt submission at `1797535664879`, admission at
  `1797535665052`, and first action (`mc.fill_area`) at `1797535685271`.
  Their prompt-to-action difference is 20,392 ms.
- The later out-of-reach placement retries occur after the first action;
  they cannot explain the initial first-action delay.
- The existing test `gaze_grounded_small_builds_skip_planning_before_first_action`
  passes at the reported revision. It asserts prompt guidance, not wall-clock
  inference latency or physical execution. Thus it does not reproduce this bug.

## Local verification

`cargo test -p craftmax-minecraft-product --test build_speed gaze_grounded_small_builds_skip_planning_before_first_action`

Result: 1 passed, 0 failed. Existing unused-import warning in `src/lib.rs`.
Local Java is unavailable (`java: command not found`); no headless Fabric run
has been launched in this workspace.

## Required next evidence

1. Obtain the full native model/query trace between admission and first action
   (the condensed dashboard trace omits these rows). Determine whether the
   delay is one inference, repeated queries/planning, transport, or dispatch.
2. Reproduce using an owned isolated Fabric 26.4 + Flightdeck environment and
   preserve observer scorecard plus full trace. Do not interrupt shared runs.
3. Tie a regression test to the demonstrated cause before changing product
   behavior. Prompt-contract tests alone are not live latency acceptance.
4. Preserve the current latency gate. Do not raise budgets or treat the
   392 ms overrun as measurement noise without evidence.
5. Land only after independent review and exact-head required CI pass.

No cause has yet been established. The planner batching path is a hypothesis,
not a verified defect. No PR, independent review, or landing exists.

## Trace-access blocker (second worker run)

The existing read-only dashboard serves only the condensed trace:
`craftmax-train/src/dashboard.mjs:561-563` invokes `extractCondensedTrace` with
`maxEvents: 350`; the `/api/runs/:runId` handler at lines 1466-1474 returns that
projection, not a raw-event download. These line references were checked against
training revision `624f9f05ffb3b0b8b64cc2910c0ea80dd1dcc730` (the local shallow
checkout reports that revision).

The raw artifact named by the run record is
`/home/ubuntu/.craftmax-train/episodes/2026-12-17T19-24-33.192Z/L1/events.jsonl`.
A direct read through the worker's supported `ssh hermes-hub cat` command was
refused with `hub-read: refused (outside read roots)`. Tailnet discovery also
reports `hermes-hub` as discovery-only (`exec: false`). No alternate-host proxy,
access-control bypass, or modification of the shared training process was tried.

Required invariant: establish the pre-first-action causal path before claiming a
product fix; preserve the 20,000 ms gate and the failed run.
Suggested mechanism: the owning session can supply an authorized read-only copy
of the episode's full event log and native model request/response timing trace
covering timestamps `1797535664879` through `1797535685271`. This is an internal
artifact/access dependency, not a request to buy inference or change security
architecture. Once available, correlate model rounds, query receipts and dispatch
before selecting a regression test. The product assignment remains unfinished.

## Third-run alternate diagnostic path

Re-read the dashboard run record and GitHub issue comments (none), and checked
card attachments (none). The dashboard still reports 177 ms to first reply and
20,392 ms to first action. The relevant projection is preserved in
`issue-925-dashboard-summary.json`; no raw model trace is represented by it.
Cross-session discovery could not reach an owning session because no Desktop
courier was available. No shared process or access policy was modified.

Source inspection establishes an important measurement limit:
`scripts/pip-curriculum/runner.mjs:75-98` explicitly measures conservative
observation-time upper bounds. It assigns `Date.now()` when an action's
`dispatch-attempt` row is observed, not the native dispatch timestamp. Therefore
20,392 ms is the failed gate's measurement, not proof that native dispatch itself
occurred after 20,000 ms. This does not justify changing the gate or calling the
run green. Raw timestamps are needed to distinguish observation delay from
inference, planning or dispatch delay. The sequence gap 156..351 cannot be used
to count model rounds: dashboard lines 23 and 149 discard `body_state` and
`deck_trace` rows.

The native model path at
`examples/coglet-companion/src/product_loop.rs:104-135` opens a per-request
`model-{id}.sqlite` gateway journal under the daemon root; lines 195-219 dispatch
model work and submit its result. If the episode event log lacks provider timing,
an authorized read-only export of those retained journals plus the corresponding
request/result timestamps may provide a second diagnostic source. This is an
artifact request, not permission to read secrets or mutate a live database.

Verification: `node --test scripts/pip-curriculum/test/latency-gates.test.mjs`
passed all six existing tests. These confirm equality/over-budget/missing-data
semantics, not the cause of this episode. No product regression test or fix has
been added; no CI, review, PR or landing is claimed.

## Sixth-run bounded handoff check

Recovered the prior worker checkout at commit `38837b79`. Repeated the recorded
Flightdeck overview request once with a three-second timeout: connection refused
on `127.0.0.1:25800`. The recovered checkout has no executable companion, no
Java on PATH, and no retained reproduction output in the prior worker's `tmp`
directory. The earlier server/build processes are not available in this worker.
The six existing latency-gate tests pass again; they do not establish a cause or
constitute a new product regression test. No product code or gate was changed.

Required invariant: obtain causal timing evidence before claiming a fix. To avoid
another identical environment-rebuild cycle, escalate internally for an authorized
export of the original event/native timing trace described above, or a durable
owned reproduction environment with retained output. This is a non-human
artifact/capability dependency, not a request to weaken the gate. The card remains
unfinished; no fix, independent review, green PR CI, or landing is claimed.

## Eighth-run retention check

The new worker workspace was empty. Recovered the remote diagnostic branch at
`8710bd1d1f8dd98afb23214f9c59f3150e5cfaa3`; the preceding worker directory
`/tmp/hermes-work/70698af8-c687-411e-b56a-818ca9b7e98f` does not exist here.
Consequently the preceding run's in-progress companion build, isolated Fabric
runtime and `.investigation/evidence` output cannot be continued. Card attachment
listing returned no attachments. Cross-session discovery returned no Desktop
courier, so it cannot deliver an internal artifact request from this worker.
The environment-retention issue was recorded with `report_harness_problem`.

Re-ran `node --test scripts/pip-curriculum/test/latency-gates.test.mjs`: six
existing tests passed. This is gate verification only, not a failing-before /
passing-after product regression test. No product or gate changes were made.

Required invariant: do not spend another run rebuilding the same ephemeral
runtime without retained causal evidence. Internal owning-session triage must
supply the authorized original raw event/native timing export described at
lines 54-68, or a retained owned reproduction environment/output that survives
worker handoff. A generic retry directive alone does not supply either dependency.
Do not retry the denied raw path through an alternate access route. The observed
20,392 ms still fails the unchanged 20,000 ms gate. No fix or landing is claimed.
