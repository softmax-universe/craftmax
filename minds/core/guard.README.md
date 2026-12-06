# Passive claim observer (Part of #63)

`initialGuardMemory` / `guardStep` are exported by public core `index.js`.
This separate pure JSON observer has no job slot, physical action, model port,
clock, network, game-chat command or body-kind switch. It works with a helper
that advertises `mc.reply`; movement and inventory capabilities are irrelevant
to watching. A host must explicitly opt in; nothing starts guarding by default.

Authenticated host context:

```js
let memory = initialGuardMemory({body, owner, claim: {min, max}, capabilities});
const out = guardStep({kind: 'mc.state', body, seq, payload: data}, memory);
memory = out.memory;
```

The host binds `body`, pseudonymous owner ID and capabilities to the validated
`body.appeared` in the current authenticated adapter session. It supplies the
actual inclusive claim geometry from authoritative admission, never owner text,
a model response or custom block/entity names. The wire does not currently carry
claim bounds: the disposable proof pins the reference fixture's real claim
implementation, as the landed mining fixture does. This is not production
claim-context integration or a new the host server event/authority contract.

Feed validated state notifications in wire `seq` order. Duplicate/older sequences,
wrong bodies, malformed player identities/positions and contradictory duplicate
player rows do nothing. Only `minecraft:player` with a pseudonymous identity can
trigger a report. The owner's identity is ignored. World names and data classes
are never copied into memory or text. The only output is fixed `mc.reply` text,
`Someone entered your claim.`, addressed to the helper's owner by the existing
moderated adapter route. No visitor identity, player command or physical task is
emitted; no fighting, pushing, following, blocking, digging or placing.

## Visit and delivery fences

Each explicitly observed stranger inside the claim produces at most one report
per observed visit. Only a later explicit position outside the claim rearms that
identity. Absence, truncation, occlusion or a missing entity field is not proof of
leaving. This is intentionally conservative: a visitor who leaves and returns
entirely outside visibility does not cause another report. Bounded wire views
cannot prove unseen movements or universal whole-claim surveillance. Block
changes also lack other-hand attribution; reporting those is not implemented.

An offline owner receives no speculative queued notice. If the same visitor is
explicitly observed still inside when the owner is online, report then. If the
visitor has explicitly left first, no stale notice is sent. Reserve the visit
latch before dispatch; rejected, moderation-dropped or uncertain replies are not
retried. Delivery is at-most-once, not an assertion that a disconnected owner
received anything. The host must preserve the emitted correlation ID when
sending through the ordinary paced connector, and must not replay it after a
session/claim change. Adapter moderation and owner availability remain final.

One observer per body/session/claim revision. `body.gone` and explicit host
`guard.stop` permanently fence that instance. Discard it when admission, claim,
owner, session, kill or runtime policy changes. Host kill/stop must cancel queued
unsent reports before dispatch, not merely stop feeding observations. The memory
holds at most 256 distinct visitor identities; exhaustion fences permanently
instead of evicting old latches and duplicating reports. Host routing across
helpers, persistence, reconnect reconciliation and integration with the job/team
slot scheduler are not shipped here.

## Verification and remaining #63 work

- `node --test minds/test/guard.test.js`: frozen deterministic steps, owner/body/
  sequence gates, malformed evidence, explicit departure, absent/truncated views,
  offline owner, failed replies, permanent stop and bounded non-evicting latches.
- Owned loopback reference Paper, explicit absolute `CRAFTMAX_STATE` and server
  environment loaded: `node evals/jobs/run.mjs --only guard`. This selector sets
  `CRAFTMAX_GUARD_PAPER=1`; direct test discovery skips the destructive fixture.
  It spawns a walking golem, walks a real stranger across the claim edge, observes
  private owner chat, validated wire, operator audit and unchanged world/body/
  inventory/visitor health, then replays the observation tape. Fixture queries
  obtain extra real states; they are not guard outputs or physical work.
- Heavy main/scheduled `paper-stories-and-soak` includes the explicit guard gate;
  fast PR smoke and the partner kit stay unchanged.

This is the first coherent slice, not `T-JOB-golem`, full `T-JOB-team`, a live
model measurement or completed US-GOL owner stories. The walking basement
(including the design walkthrough's border crossing), capability-aware mine/
build/haul routing, two-helper region ownership/work stealing, and the fair
correctness/zero-mutual-rejection/faster-than-allay timing comparison remain open.
The landed mine/build reducers still use aerial waypoints; do not send them to
a walker unchanged or script RCON excavation and call it mind execution.
