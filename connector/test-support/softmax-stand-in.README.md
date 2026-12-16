# Private Softmax loopback fixture

Run `node --test connector/test/softmax-stand-in.test.mjs` from the repo root.
Import `startSoftmaxStandIn` and `TEST_TOKEN` in connector tests only. This is
not a new public API, gateway, credential store, player client or generic runtime.
It does not implement credential deletion or complete issue #139.

## Provenance

This implementation was written independently from the consuming SDK's HTTP
shapes (`rust/src/workspace.rs`) and wire documentation (`PROTOCOL.md`) at
`softmax-universe/aide-sdk` revision
`825d959072e04c5b80ec3797ef1bde5b14c90ce7`. No source text is included from
that repository. The Pomme `stand_in.rs` source was inspected in the prior
attempt, which discovered GPL-3.0-or-later licensing. That unpublished draft
(commit `86878af0f6c07f6d4c3f745db620648f0e13f89e`) must not be published or
used as implementation material. This retry did not read or reuse that draft,
its tests, its README or the GPL source. This is not a claim of legal clean-room
certification; the provenance and retry directive are recorded on the card.

## Fixture controls

`await startSoftmaxStandIn({ script, ...options })` binds an ephemeral port on
IPv4 `127.0.0.1` only. It never opens an outbound connection. The returned
`baseUrl` serves the account/workspace HTTP requests; `relayUrl` is the one
workspace's AIDE 2 frontend socket. Call and await `close()` in test cleanup;
repeated calls return the same promise. Teardown terminates WebSockets and raw
HTTP sockets and clears authentication timers rather than waiting for clients.

HTTP requests require `Authorization: Bearer <token>` (`TEST_TOKEN` by default).
The account defaults to `fixture@example.invalid`. `workspace` is a private
fixture option with `{ provisioning_id, player_id, status }`, or `null` for
no workspace. GET `/whoami`, `/v2/hermes`, `/players`, POST `/v2/cogents`, PUT
`/v2/cogents/:player/hermes` and PUT `.../hermes/lifecycle` cover the consuming
SDK discovery/provision/resume sequence. This is not an account service emulator.

WebSockets require the exact `aide.2` protocol and first-frame `{auth:{token}}`.
The fixture emits a binding and presence, answers `hello`, `chat.history`,
`chat.cancel`, and `chat.send`, and emits `chat.message` for accepted user text
and each scripted reply. No model is involved. Unknown methods are unsupported.

`script` accepts these private test controls:

- `refusals`: number of incoming RPC frames refused before ordinary processing.
- `refuse_as`: `starting` (default), `paused`, `gone`, `forbidden`, `unavailable`.
- `bad_gateways`: number of otherwise-valid upgrades returning HTTP 502.
- `refuse_credential`: reject HTTP credentials and close socket auth with 1008.
- `lost_sends`: accept chat sends into history, then drop the connection before
  sending their receipt. Reusing a retained ID returns the original sequence.
- `replies`: array of strings, consumed once per new accepted chat send.

Counters are finite integers in 0..10000; replies are at most 200 strings of
64 KiB each. History and send deduplication retain the newest 200 entries;
this bounded fixture does not promise indefinite replay or full relay parity.
The deterministic message timestamp is fixture data, not an observed event time.

## Capture and limits

`requests()` returns a deep snapshot of incoming HTTP, upgrade, auth and JSON
frame records with increasing local `seq`. `captureLimit` defaults to 200
(maximum 10000), `captureBytes` to 4096 (64..10000). Oldest records are evicted;
`droppedRequests` reports how many. Oversized entries retain only a bounded
prefix with `truncated: true`; sequence order is never renumbered.

HTTP bodies and arbitrary headers are not retained. Authorization presence is
represented as `[REDACTED]`, URL queries are excluded, and auth-frame values are
never stored. Configured token occurrences and ordinary `Bearer ...` strings in
other frames are redacted before truncation. This is a test capture, not a
production secret scrubber: never send real credentials or sensitive data.

Incoming HTTP bodies are limited to 64 KiB; WebSocket messages to 1 MiB.
`authTimeoutMs` defaults to 1000 (1..10000) to bound missing first-frame auth in
tests. Binary frames close with 1003, oversized frames with 1009; malformed
post-auth JSON is ignored. Tests use only owned loopback HTTP/WebSocket traffic.
These results establish fixture behavior, not gateway credential lifecycle,
physical Minecraft success, live Softmax compatibility or complete AIDE coverage.
