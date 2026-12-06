# AIDE shim and bounded session (#42 verified)

`aide_shim.py` is a stateless, game-independent mapping module for the existing
surface-0.1 binding. `aide_session.py` is its bounded async transport owner.
Together they stay below 500 lines, reuse the unchanged pinned SDK validators,
and add no dependency, helper memory, job logic, retry queue or model/provider.
Nothing runs inside a game server. This is not a second runtime protocol.

A real pinned AIDE/bubblewrap echo sends `mc.stop` through this session,
production SDK/SQLite and Node Connector to a WebSocket fake game endpoint.
A separate fixed two-action echo now moves one dirt block on actual reference
Paper, with matching durable outcomes, adapter audit IDs and owner/RCON views.
The identical Paper fixture also passes without either shim module, through an
actual coglet-runtime/WAMR guest. A real adapter-origin kill fences the active
AIDE session and reaps the policy process group within one second in the retained
run. All three original `T-CONN-shim` boxes hold for this reference fixture, not
production deployment, scale or a worst-case timing SLA.

## Mapping contract

A supervisor supplies `Binding(coglet, agent, scope)`, with one enrolled agent per
coglet/helper surface. Scope is a detached immutable snapshot. Scope authorization compares canonical encoded bytes, not Python value equality
(which conflates booleans with integers). Neither an action
nor a world observation can select another agent, scope or coglet. The transport
owner supplies `authenticated_agent` from its trusted AIDE session, NEVER from
`params.data`. AIDE's on-event policy selection must be provisioned consistently
with this binding; the string in an event is not proof of agent authentication.

- `event_to_aide(binding, surface_message, request_id)` produces a JSON-RPC
  `surface.event` request. Data is `{kind: "coglet.<type>", agent, message}`.
  The complete original event/control envelope is retained; world strings never
  become AIDE's reserved `client_guide`/`component_catalog`/`current_view` kinds.
  Events, capabilities, grants, kill and health are supported. Sending kill to
  AIDE is notification, not proof that a policy process was reaped.
- `action_to_surface(binding, aide_request, authenticated_agent=...)` maps a
  `surface.act` request to canonical `act`. `params.data` is exactly the surface
  act body `{grant_epoch, action}`. No new action DSL: IDs, coglet, capability,
  args, absolute deadline and correlation are preserved verbatim.
- `action_reply(binding, aide_request, surface_message, authenticated_agent=...)`
  returns `None` for matched accepted admission, a JSON-RPC error for rejected
  admission, or `{result: {data: <unchanged outcome>}}` for a matched terminal
  `action.outcome`. Failed/cancelled/expired stay those statuses, never success.
  Both action ID and correlation are checked. Session requires a positive matching
  admission before outcome release and rejects duplicate admissions or any receipt
  for a queued action not yet written. Early AIDE event acknowledgement
  and surface admission never count as world completion.

Values outside the frozen CBOR profile (including floats), integers outside the
AIDE JSON safe range [-(2^53-1), 2^53-1] (including nested events/outcomes), unknown fields,
malformed IDs and messages over the surface frame limit fail rather than being
normalized. Returned structures are detached from caller input. The SDK remains
authoritative for live grants/expiry, selected action schemas, ledger identity,
exact retry custody and dispatch. A stale epoch is never silently replaced.

## Session API and authority

The async host is Linux-only, matching the production binding's UID+PID fence:

    session = Session(binding, expected_surface_id, aide_writer=aide_jsonl_stream_writer,
                      peer_uid=supervised_surface_uid, peer_pid=supervised_surface_pid)
    await session.start(private_runtime_socket)
    try:
        reply = await session.act(aide_request, authenticated_agent=trusted_agent)
    finally:
        await session.close()

The supervisor must enroll THIS host process's UID/PID in RuntimeBinding and
provision a distinct private surface per helper. No automatic reconnect, grant
renewal, remote kill-clear or reset is provided. Startup is claimed before dial;
close cancels and joins an in-flight start, and concurrent/repeated starts fail.
New grants/revocation, kill,
stopped health, silence, source/sequence violation, writer failure, deadline
or cancellation close the session and fail pending requests. The SDK then closes
its endpoint domain. The host bounds CBOR and encoded JSONL frames independently (1 MiB each), pending actions (64), events
(128), socket drains (0.5 s), silence/delivery (3 s), and heartbeat (0.5 s).
These are transport safety budgets, not launch/scale gates.

The receive loop closes action admission and the runtime socket BEFORE awaiting
any AIDE notification. Stop purges queued private events and cancels the active
delivery before prioritizing terminal control. The host supplies an asyncio
`StreamWriter` for the dedicated AIDE JSONL connection, not an arbitrary async
`emit(message)` callback. Session awaits readiness (`drain`) without handing any
private payload to it, encodes JSONL itself, then checks stopped/revoked state,
epoch and the absolute grant deadline immediately before synchronous `write`.
There is no await between this check and the write. Timer cancellation is cleanup,
not the authority boundary. Already-written bytes cannot be recalled: the guarantee
is no new private write after authority ends, not downstream receipt timing.
The supervisor owns this writer's lifetime and must not detach or defer its writes.

Both SO_PEERCRED-authenticated processes share Linux CLOCK_MONOTONIC; hello's
sample is not used to translate deadlines. Delayed hello cannot extend authority.
An exclusive-expiry timer independent of heartbeat/peer notifications also cancels
blocked delivery, and each delivery timeout is capped by remaining authority.
A real-peer SIGSTOP test releases a blocked writer after expiry with zero writes.
A deterministic stalled-loop test queues readiness before the overdue timer and
still observes zero private writes. Kill/revocation/expiry queue tests likewise
retain zero late private payloads. A stalled AIDE acknowledgement cannot delay
this fence. `act` rechecks authority, original epoch and action/grant deadlines
before releasing a resolved reply, even when it resolved during blocked surface
drain. All six new race regressions fail against the pre-fix source. Health passes
to AIDE and local transport health goes back to the surface.
Caller mutation cannot change retained action/request correlation. The mapping
holds no state; only the transport owner holds authority and pending futures.

Required host responsibilities remain: authenticate the AIDE connection/agent,
route returned JSON-RPC replies, bound its network queues, close Session on backend
death/kill, and stop/reap policy processes. A transport close is not an authoritative
world rollback receipt. Backend execution and game-side kills must still be
qualified with the actual Paper fixture. See [binding invariants](README.md).

The exact AIDE API is unmodified aide-harness
`c0e0b2830e883209122df6639c81f1424459fea2`: `server.js` `surface.event`
selects an on-event policy and returns early `{data:{}}`; `/policy` actions call
`surface.act` and consume the frontend's `result.data`. AIDE's fixed scope/policy
mapping is configured by the supervisor, not selected by world observations.

## Verification

Install existing driver/connector dependencies and the hashed runtime Python
requirements as described in README.md. From the repository root:

    .runtime-venv/bin/python -m unittest discover -s connector/runtime -p 'test_aide_*.py' -v
    .runtime-venv/bin/python -m unittest discover -s connector/runtime -p 'test_*.py' -v

The first command runs 41 checks (40 pass and one explicit private-backend skip
unless AIDE_SHIM_HARNESS is set). The full suite includes the existing binding
checks. Fake endpoint means real sockets and durable receipts, not physical blocks.

For the real backend, clone private aide-harness, check out the exact pin above,
run its `npm ci --ignore-scripts --no-audit --no-fund`, and ensure the existing
AIDE `/opt/node-compile-cache` mount and unprivileged bubblewrap work. Then:

    AIDE_SHIM_HARNESS=../aide-harness .runtime-venv/bin/python -m unittest discover -s connector/runtime -p 'test_*.py' -v

The combined suite contains 70 tests (41 shim/session checks,
26 original binding checks and 3 adapter-kill regression checks); the private backend test is skipped unless enabled. `aide_fixture.mjs` is test-only: it copies the clean
pinned harness without changing server/sandbox code, publishes a fixed echo
policy, creates a supported policy row and starts the real backend. Actual
surface events reach that sandbox; its canonical `mc.stop` returns through the
same production session/SDK/Connector. The test verifies the persisted succeeded
outcome, one fake-endpoint application, a zero policy exit, and child teardown.
The fixture refuses inference and GitHub backup requests locally (no credentials
or remote publishing). Unexpected platform HTTP fails. Scratch logs are retained
under TMPDIR on failure. No actor/model implementation is synthesized.

Other mapping/session checks cover exact retry, stale/foreign identity, pending
deadline, backend close, caller mutation, writer failure and blocked delivery.
They are separate from the physical fixture below and do not prove guest
scheduling, adapter-origin timing or fleet capacity. #43's bar is an unapproved
stand-in.

## Real Paper echo (second partial slice)

With the pinned AIDE checkout and runtime requirements installed, build/start an
owned disposable Paper fixture as in AGENTS.md. Load `demo/server.sh env` for
that exact state directory without printing its credentials. Then run:

    AIDE_SHIM_HARNESS=../aide-harness node --test connector/runtime/paper.test.mjs

The fixed published `paper_echo.mjs` policy receives the actual bound
`body.appeared` through Session and emits `mc.dig {expectedBlock}` then
`mc.place`. The host is fixture scaffolding, not production provisioning. It
uses fresh UID/PID-authenticated surface identity/SQLite custody and no fake
endpoint. It verifies persisted outcomes equal the replies AIDE consumed.
The Node test uses owner/RCON only for setup and independent observations, closes
the setup driver before runtime admission, matches both returned endpoint IDs to
exact adapter audit rows, verifies source air/destination dirt and the final empty
hand in independent views. No result is reconstructed from audit rows.

`AIDE_SHIM_CAPTURE=/absolute/output.json` retains actual outcomes/audit/observations
and SHA-256 source/jar provenance. The retained passing capture and reproduction
are under [shim evidence](../../docs/evidence/aide-shim/README.md). This intentionally
small fixture needs no movement event with fractional coordinates; it does not
round data or claim all game values are representable in the frozen CBOR profile.
All original boxes are verified by the retained transition capture below. These
heavy private-backend fixtures are not added to PR smoke.

## Stage 2 and adapter-origin kill

Required invariant: replacing the AIDE session/mapping must leave the same
Connector, SDK authority/custody, adapter and independent physical checks in place.
Suggested mechanism: build the [test-only outbound native host](guest-fixture/README.md)
against clean coglet `5d15d6c7859727530f8327a4333ed0cd7e8df955` alongside this
checkout (Python SDK stays pinned at f185517). From the root, with owned Paper env:

    cargo build --locked --manifest-path connector/runtime/guest-fixture/Cargo.toml
    cargo test --locked --manifest-path connector/runtime/guest-fixture/Cargo.toml
    AIDE_SHIM_BACKEND=coglet-runtime node --test connector/runtime/paper.test.mjs
    AIDE_SHIM_HARNESS=../aide-harness node --test connector/runtime/kill.test.mjs

`guest_host.py` imports neither shim module: its child is the actual Rust
RuntimeService/SurfaceSession with a real no_std guest compiled into Wasm and
executed by WAMR. Only guest `emit` creates actions; host `initial_actions` is
empty. A bootstrap timer wakes dig, then a real runtime-inbox wake lets the guest
read the durable dig outcome via transactional WASI before emitting place. Three
native steps must commit with nonzero measured compute. Both backends use the
identical two-action Paper test, audit/outcome comparison and owner/RCON checks.
The catalog is deliberately closed to those fixed inputs/results; no generic
production MC host or guest-publication claim is made.

`kill.test.mjs` starts a real long-lived AIDE policy repeatedly issuing fixed
`mc.stop`, observes a succeeded action and live backend/bubblewrap/policy group,
then invokes the real reference adapter's operator `helper kill BODY` through
RCON. The clock starts before sending that command (conservative upper bound).
Binding treats validated `body.gone reason=killed` for a bound helper as safety
authority, regardless of selected private event subscriptions, before releasing
any batch's data or results. It stops/reaps the endpoint and durably latches kill;
Session revokes on the SDK control. Only then does this fixture's supervisor close
AIDE and await relay/backend/policy process-group teardown. The policy never
cooperates with a world-event kill or self-reports stop. No AIDE/server code is
modified. There are no live non-zombie processes in the group at completion.

The retained run measures 50,309 us to session fence and 277,243 us to no live
policy group from the pre-command clock. Exact wire ordering has zero outbound
frames after the authenticated killed notification, and adapter action rows stay
unchanged over another 1,100 ms. These are measured reference results, not an
all-load production SLA. `AIDE_KILL_CAPTURE` retains raw evidence; `AIDE_SHIM_CAPTURE`
retains either block-move backend, including actual native records for the guest.
[Raw captures, checksums and reproduction](../../docs/evidence/aide-shim/transition/README.md)
also retain old-source regression controls. Local signals alone remain inadequate
proof of adapter-origin kill. The scale bar stays David's UNAPPROVED STAND-IN.
