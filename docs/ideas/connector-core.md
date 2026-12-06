---
status: shipped
priority: high
issue: 41
source: docs/roadmap.md (M2); docs/launch.md
created: 2026-12-04
---

# Build the connector: dial, authenticate, reconnect, route by helper ID

- **Tracking issue:** [#41](https://github.com/softmax-universe/craftmax/issues/41)
- **Milestone:** M2, Connector and runtime ([roadmap](../roadmap.md))
- **Subsystem:** connector
- **Depends on:** [align-wire-names](align-wire-names.md), [fault-injection](fault-injection.md)
- **Stories:** US-OWN-18, US-OPS-06, US-SRV-08 ([stories](../stories.md))
- **Tests it must make pass:** `T-CONN-unit`, `T-CONN-reconnect`, `T-CONN-routing`, `T-CONN-protocol` ([tests](../tests.md))

## Problem / Motivation

The connector is the only Softmax piece that touches the server operator's endpoint. The driver's client is a test tool: it has no backoff, no pacing, no routing across servers and no protocol on its runtime side.

## Proposed Design

- `connector/`: one process, many server connections. Per connection: `hello`, read limits, pace under them, ping, reconnect with jittered exponential backoff (1 s to 60 s).
- A routing table from helper ID to server, updated by `body.appeared`, `body.arrived`, `body.departed` and `body.gone`. An action for a helper that moved is resent to the new server once.
- Runtime side speaks the coglet adapter protocol (`hello`, `capabilities`, `grants`, `event`, `act` with one `action.outcome`, `health`, `kill`). The connector holds no helper state beyond routing and in-flight actions.
- After a reconnect it does not resend in-flight actions; it reports them `cancelled` / `disconnected` and lets the mind decide from the fresh `mc.state`.
- Every message in and out is written to the wire log.

## What Not to Take / Non-Goals

- Any game logic or model call in the connector.
- Queuing actions while disconnected.

## Acceptance Criteria

- [x] Unit tests pass with a fake endpoint; the fault suite passes with the connector in place of the driver client.
- [x] `T-CONN-protocol`: the coglet repo's adapter conformance checks pass against the connector's runtime side.
- [x] 100 helpers across two servers, with one server restarted mid-run: every helper is routable again within 10 s of that server's return and no action is applied twice.
- [x] Stays under the adapter's stated limits for a 1-hour run (zero `rate_limited`).

The slice notes below retain their capture-time counts and then-open obligations;
the final [acceptance rollup](#acceptance-rollup) supersedes their status claims,
not their historical provenance.

## Partial transport foundation (Part of #41)

`connector/index.mjs` supplies authenticated multi-endpoint sessions, bounded
in-flight requests, generation-fenced appeared/gone routing, jittered reconnect
without uncertain replay, explicit local pacing and a token-redacted log hook.
See [host API and limitations](../../connector/README.md) and the
[implementation slices](../specs/proposed/2026-12-04-connector-core.md).

Local verification: `npm --prefix connector test` passes 30/30;
`npm --prefix connector run it` passes 6/6 (included in those 30), using actual
loopback sockets and fake game endpoints. The 100-helper/two-endpoint simulation
recovers routes within 10 s and checks 200 unique action IDs; it is NOT two real
servers or physical-world single-application proof. `npm --prefix driver test`
passes 395/395 after integrating #140; Java `./gradlew --no-daemon test` passes 273 tests with zero
failures/errors/skips; doctor passes 93 checks.

The first acceptance box is now verified: `npm --prefix connector test` passes
30/30, and `npm --prefix connector run paper:faults` passes 7/7 against real
Paper, with zero failures/skips. [Raw TAP and provenance](../evidence/connector/README.md)
retain duplicate/drop/slow/reorder/kill/truncate checks plus default receipt
uncertainty, independent owner/world/audit assertions and an actual 70-second
hold. No production connector source is replaced by a test double. Driver tests
pass 526/526, Java 342 tests with zero failures/errors/skips, doctor 94 checks.

## Negotiated admission (Part of #41-B)

The multi-server connector now consumes #29 hello action budgets
with conservative per-connection/per-body gaps and immediate local refusal, no
queue or uncertain replay. Connector tests pass 50/50 (including reconnect 6/6):
the deterministic 10,000-action/100-body rolling-window oracle uses real loopback
sockets but synthetic admission time, not a real hour or physical-world proof.
Driver tests pass 669/669; Java 399 tests, zero failures/errors/skips; doctor 95.
These results do not close the runtime conformance or actual-hour acceptance boxes.
Current v0.1 has no arrived/departed schemas; those are not invented here.
Runtime protocol discovery used coglet `9039d44704eb25a4948dfb1d4234806d32fab190`
(`spec/surface-protocol.md` and `conformance/surface/`); this slice does not claim
to implement it or pass its tests.


## Real dual-Paper restart proof (Part of #41-C)

`npm --prefix connector run paper:restart` now exercises 100 actual allays split
50/50 across two owned `demo/server.sh` Paper instances. In the committed
[capture and provenance](../evidence/connector-restart/README.md), all 100 routes
are current after restarting one server; the maximum new-generation route delay
is 2175.837890625 ms from independent authoritative RCON return. 200 distinct place
IDs have 200 authoritative single-change audit rows and zero outbound replay.
Actual owner clients, independent RCON blocks/equipment and wire inventory verify
two conserved dirt items per helper, including one applied receipt held over the
restart. Owners join sequentially; this is 100 simultaneous helpers, not players.
Minimum jitter is recorded; this is an observed restart, not a worst-case SLA.

The corresponding original acceptance box is checked. Runtime conformance remains
open; the hour is verified separately below. Status stays in-progress and #41 stays
open. Historical evidence checks are part of connector tests; fresh physical
runs are isolated from PR smoke in a heavy main/schedule/manual job.

## Actual negotiated-limit wall hour (Part of #41-D)

The [raw capture and provenance](../evidence/connector-hour/README.md) pin source
`6fed2541e5ebe57844cbd86fb257896c97f97628`: 3,600,257 ms wall time and
3,600,256.744192 ms monotonic time, no accelerated clock. One actual Paper helper
receives 25,011 unique authoritative actions (24,969 inventory queries and 42
recorded owner-visible replies), with 24,968 local paced refusals and zero adapter
`rate_limited`. Connection/body/state rolling-second peaks are 9/9/9 against
negotiated 200/20/20, with 25,010 states and maximum 1,448/65,536 bytes.
Wire receipts reconcile one-for-one with independent action audit. Only this
hour acceptance box is newly checked; single-helper recorded traffic is not
fleet capacity, a model benchmark, or runtime conformance. #41 remains open.


## Acceptance rollup

Required invariant: all four original boxes hold with distinct protocol, fake
endpoint and physical evidence. No single simulated endpoint, accelerated clock
or closed child card substitutes for the corresponding physical check.

Merged foundations are PR #157 (`d13bac09`), negotiated admission #184
(`d2bd6262`), runtime binding #185 (`36cc8361`), restart #186 (`038853a6`),
fixture-residency repair #203 (`6c46b814`) and actual hour #236 (`0a005877`).
The rollup changes documentation only, building on all of them.

| Acceptance | Command and observed output | Provenance / limitation |
| --- | --- | --- |
| Fake endpoint + actual fault suite | `npm --prefix connector test`: 132/132, zero fail/skip; historical `npm --prefix connector run paper:faults`: 7/7, zero fail/skip | [Fault TAP/source hashes](../evidence/connector/README.md), including actual 70-second hold, independent owner/world/audit. Not a fresh physical run of the rollup. |
| Actual coglet adapter protocol | `python connector/runtime/run_conformance.py --coglet ../coglet --junit ../conformance.xml`: 11 total, 9 pass, 0 fail, 2 opposite-role skips | Fresh execution of actual coglet `f185517c067632d71f07ec4ba89c442722587500` harness/cases, byte-checked against the production SDK binding. Fixture clock/device callbacks, not Paper or guest scheduling. |
| Real 100-helper dual-server restart | `node connector/paper/verify-restart.mjs docs/evidence/connector-restart`: 100 helpers, 2 servers, 100 recovered routes, 200 mutations/authoritative rows, max 2175.837890625 ms, 0 replay | [Historical real capture](../evidence/connector-restart/README.md). Later [fixture repair](../evidence/connector-restart/residency/README.md) retains exact 66/100 failure and successful force-loaded 100/100 runs without weakening away policy or route custody. |
| Actual negotiated-limit hour | `node connector/paper/verify-hour.mjs docs/evidence/connector-hour/20261205-41d-durable-v2 --gzip`: wall 3600257 ms, monotonic 3600256.744192 ms, 25011 actions/authoritative rows, 42 recorded replies, 0 rate-limited | [Raw wire/audit/owner capture](../evidence/connector-hour/README.md), source `6fed2541`; peaks 9/9/9 under 200/20/20. One real helper, not fleet capacity. |

Fresh integrated-tree gates: `npm --prefix driver test` 863/863;
`npm --prefix connector run it` 16/16 (subset of 132, not additional tests);
`python -m unittest discover -s connector/runtime -p 'test_*.py' -v` runs 67,
66 pass and one optional real-AIDE-backend skip; demo-JDK21
`(cd adapter && ./gradlew --no-daemon test)` BUILD SUCCESSFUL, 443 tests across
26 XML suites, zero failures/errors/skips; `PYTHONPATH=../repoptimizer/src python3
-m repoptimizer doctor . --run-probes --quiz` PASS, 97 checks. Install hashed
runtime dependencies as documented in [runtime README](../../connector/runtime/README.md).
Exact-head review and hosted CI are recorded in the closing PR.

Suggested mechanism: rerun the commands above and verify physical archives with
their immutable source/jar hashes; launch fresh isolated Paper captures only when
new physical evidence is needed. The archive checks are fresh verification of
historical runs, never a claim those hours or restarts ran again on the rollup.

This satisfies #41's reference-fixture completion contract. Production deployment,
full owner-job recovery, AIDE/guest-to-Paper integration (#42), server discovery
and drain rollout (#45), and fleet capacity remain their separate contracts.
