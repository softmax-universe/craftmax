# Runtime side of the connector (Part of #41)

The runtime side is coglet **surface-0.2**, served by the Rust
[Minecraft body adapter](minecraft-body-surface/README.md). The runtime's
`SurfaceListener` owns the socket; the adapter dials it south-to-north and speaks
the game's JSON-RPC WebSocket on the other side. Grants, admission, the durable
ledger (`ledger.log`) and the kill latch (`kill.latch`) belong to the pinned
`coglet-surface-rust` SDK.

`vendor/` is the unused Surface 0.1 Python SDK. Nothing runs, imports or ships it
in the endpoint image. It is deleted in a separate change because one diff with
the cutover is too large to review.

## Required invariants

* Peer UID (and PID, when the supervisor pins `runtime_pid`) is checked from the
  kernel before hello. Claimed identities are not authentication.
* One process binds one coglet to one body. A changed binding needs a new surface
  identity and state directory.
* The grant is not renewed, a session never reconnects or replays, and only an
  explicit local `reset` clears the latch.
* Game event and result `data` is carried as the game's own JSON text, so the
  float-free CBOR profile never rounds a number.

`minecraft-surface.mjs` and `minecraft-native/` are the separate `intent.work`
WorkRouter binding.

## Verification

    cargo test --locked -p craftmax-minecraft-body-surface
    cargo test --locked -p craftmax-real-guest-fixture   # needs wasm32-unknown-unknown

The first runs the adapter against the real `coglet-runtime` listener and a fake
game server. The second adds a real Wasm guest.

## Native guest acceptance

The [native/WAMR guest](guest-fixture/README.md) and `paper.test.mjs`: build both
binaries, install the driver, connector and minds dependencies, start an owned
disposable Paper with `demo/server.sh`, load its environment and run

    cargo build --locked -p craftmax-real-guest-fixture -p craftmax-minecraft-body-surface
    node --test connector/runtime/paper.test.mjs

Optional `CRAFTMAX_RUNTIME_CAPTURE=/absolute/new-guest.json` captures source
hashes, actual durable outcomes, adapter audit and owner/RCON views. This is not
100-helper/two-server acceptance, a one-hour limits run or production guest
scheduling. A local failure is not proof of rollback of world effects.
