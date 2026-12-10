# FSF body lease bridge (serial integration slice)

`bindFsfBody({connector, body})` is an opt-in, trusted-host boundary. It is not a
Coglet runtime, planner, native body surface, or launcher cutover. The existing
launcher still uses AIDE. Native Fast/Slow/Face embedding, IntentReport projection
and Factory patch verification remain required parent integration work.

Required invariants:

- One active opaque lease per binding/body; create exactly one binding per body.
  Only the trusted embedding may acquire leases. Do not expose acquire to Factory
  or untrusted guests. Labels are not authentication. Factory gets no body API.
- `acquire('fast'|'slow')` rejects until the prior lease is paused. `pause(token)`
  immediately revokes old action admission, then sends one reserved `mc.stop`.
  Duplicate in-flight pause calls share the same promise; no queue or retries.
- `pause` returns `{paused,outcome}`. Only `paused === true` may become a native
  body.pause acknowledgement. That requires an adapter `done/stopped` receipt on
  the identical route object, not just the same server/generation/body string.
  Local pacing/disconnect, protocol error, refusal, route loss and owner Stop
  never acknowledge quiescence. Throws also leave the lease unconfirmed.
- Every world action goes through Connector.act with a final restrictive lease
  fence. No raw socket, alternate effects or user-supplied admission callbacks.
- New route incarnation invalidates every old token. Fresh route authority alone
  is not mission continuation: trusted host must reconcile owner/Stop state and
  native task custody before explicitly acquiring again. Never replay old work.
- Owner Stop or disconnect blocks the current incarnation. Close permanently
  revokes the binding; it does not claim physical cancellation. Dispose only as
  part of host teardown, never as a preemption acknowledgement.

Suggested embedding:

    const bodyPort = bindFsfBody({connector, body});
    const slow = bodyPort.acquire('slow');
    await bodyPort.act(slow, 'mc.goto', {x:12,y:80,z:8});
    const paused = await bodyPort.pause(slow);
    if (paused.paused) { /* publish correlated native pause acknowledgement */ }

Pin owner and native coglet identity outside this module. Do not project a
running builder without a live non-terminal task/run, and never task_update a
terminal task; reject it or create a new task. This module mutates no task store.

Verification (pure Node, no models/Paper):

    node --test examples/aide-command-deck/test/fsf-*.test.mjs

Real loopback Connector tests exercise receipt-gated preemption, reserved Stop,
reentrant final admission and route ABA. These are not physical Paper or native
Coglet execution/latency evidence. No claim of sub-50ms native reflexes is made.
