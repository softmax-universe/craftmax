# Current-provenance local runtime component

This is a working component for the pending Slice 3 launcher, NOT that launcher
and NOT a production enrollment service. It does not connect to Paper, enroll
WorkRouter links, supply a model, or start the owner helper. Do not feed its raw
actions directly to an actuator: the parent must first retain native WorkRouter
admission and obtain a body-bound assignment.

## Required invariants

- Each instance uses a distinct, newly created private state directory. The real
  `RuntimeService` owns and locks `runtime.wal`; the real `NativeEngine` executes
  the ABI 1.0 Wasm. Existing state is never adopted or restarted with uncertain
  actuator/model custody. Use an owned, protected parent directory.
- Package with genuine input bytes: raw Cargo Wasm, a source snapshot/archive,
  actual recipe and actual policy. The public Coglet builder applies the R3
  canonicalization, validates the WAMR ABI/budgets, and emits a current `2.0`
  build record. Hashes are computed from the provided bytes, not copied from a
  historical conformance fixture. This is unsigned local packaging, NOT a
  signed build attestation or proof that a remote builder ran the recipe.
- Parent/configuration files are trusted local inputs. The finite local-demo
  catalog and operation grants are checked with `admit_manifest`; this is not
  `DeviceHandler` managed installation or a network authority lease. Only the
  parent may derive observations from authenticated current Paper/Surface state
  and authorize the pinned model route. Do not expose stdio as a network API.
- Model returns supply only a pending request ID and output. The component
  constructs the source identity/correlation from its configured gateway and
  retained native request; a model cannot submit a boundary, source or grant.
  The native inbox and request ledger accept the correlated reply.
- Before any native mutation, invalid clocks/sequences/request IDs are rejected
  without writes. After native mutation begins, an error permanently fences that
  instance. Any child exit/EOF is authority loss to the parent, never permission
  to replay an action. The parent must revoke actuators/cancel native outstanding
  work BEFORE requesting guest shutdown or reaping a failed child.
- Input lines are bounded at 32 KiB before parsing. A local installation accepts
  at most 3,600 ticks/replies, after which it must be retired. Private WAL/audit
  history contains observations and must not be sent to the model or published.

## Suggested integration mechanism

Build the component after building the guest:

    cargo build --locked --release --target wasm32-wasip1 --manifest-path ../Cargo.toml
    cargo build --locked --manifest-path Cargo.toml

From this directory, its executable accepts:

    target/debug/craftmax-village-local-runtime package RAW_WASM CONFIG SOURCE_ARCHIVE RECIPE POLICY NEW_PACKAGE
    target/debug/craftmax-village-local-runtime serve-local-demo PACKAGE NEW_PRIVATE_STATE_DIRECTORY TRACE_ID

`CONFIG` is the full trusted `Config` from `../src/lib.rs`, not the incomplete
persona template. ABI principals must be real provisioned identities when used
with native links; friendly aliases are not credentials. Packaging does not
confer body authority. `TRACE_ID` is 32 lowercase hexadecimal characters.

The parent's inherited stdin sends one newline-terminated JSON object:

    {"op":"tick","time":1000000,"observation":{"sequence":0,"active":true,"nearby":null,"said":null,"click":null},"answer":null}

Later `answer` can be `{"request":"<pending ID>","output":{"landmark":0,"line":null}}`.
Time is strictly increasing logical microseconds sampled by the trusted parent;
observation sequences start at zero and increment exactly once per accepted tick.
Replies return committed `actions` and `llm_requests`, not effect receipts. A
terminal `{"op":"shutdown","time":2000000}` produces a stopped receipt with no
new model/action calls. `active:false` is also terminal. Clean stdin EOF after an
active tick executes a guest shutdown barrier, but the parent's independent
authority-loss fencing remains mandatory on every exit path.

The current public boundary API seals an archive when appending a reply. This
component then calls `start_segment` on the SAME locked service. Native lifetime
IDs, pending wakes and request custody survive; it does not reopen/reconstruct a
WAL or reset the guest's data. This is a correctness mechanism, not a claim of
optimal long-session storage. A managed supervisor may use its authenticated
boundary staging path instead.

## Actual offline verification

The root `../check.py` builds raw Wasm, runs this suite, then the existing joined
five-guest/native-WorkRouter/actual-JavaScript-Surface qualification. Setup fetches
locked dependencies; execution uses `--offline`, with no inference credentials.

    CARGO_TARGET_DIR=../host/target cargo test --offline --locked -- --nocapture

The test creates five real current-provenance packages and five separate native
services/WALs. It checks independently scoped persisted memory, native correlated
recorded replies, guest-produced movement, wrong-reply nonmutation, duplicate
clock refusal, terminal shutdown, and independent native replay of both sides of
the reply segment transfer. It also executes the real binary to check stdio
shutdown, terminal inactive observation and oversized-message termination. This
suite has no Paper actuator and is NOT physical village or six-Coglet launcher
acceptance; the existing `host/` custody suite supplies complementary offline
WorkRouter/Surface coverage.
