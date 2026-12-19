# Load rig, first slice (Part of #80)

This fixture composes merged simulated owners (#100), Connector and metrics
(#218). The AIDE shim's real single-helper proof (#237/#245) is a prerequisite
we read, not a component exercised here. Keep this repository private.

## Required invariant

A report must distinguish actual completed receipts for EVERY expected helper
from route/hello readiness, and fake transport capacity from physical job or
runtime capacity. Never turn missing gate measurements into zero or a pass.
Original #80 acceptance stays open until all its boxes have independent evidence.

## Suggested mechanism (implemented first slice)

    npm --prefix driver ci
    npm --prefix connector ci
    npm --prefix minds ci
    node --test ops/load/*.test.mjs
    ops/load/run.sh --size 3000 --rounds 5 --interval-ms 1000 --adapters 3
    node ops/load/capture.mjs docs/evidence/load/my-fresh-capture

Run from the repo root on Node22+. No endpoint argument exists: every endpoint
is owned loopback on an OS-assigned port. No Minecraft, the host server host, credential,
provider/model, AIDE/backend process or live-model call is used. The constructor
uses the existing `FakeOwner` five personas and JSON-boundary input. Each owner
emits one `mc.heard` per round, sent over its shard's WebSocket to the actual
Connector. Announcements carry that synthetic owner's identity and class.
The test host then issues one fixed `mc.stop` probe per body, checking its
actual correlated `done/stopped` reply. It DOES NOT interpret the instruction,
run a mind, halt a moving physical body or certify a finished menu/chat job.
A rejected probe, even one helper, fails the fixture without retry.

The configured sizes300/1000/3000 are the idea's STAND-IN load profiles, not
approved launch thresholds. Three sockets, not3000 sockets. The Connector's
minimum host interval is explicitly1ms here (default100ms is not being tested);
negotiated reference limits200actions/s/connection,20/body/s are unchanged.
One serial worker per shard waits11ms BEFORE each probe and awaits its receipt,
so no probe queue or retry can hide local pacing. Owner input arrives as a burst;
rounds are separated by the requested wall pause AFTER completion. They are NOT
an instruction-per-minute/open-loop arrival profile. The report preserves all
elapsed wall times; no virtual-hour/soak conversion is made.

The fake adapter uses existing test endpoint captures, cleared after startup and
after each round; at most one round is retained. Owner event retention is capped
at1000. Resource samples are before allocation, after setup, after each round and
after socket cleanup: real process RSS/heap/external buffers and Linux `/proc/self/fd`
count (null when unavailable). They are point samples, not peak RSS or a growth
regression. The report retains O(rounds) summaries, bounded by3600 rounds, and
a final real observer Prometheus exposition. No player/helper identity labels,
raw owner input, credentials or exception text are printed. This slice does not
write a wire log, so it does not measure log-growth stability.

The CLI exits0 only for `passed-fixture-only`,1 for an incomplete fixture and2
for invalid/unsupported arguments. `--soak 24h` and `--scenario recovery` fail
explicitly rather than returning invented results. The existing
`--scenario alerts` command is preserved unchanged. Capture uses a fresh process
at each size and refuses an existing directory, including partial failed evidence.
Raw stdout is retained for all three sizes, with exit code, wall clock, base Git
revision, dirty-path disclosure and runner/dependency source hashes in a manifest.
A source hash is authoritative for uncommitted first captures; do not relabel the
base commit as their exact source revision. A failed capture is not discarded.

## Offline trend audit (no soak clearance)

[soak-trend.mjs](soak-trend.README.md) separately audits timestamped point samples
against explicit caller warmup, duration, coverage, gap and slope thresholds.
`fleet.mjs` remains a point collector, not a growth qualification tool; it does
not collect log bytes. An audit exit 0 never qualifies T-SOAK-24h, physical work,
helper survival or continuous observation. Short captures cannot qualify a day.

## Remaining #80 work (no launch gate waived)

- T-LOAD-fleet: real reference adapter up to demonstrated rig capacity, several
  adapters and an explicit fake overflow boundary; recorded-port minds, actual
  job completion, stop-to-halt, owner/villager replies/fallbacks, work rate,
  moderation/red-team, stuck/escalations, cost availability and harm accounting.
  The current count/receipt fixture cannot certify ANY of those physical gates.
  David owns the unset numbers; absent billing or policy remains unknown.
- T-SOAK-24h: a real continuous wall day at1000, independent expected-helper work
  checks, warmup/trend analysis for memory/handles plus actual log growth. No
  compressed clock or short steady-FD result substitutes for that run. Use a
  durable execution owner with exit evidence; do not rely on a pool-worker lease.
- T-LOAD-recovery: actual runtime/server restart, token rotation, kill-all/release
  and a real five-wall-minute recorded-port outage, each recovering confirmed
  work for every helper. Keep pending/uncertain work fenced, never replay it to
  inflate success. Measure first; an approved recovery gate in launch.md needs
  David's decision (currently To set). Existing per-feature fault tests are not
  this full load campaign.

Measurements and gate availability: [retained evidence](../../docs/evidence/load/README.md).
