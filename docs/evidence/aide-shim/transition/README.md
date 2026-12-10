# Actual runtime replacement and adapter-origin kill (#42)

> Historical AIDE 1.0.0 evidence only. The legacy shim and harness fixtures are
> retired; commands below require the recorded historical source revision, not
> current main. Raw captures and hashes are unchanged. Current integration is
> [AIDE 2 0.6.0](../../../../connector/README.md#aide-2-app-bridge);
> retained native guest commands are in the runtime README. These captures are
> not current AIDE 2 qualification.

These raw captures complete the two remaining original shim acceptance boxes.
They supplement, not relabel, the earlier AIDE capture in the parent directory.
All three captures below were freshly executed on this source tree, derived from
main `98dba6eada4b726357206fb9d988bb938797dec0` (merged physical slice PR237).
JSON files contain source/jar SHA-256 hashes, exact receipts and observations;
kill endpoint audit omits unused host-private IPC `token`/`routeToken` values
after capture. Wire action IDs, event ordering, receipts and clocks are unchanged.
These ephemeral IPC IDs are not credentials (verified against the actual adapter
credential without printing it), but two triggered generic entropy scanner
findings; omitting unnecessary host internals avoids publishing them.
`SHA256SUMS` authenticates archive bytes. No credentials/server state are archived.
The current jar can be rebuilt; it is not delivered to a partner.

## Reproduce

Install driver/connector dependencies and hashed runtime requirements as described
in `connector/runtime/README.md`. Clone clean private AIDE at
`c0e0b2830e883209122df6639c81f1424459fea2` and coglet at
`5d15d6c7859727530f8327a4333ed0cd7e8df955` alongside craftmax. Install AIDE's locked
npm dependencies, working unprivileged bubblewrap and its compile-cache mount.
The Python surface SDK remains unchanged at `f185517c067632d71f07ec4ba89c442722587500`.
No inference provider/model is used. From craftmax root:

```sh
npm --prefix driver ci
npm --prefix connector ci
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon test jar)
rustup target add wasm32-unknown-unknown
cargo build --locked --manifest-path connector/runtime/guest-fixture/Cargo.toml
cargo test --locked --manifest-path connector/runtime/guest-fixture/Cargo.toml
# Use an owned disposable state and nonconflicting loopback ports.
export CRAFTMAX_STATE="$PWD/.shim-paper"
export MC_PORT=29865 ADAPTER_PORT=29875 RCON_PORT=29885
demo/server.sh up
eval "$(demo/server.sh env)"
AIDE_SHIM_BACKEND=coglet-runtime AIDE_SHIM_CAPTURE="$PWD/../guest-paper.json" node --test connector/runtime/paper.test.mjs
AIDE_SHIM_HARNESS=../aide-harness AIDE_SHIM_CAPTURE="$PWD/../aide-paper.json" node --test connector/runtime/paper.test.mjs
AIDE_SHIM_HARNESS=../aide-harness AIDE_KILL_CAPTURE="$PWD/../kill-paper.json" node --test connector/runtime/kill.test.mjs
demo/server.sh down
```

The actual passing outputs are retained as `guest-paper.tap`, `aide-paper.tap`,
`kill-paper.tap`: each reports tests1/pass1/fail0/skip0.
Both block runs report outcomes2/worldViews4/auditChanges2 plus an empty hand;
the exact same Node fixture checks both backends. No shim import exists on the
guest path. Real WAMR/native scheduler records in `guest-paper.json` show three
committed steps with nonzero compute, dig then place emitted from Wasm; the
second is gated by the real durable inbox receipt, not host initial_actions.
`cargo test --locked ...` reports 2 passed/0 failed: successful ordering and
failed-dig suppression. The Rust catalog is fixture-specific, not a generic host.

Kill capture: 50,309 us from pre-RCON send to session fence, 277,243 us to no live
non-zombie backend/bubblewrap/policy-group processes. The operator command truly
executes in Paper. The complete endpoint audit includes its authenticated
`body.gone reason=killed`, zero subsequent outbound wire frames, and a previously
succeeded policy action. An independent adapter audit stays unchanged for another
1,100 ms. The policy loops normal actions and never self-terminates on world kill;
the supervisor closes its actual backend only after receiving SDK revocation.
This is a conservative measured reference bound, not an all-load SLA.

The production binding now consumes validated bound-helper kills independently
of private event subscriptions, before releasing buffered data/results. Three
new regression tests pass. `old-kill-control.log` executes those same tests using
original HEAD binding source loaded with its original runtime directory: two
expected errors (missing kill behavior), foreign/nonkill case passing. No
assertion or deadline was weakened to make the current source pass.

## Gate and failure provenance

Fresh local commands: `npm --prefix driver test`863/863, private-AIDE full runtime
suite70/70 zero skips, JDK21 Gradle test/jar BUILD SUCCESSFUL443 tests across26
suites/zero failures/errors/skips, doctor97 PASS. Exact-head cold review/hosted CI
are recorded in the closing PR, not inferred from these local outputs.

Fixture development initially failed: audit observer used wrong direction/field
names (corrected to actual to_runtime JSON-RPC notification); stdout records
exceeded asyncio's default64KiB line bound (explicit8MiB fixture bound); guest
supervisor omitted the vendored SDK path (added without importing either shim).
The first new unit test used an ISO timestamp instead of the wire's integer `at`
(corrected test input); current regressions then passed and reject old source.
These were real failed runs, not fabricated as passes or diagnosed as noise.
Earlier PR222/237 runtime/Java transient failures remain in those historical PRs.

Required invariant: identical authenticated custody and independently observed
physical outcome under both actual runtimes, and actual adapter kill <=1second.
Suggested mechanism: these pinned local hosts and capture commands; they are
reference fixtures, not production deployment/publication or a production deliverable.
The AIDE scale threshold remains David's UNAPPROVED STAND-IN and is not evaluated
or approved here. No protected interface/integration/wire document was changed.
