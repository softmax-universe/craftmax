# Test-only real Wasm outbound host

This is a disposable connector integration fixture, not a production host or a
qualified guest publication. It serves the **actual** `coglet-runtime`
`RuntimeService` at **surface-0.2** through `SurfaceListener`, with WAMR, the real
`coglet_v0.emit` import and transactional WASI reads of `/data/inbox.jsonl`. No
provider/model, host script or `initial_actions` is used.

## Build and unit verification

From the craftmax root, with the coglet clone alongside craftmax:

```sh
rustup target add wasm32-unknown-unknown
cargo build --locked --manifest-path connector/runtime/guest-fixture/Cargo.toml
cargo test --locked --manifest-path connector/runtime/guest-fixture/Cargo.toml
```

`build.rs` compiles the checked-in no_std `guest.rs` into a real core Wasm module.
The two native unit tests run that module with measured WAMR compute against the
real body adapter and a fake game server, asserting dig then place only after a
succeeded dig receipt, and no place after failure. They are unit fixtures, not
Paper evidence.

## Supervisor interface

Launch **the built binary directly**, not `cargo run`, so that the PID the
adapter pins is the runtime's:

```text
target/debug/craftmax-real-guest-fixture SOCKET NEW_WAL
```

It writes JSON lines to stdout:

1. `{"fixture":"ready","pid":PID,"uid":UID,"profile":"surface-0.2",...}` once it
   is listening. Start `craftmax-minecraft-body-surface serve` with `socket`,
   `runtime_pid=PID`, `runtime_uid=UID`, surface `surface:` followed by 64 `2`s,
   coglet `coglet:` followed by 64 `1`s and `operations=["mc.dig","mc.place"]`.
2. A runtime-owned timer wakes the guest, which emits `mc.dig` at `4,78,0`. It
   reads the outcome from its inbox and only then, if `succeeded`, emits
   `mc.place` at `4,78,2`.
3. `{"fixture":"settled"}` once the guest has consumed both receipts of every
   action. Send the adapter `SIGTERM`.
4. `{"fixture":"complete","actions":[...],"records":[...],...}` with each action's
   durable outcome and its `mc.result`, then exit zero. It requires two successful
   actions and committed, nonzero-compute native records.

The whole session has a real 60-second bound. A failed receipt, protocol refusal,
EOF or deadline exits nonzero.

## Compatibility boundaries

Rust dependencies inherit the root `Cargo.toml` workspace Coglet revision and are
locked in the root `Cargo.lock`. The catalog is the adapter's pinned
`minecraft-body.catalog.v1.json`.

Use `cargo build --locked --manifest-path connector/runtime/guest-fixture/Cargo.toml`
from the repository root. Unit success alone is not an end-to-end pinned-SDK,
Paper, physical-world, replay qualification, or deployment claim.
