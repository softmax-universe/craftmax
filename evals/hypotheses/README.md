# Mutable Paper hypothesis acceptance

Required invariant: advisory hypotheses never grant planning, probing, claim,
visibility, safety or Stop authority. This is an opt-in, host-scripted acceptance
fixture for `minds/memory/hypotheses.js`, not a production integration. The library
README and idea doc still describe the earlier offline-only slice; this directory
owns the additional physical fixture without changing those shared files.

The fixture uses the current reference adapter's correlated `mc.query clear_path`
responses. That query describes the line to the owner, not a traversed navigation
route. The host explicitly proposes `old-route` (line clear), confirms it in two
separate episodes at different integer helper coordinates, and inserts a stone
wall in its disposable plot. One fresh blocked-line observation immediately
retires the belief, including after disk reopen. Retirement infers nothing. The
host explicitly proposes `updated-route` (line blocked) and validates it with two
new episodes/coordinates, within a hard 12-action cap and 120-second cooperative work budget. No LLM,
planner, autonomous exploration, automatic detour or new world-rule API is used.
RCON positions the fixture helper and mutates scaffolding; it never supplies the
ledger's boolean observation. Vanilla owner packets and RCON independently confirm
wall insertion/removal and helper positions.

Suggested mechanism (repository root; Node 22+, current JDK from `demo/jdk.sh`):

    npm --prefix driver ci
    npm --prefix evals ci
    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon jar)
    export CRAFTMAX_STATE="$TMPDIR/hypotheses-owned-paper"
    export MC_PORT=28765 PAPER_MC_PORT=28766 RCON_PORT=28775 ADAPTER_PORT=28780
    demo/server.sh up
    eval "$(demo/server.sh env)"
    CRAFTMAX_HYPOTHESES_PAPER=1 \
      CRAFTMAX_HYPOTHESES_DISPOSABLE=YES_RESET_PLOT \
      node --test evals/hypotheses/paper.test.mjs
    demo/server.sh down

Use a NEW dedicated state directory and free ports, never an existing/shared
server. `YES_RESET_PLOT` expressly consents to fixture() resetting -24..24 X/Z,
y=77..89, Owner creative mode, claim and helper spawn/dismiss. Loopback and explicit
server environment are required; custom CRAFTMAX_CONFIG is rejected before network
acquisition. The test fences continuations at the work deadline, drains each underlying
bounded I/O operation (including a 10-second WebSocket handshake), then removes its wall in finally before sockets close.
Cleanup/drain time is additional; no node:test timeout races socket teardown. The shared
fixture registers partial-acquisition teardown before RCON/owner/connector joins.
A test-local WebSocket subclass additionally registers socket custody at construction,
so refused/timed-out hello cannot leak a connector before the shared assignment completes.
Stop the dedicated server even after test failure (a shell trap is recommended).
The test removes its temporary ledger; remove only your dedicated server directory
when no longer needed. It does not wipe an arbitrary caller directory.

The admission helper lives under `test/` because it is a test-only module, not
a production send site or shared capability. Evidence admission is test-local: trusted host issuance binds exact correlated
successful query responses to owner/world/body, revision, monotonic age and episode.
It refuses foreign/copied response objects, duplicates, pre-edit/expired evidence,
failed/malformed responses, claim loss, foreign scopes and terminal host Stop.
The ledger additionally requires distinct episode AND coordinate. No receipt fields
or verified row can authorize host admission. The physical test also obtains an
actual out-of-claim adapter rejection and a real `mc.stop` receipt before latching
host Stop. Private owner/world reads and persisted positive projection are checked.
This does not attest production identity/world scope or implement a durable evidence
service: run identity comes from the trusted owner of the isolated Paper process.

Offline regression (not physical qualification):

    node --test evals/hypotheses/{admission,lifecycle,acquisition}.test.mjs minds/test/hypotheses.test.js
    node --test evals/hypotheses/paper.test.mjs

The second command SKIPS unless explicitly enabled; a skip is not acceptance. The
new offline suite covers timed expiry and refused/unknown evidence without network.
New heavy Paper suites are intentionally not added to PR smoke or shared registries
by this scope-limited card. Run the explicit Paper command for physical acceptance.

Each physical invocation writes a separate private JSON report (default unique file
in the OS temporary directory; override CRAFTMAX_HYPOTHESES_REPORT). Typed action
results, ledger transitions, unknown/failure status and wall-cleanup status survive
failure. Existing override paths fail with EEXIST before acquisition; use a new path for
every invocation. Keep failed reports alongside later passes, never overwrite
them to repair evidence. With the same disposable consent, the optional
CRAFTMAX_HYPOTHESES_FAULT=deadline-after-wall injects cancellation while the
post-mutation query drains; expect a failed report with wall_removed and no
subsequent actions. This is failure-path evidence, not acceptance. Reports exclude raw chat, player/entity inventories and credentials; they
are fixture evidence, not production, physical navigation or live inference proof.
