# Service-lease batch diagnosis

PR262's demo run 48568604281 (retry job 149249553846) failed at the old
`test_host_turn.py:132`: eight distinct admitted Stop actions were required to
succeed. The assertion retained only statuses, so the historical CI error code
cannot be recovered from its logs. Do not label that failure infrastructure noise.

Main already contains PR242 (`ec6fa1c4`), which separates lease progress from
negotiated pacing by replaying one admitted identity eight times, after startup.
This follow-up does not duplicate that change or alter runtime behavior.

## Diagnosis and limits

An instrumented execution of the old test source from `e0eed1b8` against runtime
base `d7628b80` retained complete SDK outcomes and endpoint audit before cleanup.
Without delivery intervention, nine of ten batches succeeded; one failed during
startup with `ChildProcessError: endpoint unavailable` (the old bootstrap delays
startup SDK output too). Those repeats alone do not diagnose the CI status failure.

Coalescing only the first two outbound action IPC frames into one real pipe write
reproduced one failed outcome in all ten eight-action batches. The other seven
outcomes succeeded in each batch. Leases, clocks, SDK, child, Connector and actual
WebSocket fixture stayed real. The captured full sample is in
`service-lease-coalescence.json`; it explicitly records this scheduling intervention.
The failed outcome is `failed / unavailable`, with
`error.details.source=local`, `error.details.result.code=paced`, and
`retryable=false`, not lease expiry. This is a reproducible explanation consistent
with CI, not proof of the discarded historical CI error payload.

Parent SDK work taking 80ms does not guarantee spaced child dispatches: multiple
commands can accumulate before the child runs. `endpoint.mjs` consumes buffered
commands without awaiting each completion; Connector correctly refuses a send
inside its admission gap. SDK admission is not adapter completion. Runtime
`binding.py` preserves that local disposition in durable failed custody rather
than claiming success or retrying uncertain work.

## Required invariant

Progressing batches longer than 400ms keep the child alive; one stuck step must
still lose its lease. Pacing refusals retain complete terminal custody and must
never become successful applications. One action deadline closes the shared stop
domain and cancels other stranded admissions on the next serialized control turn.
No longer lease, background heartbeat, pacing bypass, replay or CI waiver is needed.

## Suggested verification mechanism

- The established-session duplicate-ID batch still requires eight accepts, elapsed
  work over 600ms, a successful outcome, one application and a live runtime. Its
  failure assertion now prints the full payload instead of discarding error detail.
- `test_coalesced_distinct_actions_retain_local_pacing_failure_custody` delivers two
  real admitted commands in one pipe write. A fixture-local 10-second pacing gap
  removes scheduler/fsync sensitivity; this is not a production-limit change.
  Require one physical application, one successful receipt, one nonretryable
  local-paced failure, exact durable/delivered outcome equality, and a live child.
- Re-run the unchanged shared-stop-domain deadline test and stuck-step controls.

From the repository root with the locked Python dependencies and Node packages:

    python -m unittest discover -s connector/runtime -p test_host_turn.py -v
    PYTHONPATH=connector/runtime python -m unittest test_binding.RuntimeTests.test_one_deadline_terminalizes_other_actions_in_shared_stop_domain -v
    python -m unittest discover -s connector/runtime -p 'test_*.py' -v
    python connector/runtime/run_conformance.py

These are real local AF_UNIX/SDK/Connector/WebSocket fixture checks, not Paper
physical-world acceptance. Required hosted physical and aggregate gates still apply.

Local validation retained an additional failure: the first Python 3.12 full-suite
run ended with `ChildProcessError: endpoint unavailable` at the existing batch's
next heartbeat, not an SDK failed outcome. Fifteen timing-instrumented batch
repeats then passed with per-step timings retained. A subsequent
unmodified Python 3.12 full suite passed 108 tests. The failed run did not retain
per-step timings, so its exact lease-loss cause remains unclassified; successful
repeats do not establish infrastructure noise or justify relaxing the watchdog.
Python 3.14 also passed 108 tests. Pinned conformance: nine passes, two explicitly
unsupported opposite-role skips, zero failures on each interpreter.
