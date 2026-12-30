# Endpoint Connector Host Observers

Kind: contract

Loopback tests witness offline transport behavior only, not a live server.

- **transport.follow-start-observer-isolation** A host `onStarted` callback for `mc.follow` that throws does not disconnect the endpoint: helper routes and pending actions stay, the matching `mc.state` is still delivered, the adapter receipt settles the follow once, the callback is not called again and nothing is resent. The Connector reports the fixed status `follow-start-observer-failed` without the error text, and a throwing `status` listener is ignored there. Witness: `connector/test/follow-start-observer.test.mjs`.
