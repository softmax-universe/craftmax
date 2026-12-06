# Current-provenance local runtime component

This is a working component for the pending Slice 3 launcher, NOT that launcher
and NOT a production enrollment service. `serve-body` now joins a genuine local
WASM runtime to freshly signed, body-bound native WorkRouter links. It does not
connect to Paper, supply a model, or start the owner helper. The older
`serve-local-demo` seam still returns raw proposals: never send those directly to
an actuator. Only `serve-body`'s native `assigned` envelopes are executable by
the trusted parent Surface, subject to its independent current/deadline checks.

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
WAL or reset the guest's data. The context seed includes the monotonic segment
count: trace-local steps reset on transfer but lifetime effect IDs do not. A
fixed seed would repeat `Context::next_id` after an earlier look, correctly
aborting the guest. This supported SDK generation-seed policy preserves replay
without rewriting guest actions. This is a correctness mechanism, not a claim of
optimal long-session storage. A managed supervisor may use its authenticated
boundary staging path instead.

## Body-bound process and native custody

From this directory (so Cargo loads the guest's parent `.cargo/config.toml`):

    cargo build --offline --locked --release --target wasm32-wasip1 --manifest-path ../Cargo.toml
    cargo build --offline --locked --bins
    target/debug/serve-body RAW_WASM PERSONA BODY TARGET SOURCE_ARCHIVE RECIPE POLICY NEW_PRIVATE_DIRECTORY MODEL_ROUTE

Building from the repository root with only `--manifest-path` does NOT load the
guest's max-memory linker configuration; that artifact is correctly refused by
the current-provenance packager. Use the guest directory or this directory.

The trusted parent provides a persona template, actual Paper body ID and model
route. The process generates new principal keys in memory, enrolls independent
consumer/registrar grants, signs delegations and pins both sides of the native
Minecraft catalog link. Keys are never returned or written. The fresh private
namespace contains separate `work/origin.db`, `work/executor.db`, a real package
and `guest/runtime.wal`. Existing namespaces are never reopened.

The ready line contains `ready:true` and the resulting public `config`. `tick`
uses the same observation/answer shape above but has NO caller-supplied `time`;
the process samples its monotonic clock. The output contains `llm_requests` and
`assigned`, never raw `actions`. Each assignment traverses actual authenticated
loopback peering and both durable native routers before release. The parent
returns `{"op":"complete","report":<Surface report>}`; all original tuple fields
must match. A native `intent.report` returns to the origin before acknowledgement.

Required invariant: the shared Paper Surface must use the same deadline clock
coordinate, recheck its current authenticated body/click binding at the last
hop, and treat any child EOF/error/timeout as global actuator authority loss.
The process-local monotonic epoch must NOT be compared directly to another
process's relative `performance.now()`. `../runtime/body.mjs` supplies a bounded
owned-child transport and a conservative clock mapper: an explicit `clock` IPC
samples native time, and the parent uses the request's SEND instant (not receipt
instant) plus a rounding margin to overestimate, never extend, remaining budget.
`NativeBody.clock.now()` returns that body's calibrated microsecond coordinate.
Configure each `MinecraftSurface.now` with its body's clock and the one shared
`MinecraftVillageClient.now(request)` with the clock selected by original
request body. A zero-argument shared-epoch clock is still supported.

The transport sends no broker/provider environment into the child, permits only
one bounded exchange, invokes the required synchronous `onLoss` callback before
rejecting on timeout/EOF/failure, and reaps only its owned process. That callback
must immediately fence/close the shared Paper actuator; it is not a notification
to handle later. `../runtime/supervisor.mjs` now joins five bodies to ONE shared
client, routes model requests without making policy decisions, projects confirmed
finite ambient speech to sibling memory, and synchronously fences the connection
on child/observation/session loss before teardown. It requires an explicit
trusted local observation capability; no configured-coordinate or inferred
player-presence fallback exists. `../runtime/paper-observations.mjs` provides
one for the owned disposable loopback Paper fixture: staff-only `cmvillager
observe h_id` reads actual Bukkit entity UUID/world/position and nearby
classified players. Its per-connection nonce MUST equal the authenticated
`hello.result.session` nonce; a server name, cloned entity UUID or port guess
is insufficient. Old adapters may omit that optional wire field, but this
source then fails closed. Freshness is anchored to query SEND + 2.5 seconds,
not reply receipt or snapshot access. It retains only latest samples and private
current clicks, drains unrelated events, and synchronously fences on source
loss, session replacement or body removal. This is not a production staff API.

Required invariant: observation expiry fences the shared actuator even while a
native or physical future is pending. The supervisor samples accepted bodies
independently every <=100ms and preserves each body's previous hard deadline;
new evidence for one body cannot renew another, and late evidence cannot revive
a missed generation. Normal fixture tests publish explicitly synthetic samples
independently of native tick speed. Held-native and held-move tests stop one or
all streams and prove last-hop fencing before release/reap.

Villager work has a finite 30-second budget (within the wire's 60-second maximum)
to cover bounded native execution plus separate look/work assignment and report
round trips. The former 10-second budget demonstrably left <1 second at the
Surface during repeated real native segments. Neither the host nor model may
rewrite issued deadlines; observation freshness, private-click eligibility,
three-turn/60-second speech bounds and 5-second speech pacing are unchanged.
The owned `../../../demo/coglet-village.sh` launcher composes this component with
shared helper Surfaces and authenticated Paper observations. It requires either
an explicit movement-only recorded fixture or an installed trusted model module;
no provider is selected here. See the parent README for evidence boundaries.

After building `serve-body` and the guest from the directories above, run:

    node --test ../runtime/supervisor.test.mjs

These tests use real five-process WASM/native custody and ONE loopback adapter
fixture, explicitly synthetic game receipts and recorded model choices. They
exercise recurring look/model segments, finite hearing, private-click silence,
loss-before-reap ordering, actual child SIGKILL and clean shutdown. They do not
prove Paper effects. CI runs this loopback suite separately from the strict
no-network preload used for the original native/guest qualification.

Local grants expire after 30 minutes, independently of guest tick limits. Native
state is capped at 4,096 admitted requests and eight outstanding assignments per
installation; there is no eviction or retry. Logical microseconds and real Unix
seconds have separate roles: peering/deadlines use monotonic microseconds;
Authority expiry uses actual Unix seconds. Never feed Unix seconds to the
PeeringRouter's logical-clock callback.

`{"op":"shutdown"}`, inactive observations and EOF fence new dispatch. Clean
shutdown records cancellation for outstanding origin requests, revokes BOTH
native links, closes the owned loopback endpoints and retires the guest. A
failed delivery or dropped assign/report future also latches authority loss;
uncertain effects stay in the native ledger. This does not stop Paper by itself:
the parent must invalidate/reap its actuator FIRST, and must not claim that a
native cancel proves physical stop. Malformed IPC terminates this generation.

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
WorkRouter/Surface coverage. The added executable test starts five real
`serve-body` processes with ten distinct newly enrolled principals, exercises
actual guest → both native routers → assignment → synthetic receipt → native
report return, and verifies clean exits. Router tests cover foreign bodies,
wrong tuples, repeated reports, namespace reuse refusal, uncertain-work shutdown
and cancellation of in-flight assign/report futures. Unit controls deliberately
bypass the wrapper's `current()` predicate after close and prove the native
revoked links still deny admission/assignment.
