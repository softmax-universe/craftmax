---
status: shipped
priority: medium
issue: 77
source: docs/roadmap.md (M6); docs/launch.md
created: 2026-12-04
---

# Build the fleet view: helpers per server by state

- **Tracking issue:** [#77](https://github.com/softmax-universe/craftmax/issues/77)
- **Milestone:** M6, Safety, debugging, views and operations ([roadmap](../roadmap.md))
- **Subsystem:** ops
- **Depends on:** [metrics-and-alerts](metrics-and-alerts.md)
- **Stories:** US-OPS-01 ([stories](../stories.md))
- **Tests it must make pass:** `T-VIZ-fleet` ([tests](../tests.md))

## Problem / Motivation

At thousands of helpers the first question in any incident is how many are working, waiting, stuck, away or killed, and on which servers.

## Proposed Design

- One page: servers as rows, helper counts by state as columns, connection status, reject-code rates, reply latency; click through to the triage list.
- State comes from the connector's routing table and the minds' job state, exported as metrics.
- Kill-switch and staged-opening changes appear as marked events.

## What Not to Take / Non-Goals

- Controls; this view is read-only.

## Acceptance Criteria

- [x] With the load rig running 1,000 simulated helpers, counts on the page match the rig's own count within 1%.
- [x] A killed server's helpers move to `disconnected` within 15 s.

## Evidence & Outcome

Built on merged metrics PR [#218](https://github.com/softmax-universe/craftmax/pull/218)
(`c2bb4d513c9ebf5340addde4416f9128bb317c98`), integrated main `be2ad09`.
The opt-in host library, loopback page and runnable simulated display are in
[`ops/fleet/`](../../ops/fleet/README.md). No live model/provider, production delivery,
production deployment or Paper/AIDE capacity result is claimed.

- Both acceptance boxes: `node --test ops/fleet/*.test.mjs` -> tests15,pass15,
  fail0,skipped0. The independent rig has500 bodies on each of two real
  WebSocket endpoints, with100 in each of five host states per server. Every
  served HTML cell and helper metric matches exactly (1,000 total,error0%).
  Terminating one actual endpoint retains all500 as disconnected, preserves
  the other server's counts and leaves fleet total1,000. A silent-peer test
  uses actual10s/1s Connector watchdog settings plus the2s page-refresh budget
  and requires the combined latency<15s; no fake-clock disconnect gauge.
- Chromium verification: `FLEET_PORT=18777 node ops/fleet/demo.mjs`; open the
  printed loopback page, then send SIGUSR1 to that owned Node PID. Automatic
  HTML refresh visibly changed demo-east to500 disconnected in2.061s while
  demo-west retained100 working (and its other four100-count states). Inspected
  at1440x900 and780x437; no external resources, viewport overflow contained in
  the table, no page script required. This is fake-game/socket evidence, not
  a production monitoring deployment.
- Lifecycle regressions cover exact route identity, migration/foreign gone,
  removed bodies, real killed/switched-off tombstones, reconnect generation,
  missing reannouncements, missing metrics, bounded roster/markers, safe failed
  construction and observer errors preserving reducer execution/output.
- `npm --prefix ops test` -> tests139,pass135,fail0,skipped4 (existing opt-in
  real-backend/Paper tests only). `npm --prefix driver test` -> tests863,pass863,
  fail0,skipped0. `npm --prefix connector test` -> tests132,pass132,fail0,skipped0.
- `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`
  -> tests529,pass529,fail0,skipped0.
- `export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test --rerun-tasks)`
  -> BUILD SUCCESSFUL;6 tasks executed;26 JUnit suites,443 tests,0 failures/errors/skips.
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz`
  -> PASS,97 checks. `git diff --check` -> clean. Protected partner docs unchanged.

Initial Java run had442pass/1fail in the unchanged mesh rotation timing assertion;
focused unchanged retry and full443-test rerun passed. An ops run under concurrent
Java/driver/minds load had133pass/1fail/4skip: the existing pacing test expected
`paced` but elapsed enough time to receive `stopped`. The final unchanged retry
passed; no timing thresholds were relaxed. Cold review reproduced actual-kill
misclassification and a throwing observer preventing reduction (6pass/3fail
before fixes); both are now regression-tested. Full ops load remains excluded
from PR triggers; the fleet suite runs on main/schedule/dispatch. Policy markers
are trusted-host display inputs only; triage is an aggregate summary, not the
separate #75 helper timeline/cause/replay queue.
