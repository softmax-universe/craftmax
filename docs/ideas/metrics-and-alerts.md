---
status: shipped
priority: medium
issue: 79
source: docs/roadmap.md (M6); docs/launch.md
created: 2026-12-04
---

# Export metrics and define the alerts

- **Tracking issue:** [#79](https://github.com/softmax-universe/craftmax/issues/79)
- **Milestone:** M6, Safety, debugging, views and operations ([roadmap](../roadmap.md))
- **Subsystem:** ops, connector, minds
- **Depends on:** [connector-core](connector-core.md), [mind-pure-step-loop](mind-pure-step-loop.md)
- **Stories:** US-OPS-02, US-OPS-07 ([stories](../stories.md))
- **Tests it must make pass:** `T-OPS-alerts` ([tests](../tests.md))

## Problem / Motivation

The launch gates are numbers nobody is yet measuring. Each needs a metric with a definition, and the dangerous ones need an alert.

## Proposed Design

- Metrics from the connector (connections, reconnects, actions by status and code, rate-limit hits, event lag) and the minds (jobs by outcome, escalations, model requests and latency, reply latency, filter hits, limit hits), labelled by server and helper kind, never by player.
- One metric per launch gate, named in launch.md.
- Alerts: connection down, reject-code spike, stuck rate, reply latency, villager fallback share, model errors, spend rate, any filter hit on a minor.
- Prometheus text format; dashboards as code.

## What Not to Take / Non-Goals

- Choosing a hosted monitoring vendor.

## Acceptance Criteria

- [x] `T-OPS-alerts`: each alert fires in a scripted scenario on the load rig and clears afterwards.
- [x] Every gate in launch.md names its metric.
- [x] No metric label contains a player or helper name.

## Independent-review regressions

Both missing tests were reproduced before correction. Single-scrape cost coverage
failed both5m/1d queries (12 pass,2 fail), then passed (14/14): every expected
scope must contribute both computed rate/increase inputs. Real Connector/two-click
latency failed both listener orders (8 pass,2 fail:10s instead of1s), then passed;
token, pending identity, route and completion invalidation regressions pass19/19. Subsequent latest-main review also reproduced target-outage
cost loss, unrelated owner-chat latency and recoverable build double-counting
(28 pass,4 fail). Configured scrape health now gates fleet cost beyond both window
lengths; owner replies require explicit host message-object identity correlation (session-safe); resumable
build disconnects stay out of the terminal denominator. The latency alert now
uses actual heard/reply sockets through the trusted text gate, not direct histogram writes.

## Additional independent-review regressions

Session-safe owner receipt identity, mode-cohort denominators and failure-isolated
initial clock reads have passing regressions. Caller getters/toJSON are now read
only by Connector: completed result identity exposes immutable admitted metadata
for villager correlation. Mixed-surface latency retains surface; work-rate fleet
output requires matched populations; idle unfinished work has a dedicated gauge.
New observer tests failed4/4 before correction and pass4/4; PromQL population
tests reproduced10 failures (3 pass) then pass13/13. Combined focused suite36/36.
A subsequent cold review reproduced4/4 lifecycle failures: down-target work rate
after samples expire, retired connection gauges (both previous values), and a
stopped job replaced in the same transition. Fixes plus queued-replacement
accounting pass5/5; configured target health, retired-series removal and old/new
job dispositions are independently fenced.
The next cold review reproduced idle-follow reclassification and escalation-rate
population loss (1 pass,3 fail). A bounded current-body first-terminal ledger
(preserving JSON memory round-trips) and complete-population escalation query
fix them; five new tests include observer-capacity noninterference.
Final policy/job tests reproduced18 pass/2 fail: admitted unsupported give jobs
were omitted from the finish denominator, and reply thresholds>=60s could not
fire with the finite histogram. Unsupported is now an explicit terminal outcome;
unreachable policies are rejected. The focused suite passes20/20.

Final review also caught a foreign-body gone event clearing terminal accounting and
an incomplete idle population; matching-body release and complete/healthy idle
coverage now pass. The fallback policy equality boundary reproduced0 pass/1 fail
and is now rejected at share>=1 (strict ratio comparison). A cold-cache concurrent
bootstrap initially failed6/77 with executable overwrite races; atomic complete
directory publication passes four concurrent fresh downloads with no remnants.

## Evidence & Outcome

`ops/load/run.sh --scenario alerts`:78 tests,78 pass,0 fail/skip. The eight
requested alerts plus exporter-missing each prove baseline healthy, fire at virtual
minute3 and clear at11; all unrelated alerts are clear at each whole-minute point0 through11.
Exporter failure/recovery uses actual503/200 HTTP outcomes.
The100-helper fake-game rig uses actual Connector WebSockets, HTTP exposition and
checksum-pinned Prometheus3.5.0, not a JS predicate imitation. No Paper/the host server load,
actual-hour or live model claim. Spend/fallback faults are labelled synthetic
inputs; model errors use an actually missing recording.

The same command validates all ten launch-gate mappings and fourteen dashboard
queries with promtool, closed label schemas, first-hit baselines, bounded identity
cardinality and observer failure isolation. `npm --prefix ops test`:124 tests,120
pass,0 fail,4 preexisting real-backend/Paper opt-in skips. Definitions, authoritative
signal ownership, operator-supplied production policy and brief per-alert triage
sections: [ops metrics](../../ops/metrics/README.md). This ships the export/test
boundary, not a production shim, hosted vendor, approved thresholds or billing
measurements. Models and launch gate numbers remain David's decisions.
