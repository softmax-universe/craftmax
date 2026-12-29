# Surface 0.2 Minecraft body adapter

The runtime side of the Minecraft connector. One process binds one coglet to one
body, with the pinned `mc` catalog `../minecraft-body.catalog.v1.json`, and
connects to the runtime's `SurfaceListener`. It is separate from the
`intent.work` WorkRouter binding in `../minecraft-native`.

```sh
craftmax-minecraft-body-surface serve config.json   # one runtime session
craftmax-minecraft-body-surface provision config.json  # create custody, dial nothing
craftmax-minecraft-body-surface reset config.json   # clear the kill latch, while stopped
craftmax-surface-peer SOCKET                          # test peer: JSON lines in and out
craftmax-minecraft-body-surface drive < request.json  # {"config":..,"actions":[[op,args]]}
cargo test -p craftmax-minecraft-body-surface
```

`config.json` is an owned 0600 file:

```json
{"surface": "surface:<64 hex>", "coglet": "coglet:<64 hex>", "body": "h_00000001",
 "state": "/private/state", "socket": "/run/coglet/surface.sock",
 "runtime_uid": 1000, "runtime_pid": 12345,
 "server": {"url": "ws+unix:///run/craftmax/adapter.sock"},
 "operations": ["mc.goto", "mc.stop", "mc.query"],
 "events": ["mc.body_appeared", "mc.body_gone", "mc.state"]}
```

## Wire

* Action results are empty on the surface, so each game response is first sent as
  an `mc.result` event (`id`, `status`, `code`, `data`), then `action.outcome`.
* Event and result `data` is the game's JSON text, unchanged. Decimals such as
  `hp` are never converted, because the CBOR profile has no floats.
* The catalog checks argument names, types and integer ranges. String patterns
  and cross-field rules (such as the `mc.goto` target choice) are checked by the
  game server.

## Safety

* The latch is set by `SIGUSR1` or by the game reporting `body.gone` with reason
  `killed`. It sends `mc.stop`, cancels in-flight actions and survives restarts.
* A cancelled, expired or revoked action sends `mc.stop`, which stops all work of
  the body. If the game refuses that stop, or does not confirm it within 2 s, the
  adapter drops the game link (which cancels the body's tasks) and exits. A
  refusal with `killed`, `unknown_body` or `switched_off` confirms the stop: the
  body cannot be running work, and the adapter stays connected.
* A game result over 261,000 bytes (the SDK caps one event at 262,144, below the
  game's 1 MiB receipts) is replaced by a `truncated` marker and the
  action fails with `receipt_too_large`.
* Actions closer together than `min_interval_ms` (default 100), or than the
  rates the game server advertises, are refused as `paced`.
* An expected mutation (the list in `connector/expected-delta.mjs`) is refused as
  `paced` while another awaits its receipt. An `mc.stop` that the game answers
  with `done` also ends that wait for a mutation sent before it; the stopped
  action stays open for its own receipt, which then no longer counts below. A
  refused or malformed stop answer ends nothing. After three identical ones that
  failed or changed nothing, the next is refused as `stall_detected`. A new body
  route or a restart clears the count.
* If the control loop makes no progress for 400 ms, the game thread drops the
  link (which cancels the body's tasks). No action frame is sent after its
  deadline or the grant's end.
* The one grant lasts `grant_us` (default 60 s, from start) and is not renewed.
  The process does not exit on expiry: the supervisor owns the session length.
* `mc.reply` sends only the reviewed `answerApproved` lines of
  `minds/reply-filter/rules.json`, within the owner's class length, to an online
  owner.

`serve` prints `{"status":"not_ready"}` once signals are handled, then a line on
each readiness change.

## Limits

* No durable owner-wide reply ledger. Lines the server drops are remembered only
  until the process exits.
* `villager.*` and `menu.open` are outside the single `mc` namespace.
* No endpoint audit log: the ledger keeps admissions and outcomes, not the game
  wire that the version 1 bridge wrote to `endpoint-audit.jsonl`.
* Version 1 state (`killed` or `receipts.sqlite`) is refused. Start a new state
  directory, after reconciling the old receipts and the reason for any kill.
* One connection per process: a lost game link ends it, with no reconnect.
* Game messages are limited to 1 MiB and checked only for the fields read here,
  not against the wire schema, and their rate is not limited.
* `wss://` trusts the built-in public roots only. A private CA is not supported,
  and `NODE_EXTRA_CA_CERTS` has no effect.
* One body per process, and the server token is inline in the config (the image
  service uses `tokenFile`).
