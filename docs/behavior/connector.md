# Endpoint Connector Routing

Kind: contract

Loopback tests witness routing only, not a physical mesh migration.

- **transport.credential-acquisition-deadline** Dynamic adapter credentials must settle within their own `handshakeMs` budget (default 5 seconds), before the separate socket/hello budget. Expiry invalidates that dial before bounded authentication backoff with forced refresh and eventual refusal after `maxAuthRetries`; late settlement cannot open a socket or disturb a newer acquisition. Settlement, stop, removal and replacement clear the timer. Normal authentication, credential redaction, TLS verification and no-action-replay remain unchanged. Witness: `connector/test/adapter-transport.test.mjs`.

- **transport.departure-route-fence** Once the server that owns a helper's route sends `body.departed`, the endpoint Connector drops that route before any log or notification callback, delivers the departure once, and answers fresh actions with a local `disconnected` until a `body.appeared` installs a route again (`body.arrived` carries no capability roster and installs none). A late departure from a previous owner neither removes nor notifies through the replacement route. A receipt already pending can still settle; nothing is resent. Witness: `connector/test/protocol.test.mjs`.

- **transport.server-auth-deadline** Unix peer-credential and TLS service-JWT upgrades must authenticate within `authTimeoutMs` (default 10 seconds, a positive timer-safe integer). Expiry destroys the pending socket; shutdown immediately fences admission and destroys pending upgrades without waiting for authentication. Late fulfillment or rejection after expiry, socket close or shutdown cannot upgrade or escape as an unhandled rejection. Every terminal path clears its timer and tracking; UID/JWT/scope checks and sanitized refusals remain unchanged. Witness: `connector/test/adapter-transport.test.mjs`.
