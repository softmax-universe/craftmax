---
status: rejected
proposal_id: 2026-12-04-connector-core
origin: "critic:craftmax-saturation"
created: 2026-12-04
subsystems: [connector]
critic_verdict: reject
routed_at: "2026-12-10T17:25:25+00:00"
---

# Connector core implementation slices (#41)

## Decision & Outcome

Critic pass against main `44226857` on 2026-12-10.

Duplicate implementation plan, not a rejection of the shipped connector. `docs/ideas/connector-core.md` records all four original acceptance boxes and the final acceptance rollup (PRs #157/#184/#185/#186/#203/#236). Its protocol, actual restart and actual-hour evidence remain the completion record. `docs/specs/active/2026-12-04-reference-demo.md` already records that rollup. Do not create another connector-core builder from this historical proposal. Production deployment and discovery/drain remain separate contracts.

No new builder estimate is asserted for this terminal disposition; no new
implementation or physical acceptance run is authorized or claimed.


## 1. Problem & Measurable Target

Build the endpoint connector without misrepresenting a fake endpoint or an
accelerated clock as the full acceptance contract in
[connector-core](../../ideas/connector-core.md). First land an independently
useful, tested endpoint transport; retain the issue until every original box holds.

## 2. Black-Box Behavioral Contract & Edge Cases

Slice 1 exports a Node library, not a runtime wire service. Trusted host config
binds server IDs to endpoints/tokens. In-flight uncertainty never triggers resend.
Local failures are tagged `source: local`, separate from adapter results. Routes
are owned by connection generations; a previous server cannot erase a newer route.
No helper brain, provider/model, the host server-server code or partner-document changes.

The existing v0.1 schema has no arrived/departed events. #29 has now landed
negotiated action budgets and a paced driver client. The multi-server connector
now independently consumes hello connection/body action rates, tightening them
with its local minimum interval, with no queue or uncertain replay. Deterministic
send-boundary/reconnect tests are not the actual one-hour limits acceptance.
Add crossing support against landed #32 schemas in its separate slice.

## 3. Executable Acceptance / Blind-Check Command

    npm --prefix driver ci
    npm --prefix connector ci
    npm --prefix connector test
    npm --prefix connector run it
    npm --prefix driver test
    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon test)
    PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes

These verify slice 1 only. No original idea acceptance box is ticked on that
basis: even the first requires the real fault suite as well as fake endpoint tests.
Hosted demo CI must be green on each exact reviewed PR head before merge.

## 4. Subsystem Touch-Set

`connector/`; minimal new connector subsystem and CI path/test registration;
idea/index/roadmap/spec status and operational notes. Shared driver production
client and adapter code remain unchanged for the first slice.

## 5. Decomposition Slices

1. Endpoint transport foundation (Part of #41): authenticated WebSocket sessions,
   1–60 s jittered backoff, bounded in-flight requests, no offline queue/replay,
   explicit local pacing, generation-fenced appeared/gone routing, strict shared
   schema validation and redacted log hook. Real-socket fake-endpoint unit and
   100-helper/two-endpoint reconnect simulation; library documented as partial.
2. Physical fault verification (Part of #41): `npm --prefix connector run
   paper:faults` exercises the actual connector against Paper with independent
   owner/world/audit assertions and a real 70-second delay. It also checks default
   missing-receipt disconnect and sequence-fault route recovery.
3. Runtime adapter (Part of #41): pin the actual
   coglet adapter protocol/conformance revision, implement private authenticated
   runtime binding, negotiated schemas/capabilities/grants/epochs, durable
   admission/outcome custody and kill semantics. Do not invent an internal JSONL
   substitute for the runtime protocol.
   Runtime implementation: [binding and verification](../../../connector/runtime/README.md)
   freezes coglet f185517c067632d71f07ec4ba89c442722587500 surface-0.1 and its actual
   harness/cases. Applicable adapter-role cases execute; opposite-role cases are
   explicit skips. Separate authenticated live-time mc integration tests exercise
   the real Node Connector with fake game endpoints, not physical-world proof.
4. Remaining original acceptance (Closes #41 only on full pass): 100 real helpers
   across two reference servers with one restarted, all routes recovered within
   10 s of return and independent audit/world single application; actual 1-hour
   limits measurement with zero rate_limited. Pin exact revisions, preserve raw
   evidence, and run actual coglet conformance. No scaled-clock hour or simulated
   server is a substitute. Extend routing using real arrived/departed semantics
   only once their contract lands; retry only a proven never-applied rejection on
   a different current route, at most once, never an uncertain action.

### Verified dual-Paper restart sub-slice (#41-C, Part of #41)

Required invariant: 100 actual helpers across two disposable Paper servers, every
route current within 10 s of authoritative return, and independent world/audit proof
of no double application. The real capture verifies 100/100 routes (50 restarted,
50 continuously connected), maximum 2175.837890625 ms, 200 unique mutating IDs and
200 authoritative single-change rows with conserved blocks/items and zero replay.
One applied receipt remains uncertain across restart and is reconciled, not
resent. Owners join sequentially; 100 actual helpers coexist, not 100 players.

Suggested mechanism: `npm --prefix connector run paper:restart`, followed by
`node connector/paper/verify-restart.mjs OUT`. See [raw capture, hashes and measured
boundary](../../evidence/connector-restart/README.md). The heavy physical job stays
outside PR smoke; offline capture regression checks are ordinary connector tests.
Minimum jitter is recorded and does not establish a worst-case reconnect SLA.
Runtime conformance and actual one-hour negotiated limits are separate
obligations; this sub-slice does not close #41.

### Verified actual-hour sub-slice (#41-D, Part of #41)

Required invariant: at least 3,600 real seconds of sustained traffic under
authenticated hello budgets, zero adapter `rate_limited`, with raw independent
audit/owner observations and unchanged recorded replies. The
[capture and provenance](../../evidence/connector-hour/README.md) verify
3,600,257 ms wall time, 25,011 unique actions, 42 owner-visible replies and zero
rate-limited results. Rolling-second connection/body/state peaks are 9/9/9
against 200/20/20. This is one real Paper helper, not fleet capacity or a model run.

Suggested mechanism: `npm --prefix connector run paper:hour` on an owned durable
host; `node connector/paper/verify-hour.mjs OUT --gzip` verifies archived raw
evidence. Every-exit preservation retains failed captures separately. The full
hour stays outside PR smoke. Runtime conformance remains a separate obligation;
this sub-slice checks only the original actual-hour box and does not close #41.
