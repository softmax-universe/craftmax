# Owner admission limits

`OwnerLimitedRuntime` is the serialized host boundary around the shipped
instruction reducer and recorded model port. It owns one shared account per
actual authenticated owner, not per helper, instruction string or connection.
Use one runtime for all helpers in an admission shard; route an owner to exactly
one shard/writer. Do not dispatch model effects from an unwrapped reducer too.

    const runtime = new OwnerLimitedRuntime({
      config: {instructionsPerMinute, modelCallsPerHour, modelCallsPerDay},
      metricsKey: privateHostMetricsKey
    });
    runtime.register(body, authenticatedOwner, trustedContext);
    const {actions} = runtime.step(normalizedEvent, hostEpochMilliseconds);
    // Dispatch returned effects only. Feed each asynchronous model reply back
    // as an event with its original body/correlation ID, without a global await.

There are deliberately no production numeric defaults, model/provider choices or
live calls. All three config fields must be own integer data properties from 0
to 1,000,000; zero disables that admission resource. The host supplies a private
HMAC key of at least 16 characters, never an owner-supplied label.

## Quotas, budget and replies

- Instructions/minute and model requests/hour are token buckets: initially full,
  continuously refilled, capped at the configured burst. They are NOT strict
  rolling-window counters: burst plus refill can exceed capacity across a whole
  interval. For elapsed `t`, requests cannot exceed initial capacity plus
  `capacity * t / interval`; the daily hard cap also applies.
- The daily model budget is in reserved CALLS, not currency or tokens. It resets
  at UTC day boundaries using trusted epoch time. Backward time is clamped per
  owner and cannot mint credit or reopen an earlier budget day. The host is
  responsible for a trustworthy forward-moving clock.
- Admission is synchronous before the model effect escapes. Failed, cancelled,
  stale and unanswered requests are not refunded. Clarification and controller
  replans consume the same owner's model buckets/budget. No delayed request or
  timer-based retry queue is created. A denied replan consumes the normal error
  path, preserving the physical stop and safety bans.
- Over any limit, no model call is emitted and a fixed owner-only `mc.reply`
  ("Give me a moment...") is emitted at most once per 60 seconds across ALL that
  owner's helpers/reasons. It still goes through the normal adapter moderation.
  Other ordinary job replies are not counted as limit replies.
- Malformed/foreign/misrouted instructions do not spend credit. Stable receipt
  IDs, including denied IDs, are consumed once. Each helper has a 4,096-entry
  receipt fence: capacity fails future chat admission closed, without evicting
  IDs or blocking task/stop/disappearance events. A deliberate retry needs a
  new chat receipt, not redelivery of a rejected one.

## One owner job, zero backlog

The existing same-helper stop/replacement mechanism is retained. Across helpers,
a checked replacement invalidates the old controller, stops the old helper, and
releases only after that correlated stop succeeds (or the old body is confirmed
gone). A failed stop discards the replacement and retains the fence. No FIFO
exists: there is only the latest admitted pending interpretation and, while a
physical stop is outstanding, at most one overwriteable checked replacement.
New admissions invalidate older pending interpretations/candidates across the
owner's helpers; a rejected admission does not cancel existing work. Late replies
cannot revive discarded candidates, and dispatch rechecks current context.

`instruction.cancel` is trusted host control used by this wrapper, not an action
added to the host server's wire or a chat/model-selected job. Status/decline/ask results do not
stop an existing job. Safety/task receipts remain processable at exhausted limits.

## Metrics and lifecycle

`metrics()` returns effective config, HMAC-SHA256 owner IDs, instruction/model/
limit-reply/denial counts, current-day call count and active/replacement/queue
gauges. It never exports raw owner/helper IDs, text, context or the HMAC key.
Rotate/scope the private host key according to operator retention policy; never
use an unsalted player-ID hash. Returned metrics/memory are defensive copies.

This library is an in-memory host component, not the production connector/shim,
a distributed quota service, persistent restart recovery, or a billing system.
The eventual host must preserve the ENTIRE admission state across reconnects and
must not recreate this runtime to reset daily budgets; durable restart/shard
migration integration belongs with that host's persistence work. Do not deploy a
fresh quota instance for each chat turn or helper. Existing Paper/story deferrals
and US-OPS-07 capacity-cost evidence remain unchanged.

## Verification

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/limits.test.js
    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node evals/limits/run.mjs

The CLI sends 100 timestamped instructions through the real recorded model port:
fixture config 4 instructions/minute, 5 model requests/hour, 6 model calls/day
permits 5 model requests and 1 limit reply. The numbers are test configuration,
not launch/cost limits chosen for David.

Isolation uses real wall-clock latency with a controlled 20 ms service-delay
fixture around that recorded port: 100 paired/alternating samples per variant,
10 warmups, and 200 denied noisy-owner instructions per flooded sample (100
before quiet-owner admission, included in the measured latency, 100 during its
service). The noisy owner's previously admitted requests remain unanswered to
prove no shared completion wait. It requires flooded p95 / baseline p95 <= 1.10.
This measures host admission interference only, not production latency, a real
provider or an AIDE/Paper scale result. `npm --prefix minds test` discovers both
acceptance regressions in the existing offline demo CI job.
