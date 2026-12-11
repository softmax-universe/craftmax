# Command Deck live route learning

`launch()` always installs `mc_learn_route`; there is no missing provider injection
or simulation fallback. Speaker selects this typed actuator for a missing movement
composition, supplies a discovered body and explicit integer waypoints, and reports
its concise `face_text`. Example AIDE actuator arguments:

```json
{"body":"h_observed","waypoints":[{"x":5,"y":64,"z":0},{"x":9,"y":64,"z":3}]}
```

## Deliberate scope

Only fixed routes of **1–4 waypoints**, using advertised `mc.goto` and `mc.query`,
are supported. Arrival means within **one block**, matching the Adapter contract;
this is not exact teleportation. This does **not** qualify arbitrary prose,
building, crafting, inventory manipulation or general model-generated objectives.
The default production generator compiles the typed route into a sandboxed FSM;
it is not an LLM and needs no separate model credentials. A trusted host may use
an existing authenticated `createLLMProvider` instead; generated code receives no
IO/objective/rollback authority and is confined to these exact route arguments.

The controller classifies the required operations, sandbox-checks the generated
source, executes it through `createLiveTrialVerifier`, then saves the verified
source plus digest-bound live provenance in
`AIDE_WORKSPACE/skill-memory/routes/`. The key includes body, owner and ordered
waypoints. Identical later requests reload the definition without generation and
**execute and verify again**; a prior success never proves today's world result.
Missing primitives flow through the existing persistent `factory_ticket` slice
when the Deck has its Factory store. They are never called learned skills.

## Live proof and cleanup

- Every act retains the exact unique Connector envelope with `source: adapter`,
  transport ID and terminal receipt. Local/protocol/unknown outcomes do not qualify.
- Negotiated Connector pacing is observed before sending; sends are never retried.
- State pulls subscribe before a real inventory query and wait for the Adapter's
  `afterResult` state event. Cached `mc_state` is not a live objective witness.
- Each ordered leg needs an arrival receipt; a fresh final state must satisfy the
  last waypoint radius, with unchanged health and inventory. No arbitrary world
  delta is inferred from generated `done`.
- At most three candidate trials occur. A known failed trial returns this body's
  position to its starting **exact cell** and verifies state before any retry.
  The rollback itself can fail because native goto has a radius: that is fatal,
  not successful cleanup. Health/inventory drift also requires reconciliation.
- Owner Stop, body/route replacement, disconnect, presence/Stop epoch changes,
  uncertainty or unverified cleanup retire the controller without new rollback
  mutations. Inspect/reconcile the helper and restart the Deck before trying again.
  This is not durable in-flight resume or a general world transaction mechanism.
- Bridge and direct Deck movement controls cannot replace a live trial; Stop
  fences its producer first. Adapter claim, reach and owner checks still apply.

## Fast checks

```sh
node --test connector/test/skill-controller.test.mjs connector/test/skill-bridge.test.mjs skills/cogent/tests/live-trial.test.mjs
```

These are pure Node/synthetic-world checks, including actual loopback AIDE and
Connector sockets. They are **not Paper, live inference or launch acceptance**.
