# Endpoint Connector Routing

Kind: contract

Loopback tests witness routing only, not a physical mesh migration.

- **transport.departure-route-fence** Once the server that owns a helper's route sends `body.departed`, the endpoint Connector drops that route before any log or notification callback, delivers the departure once, and answers fresh actions with a local `disconnected` until a `body.appeared` installs a route again (`body.arrived` carries no capability roster and installs none). A late departure from a previous owner neither removes nor notifies through the replacement route. A receipt already pending can still settle; nothing is resent. Witness: `connector/test/protocol.test.mjs`.
