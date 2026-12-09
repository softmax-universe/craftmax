# WebSocket build interruption investigation (not a repair)

Card: t_ddbdc6ed79ab4fc9
Base: 267b066 (current main at investigation start).

## Verified on unchanged production source

The opt-in `connector/paper/ws-build-probe.test.mjs` runs real Paper 1.21.8,
the real Connector and Aide2Bridge, and a loopback scripted AIDE relay/backend.
It is not a live AIDE harness/model qualification. With production watchdog
intervals it completed 144 two-cell builds (72 fill_area + 72 blueprint), plus
144 nearest_blocks pull queries, over 95,629.870016 ms. Generation remained 1,
there was no active-window reconnect and no `resting while disconnected.`
message. The test passes on the unmodified base; this is a baseline diagnostic,
not proof of a fixed recurrence or of large-build/backpressure behavior.

The fixture deliberately replaces its initial driver transport. It observes
and excludes that setup disconnect notice before opening the measured window.
Final teardown also terminates the transport and can log 1006; it is not an
active-window failure. Earlier harness attempts failed on reach/material
scaffolding, and one reached 95s but counted the intentional setup notice.
Their logs are retained in the evidence archive, not represented as passes.

`npm --prefix connector test`: 266 tests, 264 passed, 2 skipped, 0 failed.
Initial Java suite: 613 tests, one failed because minds dependencies were not
installed yet; after `npm --prefix minds ci --ignore-scripts`, the exact failed
HelperBodiesCommandTest test passed. The entire Java suite was not rerun.

## Distinct close paths, do not conflate them

- Connector/index.mjs:186 and :262-269 refresh lastReceive on data and controls.
  Endpoint.java:200-203 refreshes lastSeen on pongs; its own liveness executor
  is independent of Paper ticks. No missing-pong-handler defect was found.
- Connector/index.mjs:378 independently terminates a session missing a terminal
  result at action deadline + resultGraceMs. AIDE defaults deadline_s to 30
  (connector/aide2.mjs:69), with default grace 5000ms (index.mjs:33).
- A held-result control using the real Node Connector against its loopback test
  endpoint closed after 35,006.840654ms despite receiving three pongs. This
  reproduces the duration, NOT the cause of the reported production failure.
- Connector's terminate produces Paper 1006; that code alone cannot distinguish
  missing receipt, malformed frame, socket error, host stop, and silence.
- Existing `connector/test/fences.test.mjs` intentionally requires missing-result
  fencing even with pongs. Do not extend/remove it merely to hide 1006.

## Required invariant

Healthy live work must retain session custody; loss/uncertainty must still
cancel without replay. A passing baseline cannot establish the exact cause of
an unreproduced live failure. No production timeout or disconnect semantics
were changed. The incident remains **not reproduced**, not repaired. The card's
recorded vetter ruling permits closing that investigation once diagnostics and
the baseline probe land through reviewed, green CI; it does not establish the
original root cause or waive that uncertainty.

## Suggested next mechanism

If the failure recurs, retain the actual failing host/path and a redacted complete failure window:
Paper latest.log, Connector status/wire log, exact operation/ID/deadline and
terminal result (or its absence), deployed git SHA, adapter jar digest, and
non-secret liveness/area configuration. Prefer read-only access to the running
failing connector so its ws.terminate stack and pending ages can be sampled.
Connector backoff status now reports the termination cause, last-receive age,
pending count and action ID/op/age/deadline before pending work is settled.
No peer-supplied close reason, error text, arguments or player chat is included.
Never include bearer tokens, RCON passwords, or unrelated player chat.

The mini tailnet host had no reported server at the standard repository/cache
paths; mbp SSH timed out. The owning session could not be read via cross_session
(owner_mismatch), and session search did not support the backing Aurora query.
The original log window/process remains unavailable. The settlement run retried
the owning-session read (still owner_mismatch), checked the mini's three known
repository/state roots (all absent), and found no supplied original log in its
fresh workspace. This is unavailable evidence, not proof the live defect is fixed.

## Rerun the owned fixture

Settlement verification on base `73433c2` plus diagnostic/test changes:
`settlement-probe.log` and `settlement.json` retain 95,260.035701ms of activity,
139 completed two-cell builds and 139 successful pulls, generation 1, no
active-window close/backoff/resting notice. Connector tests: 290 passed, 2
optional harness tests skipped, zero failures. Full Java suite: 613 tests,
zero failures/errors/skips. `repopt doctor . --run-probes --quiz` passes 125
checks, with two inherited project-note section-size warnings. Workflow
`actionlint -shellcheck= .github/workflows/demo.yml` passes. These are scoped
baseline/diagnostic results, not a repair of the original live incident.

Install driver, connector and minds dependencies; build the adapter with Java21.
Choose unused loopback ports and a fresh CRAFTMAX_STATE. For this run:

    export CRAFTMAX_STATE="$PWD/.paper-ws-build"
    export MC_PORT=28765 RCON_PORT=28775 ADAPTER_PORT=28780
    export CRAFTMAX_FILL_AREA=true CRAFTMAX_BLUEPRINT=true
    demo/server.sh up
    eval "$(demo/server.sh env)"
    node --test connector/paper/ws-build-probe.test.mjs
    demo/server.sh down

Use the checkout containing the probe. No live provider credentials are needed.
The measured scope is repeated two-cell builds with operator material/terrain
reset, not a large scene or a single >60s native action.
