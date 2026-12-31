# Endpoint Connector Host Observers

Kind: contract

Loopback tests witness offline transport behavior only, not a live server.

- **transport.stop-close-observer-isolation** A throwing `transport-closed` observer cannot interrupt explicit shutdown across adapters: each stopped authenticated generation is notified once, sockets terminate, routes retire, timers clear and pending actions settle exactly once as local `cancelled/disconnected`, without reconnect or replay. The fixed `transport-close-observer-failed` status contains no observer error text; throwing diagnostic listeners are ignored. Reentrant stop/start may deliberately create replacement sessions, which old shutdown cleanup and old socket callbacks must not damage. Witness: `connector/test/reentrancy.test.mjs`.

- **transport.follow-start-observer-isolation** A host `onStarted` callback for `mc.follow` that throws does not disconnect the endpoint: helper routes and pending actions stay, the matching `mc.state` is still delivered, the adapter receipt settles the follow once, the callback is not called again and nothing is resent. The Connector reports the fixed status `follow-start-observer-failed` without the error text, and a throwing `status` listener is ignored there. Witness: `connector/test/follow-start-observer.test.mjs`.

- **transport.status-observer-isolation** All Connector status publication is best-effort: a throwing status observer cannot disconnect a ready adapter, escape transport callbacks, suppress transport-loss delivery or pending settlement, prevent bounded reconnect/refusal, or skip later status observers. Listener snapshots preserve once semantics; failures emit no recursive diagnostics or observer error text. Reentrant stop/start replacements remain fenced from old callbacks; no actions are replayed. Witness: `connector/test/disconnect-diagnostics.test.mjs`.
