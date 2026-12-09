# Authenticated runtime binding (Part of #41)

## Required invariants

The runtime side is coglet surface-0.1 at revision
`f185517c067632d71f07ec4ba89c442722587500`, not a new JSONL service.
`upstream.json` records byte hashes for the unchanged production Python SDK,
protocol, harness and surface cases copied from that private repository. These
files remain internal to this private repository; do not publish the vendor tree.
No network schema resolution or dynamically supplied implementation code is used.

* Only a supervisor-configured UID AND PID may connect. `UnixListener` verifies
  Linux SO_PEERCRED before emitting hello. The directory is owned 0700 and the
  socket 0600. Claimed coglet IDs and hello are not authentication. Same-UID
  hostile code requires OS isolation, as in the pinned protocol.
* The supervisor binds enrolled coglets to distinct helper IDs, configured server
  identities, action allowlists and optional event allowlists. Changes to these
  bindings, server URLs/IDs or local wire-schema bytes require reconciliation and
  a new surface identity/ledger. Runtime PID and credential rotation do not change
  historical action identity. The child inherits an anonymous descriptor containing
  the exact validated configuration snapshot; it never reopens the supervisor's
  mutable config path. The runtime cannot install grants or clear kill.
* Hello/version selection precedes capabilities revision 1 and a full persisted
  grants epoch. Expiry/replacement, disconnect, deadline and kill stop the entire
  endpoint-child domain. No child is restarted inside the same runtime session.
  A fresh authenticated session gets a higher persisted epoch. This deliberately
  favors safety over availability; revoking one coglet stops all current work.
  When one action closes that shared domain, all other admitted actions receive
  terminal cancellation custody on the next control turn, not their later deadline.
* Each advertised `mc.*` action uses the repository's exact local JSON schema
  (`#/properties/args`); SDK envelope/profile validation and selected JSON Schema
  validation both precede admission. The runtime supplies the absolute deadline
  translated into the hello adapter clock. Caller args never select another body.
  `mc.query` remains an action/receipt operation, matching the game wire; no extra
  runtime read API is advertised.
* Accepted/rejected envelopes and terminal results use the SDK's owned, locked
  SQLite WAL/FULL ledger. Exact retries return stored receipts, never another
  endpoint dispatch; changed reuse conflicts. Pending crash recovery records
  failed/unavailable, not success. Records are retained indefinitely, exceeding
  the 24-hour minimum; budget disk accordingly. Missing/corrupt ledgers fail closed.
* Child dispatch and endpoint wire/result custody are fsynced before socket send
  and result release. The audit ties SDK coglet/action/epoch to bridge token,
  child incarnation, configured server, connection generation and endpoint ID.
  Audit entries redact credential strings. They are evidence, never a replay queue.
  SDK terminal custody is committed before a runtime outcome is delivered.
* The inherited IPC is bounded length-prefixed JSON between trusted processes,
  NOT the runtime protocol. The runtime wire is exclusively SDK deterministic CBOR
  with u32be framing, the 1 MiB wire limit, bounded queues, health and silence stop.
  IPC EOF, overflow, short writes, unknown identities/tokens and invalid frames
  fail closed. Final child checks fence epoch, helper, route generation and deadline.
* The child receives a 400 ms monotonic dispatch lease, refreshed at 100 ms by the
  control loop and capped at the grants' shared exclusive expiry. Both the lease
  and action IPC carry that immutable expiry; the child rechecks it after durable
  audit writes, immediately before socket send, even if the parent cannot tick.
  Once an armed dispatch lease expires it cannot be renewed, even if fresh IPC
  is processed before an overdue watchdog callback.
  Before arming, a bounded five-second ready handshake allows child
  module startup; no server is dialled until a fresh post-ready lease arrives.
  A hung/dead parent loses its endpoint session without a runtime
  acknowledgement. This is a software watchdog, not a hardware timing guarantee.
  Required invariant: progress through a batch must not starve that lease, and a
  single hung call must still lose it. Suggested mechanism: the serialized host
  checkpoints the lease between selected events, completions and incoming/outgoing
  SDK frames, not only at the start of `poll()`. The Craftmax-owned `HostSurface`
  subclass checkpoints `_emit` before delegating unchanged SDK frame validation:
  operation validation and frame encoding are separate progress steps. The pinned
  SDK still owns all validation, custody and final authority checks. There is no
  background renewal, vendored-byte change or longer lease; a single stalled
  validation/encoding step still loses the 400 ms lease.
* Local SIGUSR1 kills/reaps the endpoint child before durable/queue work, writes a
  persistent supervisor kill marker, then marshals SDK kill on the control loop
  (no reentrant SQLite mutation from a signal handler). The binding treats a
  signal-invalidated polling handle as stopped, without hiding pipe failures on
  the current child, and marshals SDK kill before buffered results.
  `runtime_transport.py` retains the pinned SDK's framing/output queue and lifecycle while adding a
  SIGUSR1 output fence: only the nonblocking runtime write is signal-masked, and
  an already-requested kill defers output until SDK revocation. Private output
  also rechecks the exclusive grant expiry immediately before its syscall; a
  pre-select queue check cannot authorize transmission after expiry. No private frame
  begins transmission after local kill applies. Revoked partial private frames
  close the session as required by the pinned SDK queue. An already-open runtime
  gets kill/stopped health and cancellation outcomes. A new connection while
  latched closes without data. Only explicit local reset while disconnected,
  followed by fresh authentication/negotiation/grants, may resume.
* Private events are delivered only for their bound helper and retained epoch.
  Each event KIND has at most one enrolled owner in a binding: the frozen common
  event envelope has no recipient field. Use distinct per-helper surfaces when
  multiple coglets need the same private event kind; never broadcast one helper's
  chat/state to all coglets with a shared `mc.heard` grant.

## Suggested mechanism: provision and run

Install Node 22+, Python 3.11+ and dependencies from the repository root:

    npm --prefix driver ci
    npm --prefix connector ci
    python3 -m venv .runtime-venv
    .runtime-venv/bin/pip install --require-hashes -r connector/runtime/requirements.txt

Create an owned mode-0700 durable state directory. Put `config.json` in it with
mode 0600, provision real identities and supervisor PID/UID, and load endpoint
tokens from the operator's secret source (never commit real config):

    {
      "surface": "surface:<64 lowercase hex characters>",
      "runtime_uid": 1000,
      "runtime_pid": 12345,
      "servers": [{"id":"reference-a", "url":"ws://127.0.0.1:25680", "token":"<secret>"}],
      "bindings": [{
        "coglet":"coglet:<64 lowercase hex characters>",
        "body":"h_00000001",
        "operations":["mc.goto", "mc.stop", "mc.query"],
        "events":["body.appeared", "body.gone", "mc.state", "mc.heard"]
      }],
      "grant_us": 60000000
    }

The placeholders above are not valid identities or supplied credentials. Use real
supervisor provisioning. Nonloopback endpoints require WSS and normal certificate
verification. Do not place the runtime socket on a network or in the game server.

    python3 connector/runtime/binding.py --config /private/state/config.json --state /private/state --provision
    python3 connector/runtime/binding.py --config /private/state/config.json --state /private/state

Provision ONCE under a fresh identity; later launches reopen the ledger. One launch
serves one authenticated runtime connection, then exits. The supervisor owns
relaunch and PID updates, and must ensure an old process has exited before launching
its successor. After an unclean crash, verify the old holder has exited before
removing its stale socket path; the listener never blindly unlinks existing paths.
The SDK ledger already uses an exclusive process lock; no global process drain is
required. Keep the SQLite file/WAL, kill marker and endpoint audit together.

The grant lifetime defaults to 60 seconds and is not silently renewed. Lease
expiry requires a new connection/grants. To kill, the local supervisor sends
SIGUSR1 to this binding process. To reset only after it exits:

    python3 connector/runtime/binding.py --config /private/state/config.json --state /private/state --reset

## Verification and limits of the proof

    python3 -m unittest discover -s connector/runtime -p 'test_*.py' -v
    python3 connector/runtime/run_conformance.py
    python3 connector/runtime/run_conformance.py --coglet /path/to/actual/pinned/coglet

The last command checks exact upstream HEAD and unmodified harness/case bytes,
then runs that repository's actual harness and case files. Offline CI uses the
byte-identical pinned copy. Neither path invents messages or alters expectations.
The test-only peer adapts the upstream acknowledged logical clock/fixture device
to the SAME production Surface/ledger imported by the binding. Nine applicable
adapter cases execute; the two opposite-role runtime-under-test cases explicitly
SKIP. Fixture Face/speech operations exercise the protocol core; they are never
advertised in the production Minecraft binding. Separate real-monotonic integration
tests exercise authenticated CBOR through the production binding and actual Node
Connector over real WebSocket fake endpoints, including private event delivery,
replay/conflict, grants, kill, process hang and uncertain crash recovery.

This does not claim native C ABI, speech hardware, actual Paper effects through
this new runtime binding, 100-helper/two-server acceptance, a one-hour limits run,
or production coglet guest scheduling. Existing Paper connector faults remain
separate evidence. A transport stop closes endpoint sessions; only the endpoint's
own safety layer can authoritatively stop world effects. Local failure is not proof
of rollback. Integer relative game deadlines are rounded DOWN at dispatch; network
and server latency still prevent a hard remote absolute-deadline guarantee.
The frozen coglet CBOR profile forbids floats: unrepresentable endpoint results
become failed/unavailable with original redacted evidence in the private audit.
Selected game events use the private lossless carriage below; unsupported values
or oversized/deep carriage still fail closed, never silently round data.
Negotiated action-rate admission is enforced by the shared endpoint Connector,
including this runtime's dispatches; see [its semantics](../README.md#semantics).
The deterministic admission oracle is not a wall-clock-hour measurement.
The separate [actual-hour capture](../../docs/evidence/connector-hour/README.md)
now satisfies the #41 wall-hour box. It is not a runtime-to-Paper run; crossing
behavior and production guest integration remain separate work.

## Private selected-event numeric carriage (Part of #46)

Game schemas and the pinned SDK are unchanged. `mc.state.hp` is a JSON number,
not an integer. After validating the ORIGINAL selected event against its local
game schema, `event_numbers.py` transforms only its data before `Surface.event`.
Integers and ordinary object shapes pass unchanged. Finite integral Python floats
become the same exact integer; existing CBOR/JSON-safe integer limits still apply.
Nonintegral binary64 values use Python's shortest round-trip `repr`, decomposed
without decimal arithmetic into coefficient and decimal exponent. For example:

    19.5 -> {"__craftmax_decimal_v1__":{"mantissa":[0,0,195],"exp":-1}}

Mantissa is `[sign, high, low]`, where sign is 0/1 and the absolute coefficient is
`high * 1000000000 + low`. Two integer limbs are necessary: the shortest mantissa
for 19.333333333333332 exceeds JavaScript's safe integer range. All carriage
integers stay JSON-safe as well as SDK-profile-safe. The private marker is not a
game field. An original object owning that marker key is escaped as
`{marker:{object:[[key, encodedValue], ...]}}`, then reconstructed exactly once;
even literal marker-shaped data and `__proto__` keys remain data, not tags/code.

`event-numbers.mjs` inverts ONLY selected game-event payloads. The shipped
AIDE 2 0.6.0 product backend (`product/backend.mjs`) calls `unpackEvent` for its
selected kinds after the authenticated surface session, before AIDE 2 delivery.
It joins coefficient digits and exponent into decimal text and calls `Number`
once; multiplying floating-point limbs/exponents would lose bits (and underflow
subnormals). Controls, action arguments/outcomes and game-server WebSockets never
use this inverse. Raw surface consumers must implement this private carriage.

Malformed markers, nonfinite values, unsupported JSON types and excessive depth
fail closed. Existing SDK frame/depth bounds and live session JSON-safe checks
are unchanged. There is no schema change, rounding, omission, replay or authority.

Verification: `python -m unittest discover -s connector/runtime -p 'test_*.py' -v`
includes the real UID/PID-authenticated binding -> AF_UNIX SDK -> Node inverse ->
actual local WebSocket receiver, with schema-valid hp 19.5, 19.333333333333332,
0.1 and integer 20. Whole payloads must match. Python tests cover 2,011 exact
binary64 round trips, marker collisions, unchanged integers and bounds.
`node --test connector/test/event-numbers.test.mjs` covers exact decoding,
malformed markers, unsafe integers and depth. Product session/backend tests
separately cover fail-closed transport and terminal receipt custody. Synthetic
endpoint diagnostics are NOT Paper stories or mid-job upgrades.

## AIDE 2 and retained native guest acceptance

The AIDE 1.0.0 shim and its private harness fixtures are removed. Current AIDE
integration is exclusively [AIDE 2 0.6.0](../README.md#aide-2-app-bridge), through
`connector/aide2.mjs`; shipped product instructions live in
[`ops/image/PRODUCT.md`](../../ops/image/PRODUCT.md).

The independent [native/WAMR guest](guest-fixture/README.md) and
`paper.test.mjs` remain: after building that pinned guest, installing dependencies
and starting an owned disposable Paper with `demo/server.sh`, load its environment
and run `node --test connector/runtime/paper.test.mjs`. Optional
`CRAFTMAX_RUNTIME_CAPTURE=/absolute/new-guest.json` captures current source hashes,
actual durable outcomes, adapter audit and owner/RCON views. There is no AIDE
backend selector. The existing `test_binding.py`, `test_adapter_kill.py` and
`test_host_turn.py` retain binding, adapter-origin kill and lease-turn coverage;
no SDK/vendor pin, `spec/v0.1` schema or endpoint watchdog changes are needed.
