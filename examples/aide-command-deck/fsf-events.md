# FSF Connector ingress (first integration slice)

`bindFsfEvents` in `fsf-events.mjs` is an opt-in pure-Node normalization boundary.
It does not change `run.mjs`: the existing launcher still runs AIDE. No native
Coglet runtime, Slow Loop, Face, Factory, body lease or IntentReport is installed
by this module. Do not run both ingress consumers as independent world writers.

## Required invariants

- The host pins one Connector/server/body/owner and two distinct source identities.
  Attach before `Connector.start()`; a fresh matching `body.appeared` is required.
  Wire data never selects the source. Foreign bodies/owners, stale sequences,
  closed transports and unannounced generations cannot deliver owner requests.
- Every admitted `mc.heard` enters Fast as `user.request {intent: text}` unchanged.
  No regex classifier chooses Fast versus Slow. The installed Coglet trigger
  table makes that decision: an unknown intent produces `slow.route`, not a
  Factory build command. Other notifications enter `world.observation`.
- This module never calls `Connector.act`, queues, retries, or reports a builder
  running. An observation/ingress callback is not proof of an active task/run or
  a completed action. Remaining integration must reject updates to terminal tasks
  (or create a new task), and only claim a running builder for an active,
  non-terminal task/run.
- `deliver(event)` is a synchronous host-owned acceptance callback, not an async
  inference function. If it throws, the binding closes without replay. The host
  owns bounded runtime scheduling, effects, error handling and lifecycle fencing;
  detached delivery is not authorization for subsequent effects.

## Suggested embedding

    const ingress = bindFsfEvents({
      connector, server: 'paper', body, owner,
      userSource, worldSource, // host-authenticated surface:<64 lowercase hex>
      deliver: event => runtimeIngress.accept(event), // embedding supplies this
    });
    connector.start();
    // On shutdown: ingress.close(); connector.stop();

`runtimeIngress.accept` above illustrates a host callback; it is not an upstream
Node API. A separate embedding must encode and deliver native wakes. Bind once
per runtime/source lifetime; recreating a binding resets its local sequence and
requires a fresh source/runtime epoch. The binding does not reconstruct missed
notifications or replay work after reconnect.

The envelope follows Coglet `spec/messages/common.cddl`; supported live ingress
is documented in `coglets/fast-loop/{README.md,src/routing.rs}` (inspected revision
`e29a65b281f1de4e9671e4cc8a36f21a548d4756`). Sources have independent configured
identities; a monotonically increasing safe integer supplies `seq` and
`logical_time` across reconnects. Each event has a fresh 128-bit correlation ID.
These are local ingress IDs/clocks, not adapter action IDs or wall time.

Common CDDL excludes floating-point values. Observations therefore use
`state: {body, method, wire_seq, wire_json}`: `wire_json` preserves the validated
CraftMax notification (including fractional coordinates) as an opaque string,
without rounding or inventing a generic world-state schema. This is a replacement
state object, not a diff. No reflex is guessed, and observations without installed
reflexes route to Slow upstream. World-state interpretation belongs to the next
integration slice; this adapter does not claim sub-50ms native execution.

## Verification

    node --test examples/aide-command-deck/test/fsf-events.test.mjs

The focused suite is under two seconds locally and includes a real Connector
with a loopback synthetic adapter, identity/sequence/reconnect rejection,
lossless fractional data, zero action dispatch, and uncertain-sink teardown.
It is not Paper, live inference, Fast/Slow guest execution, or complete FSF proof.
The existing Command Deck CI glob includes this suite.
