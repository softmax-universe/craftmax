# Test-only real Wasm outbound host

This is a disposable connector integration fixture, not a production host or a
qualified guest publication. It uses the sibling **actual** `coglet-runtime`
`RuntimeService` + `SurfaceSession`, WAMR, the real `coglet_v0.emit` import, and
transactional WASI reads of `/data/inbox.jsonl`. No provider/model, host script,
`initial_actions`, Python runtime peer, or adapter modification is used.

## Build and unit verification

From the craftmax root, with the coglet clone alongside craftmax:

```sh
rustup target add wasm32-unknown-unknown
cargo build --locked --manifest-path connector/runtime/guest-fixture/Cargo.toml
cargo test --locked --manifest-path connector/runtime/guest-fixture/Cargo.toml
```

`build.rs` compiles the checked-in no_std `guest.rs` into a real core Wasm module.
The two native unit tests run that module with measured WAMR compute, assert dig
then place only after a succeeded dig receipt, and assert no place after failure.
Their in-process surface inputs are explicitly unit fixtures, not Paper evidence.

## Supervisor interface (Linux UID/PID authenticated)

Launch **the built binary directly**, not `cargo run` or a shell whose PID would
be confused with the runtime process:

```text
connector/runtime/guest-fixture/target/debug/craftmax-real-guest-fixture SOCKET NEW_WAL
```

Keep stdin/stdout pipes open. NDJSON stdout/stdin orchestration:

1. Host emits `{"fixture":"ready","pid":PID,"uid":UID,"profile":"surface-0.1",...}`.
2. Provision/start the existing `binding.py` with `runtime_pid=PID`,
   `runtime_uid=UID`, surface `surface:` followed by 64 `2`s, coglet `coglet:`
   followed by 64 `1`s; bind only `operations=["mc.dig","mc.place"]`, `events=[]`.
   Use the real selected helper/body and endpoint. The binding listens; this host
   **dials** its existing Unix `runtime.sock`.
3. Send `{"peer_pid": BINDING_PID}` plus LF to host stdin. Host authenticates the
   binding with Linux `SO_PEERCRED` (same UID and this exact PID).
4. Host negotiates and emits `{"fixture":"bound","epoch":...}`. Independently
   wait for the actual connector helper route to become available, then send
   `{"run":true}` plus LF. This gate prevents startup routing races; it does not
   supply actions, outcomes, deadlines, or guest state. Health pumping continues
   while waiting.
5. A runtime-owned bootstrap timer wakes the guest. Guest emits fixed
   `mc.dig {x:4,y:78,z:0,expectedBlock:"minecraft:dirt"}`, ID `a` repeated 32 times.
   Runtime durably appends its real outcome and wakes `runtime.inbox`. The guest
   reads the announced exact inbox line through WASI and emits fixed
   `mc.place {x:4,y:78,z:2,block:"minecraft:dirt",face:"top"}` (ID `b` repeated
   32 times) only when that dig's envelope status is `succeeded`.
6. After the second outcome is delivered to the guest, host emits
   `{"fixture":"complete","acts":[...],"outcomes":[...],"records":[...],...}`
   and exits zero. It requires exactly two successful outcomes and three
   committed, nonzero-compute native records. Keep the real WAL and correlate
   endpoint audit/physical observations separately.

Each action's deadline is computed **in the guest** from its runtime-supplied
logical time plus 30 seconds; the real supervised monotonic clock and
SurfaceSession clock mapping convert it to the binding's monotonic domain.
The whole outbound connection/run has a real `Instant` 60-second bound. No
logical clock override or deadline rounding workaround is installed. A failed
receipt, protocol refusal, EOF, expired lease, or deadline exits nonzero.
The completion scope label is workspace/null/null; surface-0.1 itself has no
scope field, so the label does not claim extra protocol authority.

## Compatibility boundaries

Compiled/tested sibling coglet HEAD:
`5d15d6c7859727530f8327a4333ed0cd7e8df955`.
Craftmax's Python SDK remains pinned at
`f185517c067632d71f07ec4ba89c442722587500`; nothing in vendor/upstream is changed.
The runtime setup explicitly selects **surface-0.1**, and negotiation/output
validation use only the frozen 0.1 rules, not a 0.2 ceiling/downgrade. The trusted
catalog declares two-component `mc.control`, `mc.dig`, and `mc.place` with input
URIs exactly matching `McOperation.uri` in the existing binding.

`RuntimeService::run_native` is private on current main. This is not a blocker:
public `SurfaceSession::pump_dispatch(supervised_now())` invokes the real native
scheduler. Outcomes are **not directly passed in the next handle event batch**:
they become `/data/inbox.jsonl` records and `runtime.inbox` wake events. The
fixture implements that real boundary rather than substituting a direct event.

The current trusted-catalog API rejects open `common:profile-map` schemas. Its
local fixture result IR therefore explicitly admits only the Connector's exact
successful dig/place envelope (`id`, `source=adapter`, `result` with
`status=done`, corresponding code, note and changed/held evidence). It grants no
new operation and fetches no schema URL. Additional operations such as `mc.stop`
or `body.*` events must not be advertised in this fixture: they are intentionally
not provisioned in its trusted catalog. Public action failure envelopes still
use the frozen common error profile.

The Cargo path dependencies intentionally use the inspected sibling clone; a
Cargo.lock cannot pin a path dependency's Git revision. Record/check that clone's
HEAD in integration evidence. Unit success alone is not an end-to-end pinned-SDK,
Paper, physical-world, replay qualification, or deployment claim.
