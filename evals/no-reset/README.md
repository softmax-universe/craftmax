# No-reset sequence (offline-first)

One acquired host, one world/hand/container state, retained public build and
storage-network controllers, and one external HelperRuntime memory store run:

1. gather: transfer 12 planks from the supply chest into storage;
2. build: place four floor cells from that retained storage;
3. repair: operator damages one cell (no item drop), then build restores it;
4. expand: extend the same floor to six cells, skipping the original four;
5. restock: transfer the remaining eight supply planks into storage.

Gather means gathering saved chest supplies, not forestry or mining. The fixture
starts with 20 planks; final storage is 13 plus six placed, with one intentionally
destroyed by damage. An empty hand is required at every boundary. There is no
inventory replenishment, controller reinitialization, respawn, entity sweep, or
world normalization between tasks. `before` and `observation` snapshots expose
the carry-over chain. Setup/teardown occur once outside the five episodes.

## Offline commands

Install `minds`, `driver`, and `evals` dependencies as for `evals/jobs`.

```sh
npm --prefix evals run test:no-reset
npm --prefix evals run no-reset
```

Both are opt-in, with no heavy CI job or live inference. Tests install the existing
no-network guard; the runner pins `createModelPort()` to the recorded backend,
ignoring live model environment selectors. Deterministic skills need zero model
requests. Missing recordings on unexpected escalation fail the sequence rather
than falling back to inference. No recording is created or refreshed.

The CLI writes `evals/out/no-reset.json` regardless of working directory and exits
nonzero on task/hygiene/acquisition/cleanup failure. A failed prefix is retained,
never padded into five passing tasks. Per-episode reports separate `taskPassed`
from hygiene and combined `passed`; aggregate rates use five as denominator.

Hygiene measures new entities beyond the initial helper baseline, all retained
storage-network reservation keys at terminal episode boundaries (including
zero-count leaks), and prompt/episodic-memory sizes. Token counts are explicitly
`ceil(JSON chars/4)` estimates, not provider usage. The prompt measured is the
existing prospective `storageRequest` projection, not an invented model call.
Episodic memory is the existing owner-readable `places`/`notes` projection, never
controller procedure/history. First growth is measured from empty; later deltas
are relative to the prior episode. Regression tests reject procedural preference
and place writes and keep both projections bounded across all episodes. Controller
sequence counters remain separate from episodic memory.

Mutants retain a completed transfer's zero-count reservation and add an orphan
entity. World tasks still pass, while hygiene fails and preserves the leak in
subsequent episodes. Repeated fresh sequences must match every report field.

## Optional disposable Paper host

This uses the same `driver/conformance/fixture.mjs` and disposable lease as
`evals/jobs`, acquired once, not `openSavedPaper.run()` (which resets per scene).
It is never enabled by normal test discovery. Follow `evals/jobs/README.md` to
build/provision a fresh owned loopback server with unused ports:

```sh
export CRAFTMAX_STATE="$PWD/../no-reset-paper"
export MC_PORT=45665 RCON_PORT=45675 ADAPTER_PORT=45680
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon test jar)
demo/server.sh up
eval "$(demo/server.sh env)"
export CRAFTMAX_JOBS_DISPOSABLE=yes
npm --prefix evals run no-reset:paper
demo/server.sh down
```

Only authorize a disposable world. Explicit state/loopback/ports/consent are
required, and config/proxy overrides rejected before acquisition. Linux ownership
checks bind the state/lease to the running Paper process and endpoints. Do not
share an endpoint with other conformance, MCP, or demo connections. The host
performs operator setup/damage only; shipped public reducers drive helper work.
Chest slots and cells are independently checked through RCON and the owner client,
plus wire inventory and hand views. Baseline helper UUIDs must survive; additional
non-player entities in the fixture footprint are reported as orphans, not removed.

## Scope and deferrals

Offline success proves orchestration, reducer execution and carry-over grading,
not native Paper behavior, production persistence, or live-model competence. The
Paper path requires the existing external disposable server infrastructure and
must be separately executed to qualify the idea's Paper acceptance criterion.
The broader prompt audit / competence refactor is not implemented here: this
slice guards the existing typed external-memory boundary only. Provider-token
metering is unavailable with zero inference, so remains explicitly estimated.
No GPU, new service, new heavy CI job, or production authority is introduced.
