# Reference-only on-call rehearsal (#83 evidence)

Run date: 2026-12-05 UTC. Base: `7ae62f444cd811a6661fcbb2c648c2ab5285b6b2`
(report #248), including metrics #218. This is an implementer-operated disposable
Paper 1.21.8 reference server, NOT the host server staging, production load or production acceptance.
No real player account, live model/provider, contact acknowledgement, production
service dispatcher or commercial response-time claim is involved.

## Preparation and command

The operator read `ops/oncall/README.md` and the proposed shared process. A local
incident exercise used the service responder/server operator roles in one test
harness; it does not demonstrate two humans communicating. Credentials/worlds
remain in untracked private disposable state and are not included in this note.

From repository root, after manifest-locked driver/Connector/minds install:

    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon test jar)
    export CRAFTMAX_STATE="$PWD/.local-oncall-paper"
    export MC_HOST=127.0.0.1 BIND=127.0.0.1
    export MC_PORT=29865 RCON_PORT=29875 ADAPTER_PORT=29880
    trap 'demo/server.sh down' EXIT
    demo/server.sh up
    eval "$(demo/server.sh env)"
    CRAFTMAX_ONCALL_PAPER=1 node --test ops/oncall/kill-all.test.mjs
    node --test driver/conformance/kill.test.mjs

## Actual two-helper movement-load observations

The rehearsal arranges two same-owner allays using reference-only `spawn-team`,
starts two distinct `mc.goto` actions and independently sees both move via server
RCON and the owner client BEFORE applying `helper kill all`. It then checks wire,
server and player views, not just command return text.

First attempt failed before kill: entity-name matching used bare `Pip` instead
of the adapter's advertised display name. No passing drill was claimed. Corrected
the fixture lookup to the actual advertised name; no server behavior, deadline or
safety assertion was weakened. Corrected run output:

    tests 1, pass 1, fail 0, cancelled 0, skipped 0
    {"scope":"reference-only","helpers":2,"moving":2,"cancelled":2,
     "cancellation_ms":[22.679,62.176],"killed_refusals":6,
     "fresh_arrivals":2,"duplicate_results":0,"release_replays":0,"model_calls":0}

These times are measured command-start -> cancellation receipt, not physical
halt latency. Both are below the existing 1000ms cancellation assertion. Physical
halt is separately witnessed after kill: each server position is stable within
0.15 blocks and the owner agrees after a 600ms dwell. Six deliberately hostile
fixture probes (goto/reply/stop for each body) get `rejected/killed`; these are not
a production mind retry loop. Explicit release produces both appearances, another
600ms independent stable-position check shows no old movement resumes, then two
fresh-ID goto actions arrive in both views. No duplicate old-ID result appears in
the bounded 250ms checks. Floor remains stone and schema violations are empty.
This bounded rehearsal does not prove absence of every possible delayed replay.

No text was requested through a production service: the test uses the existing
hostile conformance client solely to verify adapter kill refusals. It does NOT
prove a real deployed mind stops sending after its first refusal. Service host
suspension/roster reconciliation is a required incident action, not new runtime
functionality in this PR. No inventory mutations are requested by this movement
load; there is no item-conservation or mining/build load claim.

## Separate checks and scope

The single-helper kill suite additionally exercises mid-task cancellation,
independent per-helper/global latches and restart persistence: `node --test
driver/conformance/kill.test.mjs` returned tests3/pass3/fail0/skipped0. The
synthetic 100-helper alert rig remains
separate from two physical helpers: `ops/load/run.sh --scenario alerts` uses real
sockets, HTTP and PromQL with virtual minute0/3/11 fire/clear points, NOT a
100-helper physical kill or a wall-hour rehearsal. It tests every alert condition,
not human notification delivery. The report service is the already merged #248
snapshot interface; no new transcript collector/retention policy is introduced.

Other executed checks on this reference implementation:

- `ops/load/run.sh --scenario alerts`: tests78/pass78/fail0/skipped0.
- `node --test ops/oncall/docs.test.mjs`: tests3/pass3/fail0/skipped0; all9
  generated alert anchors and onward runbook sections, plus operator text boundary.
- `npm --prefix driver test`: tests880/pass880/fail0/skipped0.
- `npm --prefix connector test`: tests163/pass163/fail0/skipped0.
- `npm --prefix ops test`: tests159/pass153/fail0/skipped6; five inherited
  opt-in fixture skips plus the new explicit physical drill skip. The physical
  drill ran separately above and is not counted as an offline pass.
- Pinned JDK21 `(cd adapter && ./gradlew --no-daemon test jar)`: BUILD SUCCESSFUL
  in2m7s;26 JUnit suites454tests/0failures/0errors/0skips.
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes
  --quiz`: PASS98 checks, including the existing partner-boundary probe. New
  operator text is checked separately by the same forbidden-term list above.
- Checksum-verified actionlint1.7.7: `../bin/actionlint -shellcheck=
  .github/workflows/demo.yml`, exit0. New physical drill stays in the existing
  full-only stories lane; PR smoke is unchanged.
- Owned server stopped; loopback ports29865/29875/29880 each returned connect_ex111
  after the cleanup trap. No credential/world file is committed.

## Release decision and remaining joint exercise

TEST-ONLY cleanup releases all latches and dismisses the created helpers; the
owned server is stopped by the trap. Real incidents must NEVER release in cleanup
or merely because an alert clears. No the host server kill/release was attempted.

Proposed internal status note for this rehearsal only:

    Reference exercise: two test helpers were paused; two cancellations observed.
    Six killed probes refused. Explicit test release and two fresh actions passed.
    the host server staging, human acknowledgements and production service suspension untested.

David removed the host-server boxes from #83 on 2026-12-06; this historical reference
rehearsal is not upgraded to joint acceptance. Before an actual the host server exercise
(not a #83 closeout gate), the host server must agree the operator-process routing sheet:
primary/backup contacts and staffed hours, acknowledgement/escalation and player
update cadence, restricted moderation/report route, communication owner and
kill/release authority. the host server must supply/authorize an isolated staging scope and
test accounts, its actual kill/release procedure, and a joint drill slot. Run
alert -> acknowledgement -> active-work kill -> independently verified halt ->
authorized private report -> status update -> approved release -> fresh work,
including an absent acknowledgement and an unknown outcome. Commit redacted
measurements/approvals/gaps, never the host server source documents or credentials. No SLA,
production model or launch-policy choice can be inferred from this fixture.
