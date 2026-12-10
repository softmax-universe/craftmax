# CM-2 execution evidence (historical sibling run)

Historical execution on Linux, Node v22.23.5, pinned Temurin Java 21, sibling Coglet
`5e2a4a6f1fddfcfdeccfe89b4dc9fbf93bcf57bc`. No model/API credentials were used.
The commands below show the current in-repo invocation; the recorded physical
results belong to that historical commit, not to a fresh consolidated-pack run.

## Offline and boundary checks

- `node examples/cogent-e2e/run.mjs --offline`:
  exit 0; `status: passed`; `recall`, `synthesis-hot-load`, `ticket-refresh`;
  one deduplicated JSONL ticket, five adapter-authoritative action receipts.
- `node --test examples/cogent-e2e/demo.test.mjs`: 14 passed, zero failures.
  Includes real-policy smoke; stale/symlink output refusal; missing sibling;
  state-before-reply without a heartbeat; pacing; unadvertised-op refusal;
  registration epoch reset with no replay; writer shutdown; interactive `/quit`
  and policy-error exit while stdin remains open; strict chat rendering.
- `npm --prefix connector test`: 223 tests, 222 passed, zero failed, one optional skip.
- `npm --prefix driver test`: 1597 tests, 1596 passed, zero failed, one optional skip.
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes`:
  PASS, 123 checks. Equivalent to `repopt doctor . --run-probes`.
- `(cd adapter && ./gradlew --no-daemon test jar)`: BUILD SUCCESSFUL.
  Dependencies were reinstalled after base integration to refresh SDK schemas.

## Real Paper 1.21.8

On the checksum-pinned `paper-1.21.8-60.jar`, with an owned disposable loopback
server and `CRAFTMAX_COLLECT=false` initially:

```sh
export JAVA_HOME="$(demo/jdk.sh home)"
export CRAFTMAX_STATE="$PWD/.private-demo-server" CRAFTMAX_COLLECT=false
demo/server.sh up
eval "$(demo/server.sh env)"
node examples/cogent-e2e/run.mjs --disposable --out "$PWD/.private-proof"
node examples/cogent-e2e/run.mjs --disposable --interactive --out "$PWD/.private-cli-proof"
demo/server.sh down
```

The scripted command returned exit 0, `status: passed`, mode `paper`, all three
paths, and one ticket. Real owner chat crossed AIDE 2; existing `go-to` executed;
new JS passed Coglet's offline sandbox/simulator before publication, executed
live, and was recalled on the next request without another generation call.
The missing optional `mc.collect` produced one CM-1 ticket for two asks. Actual
Paper restart enabled collect; refreshed registration woke the policy, persisted
ticket resolution, and showed a ready notification without replaying work.
All six chat receipts matched the exact rendered line. The owner observed the
Factory ticket. Independent RCON observation asserted final-marker distance
<=1.5 blocks and height error <=1.5, not just a recorded coordinate string.

Interactive verification typed `go to 2 78 0` through stdin, observed
`{"id":"request-1","done":true,"status":"done"}`, then `/quit`; exit 0.
The owner was a real vanilla-protocol client. RCON only performed disposable
setup/observation, never skill actions. The owned server was stopped afterwards.

## Scope and limitations

Generation is a deterministic request-specific source provider in both modes,
not live inference. The actual shared Coglet classifier, sandbox, simulator,
publication, hot-load and runner execute unchanged. The example composes two
advertised goto actions rather than assuming optional building/inventory ops.
Ticket chat uses a reversible letters-only alias mapped to the exact sink UUID
in the private report. No raw player logs, state directories or credentials are
published here. Hosted CI, independent review/vet and merge are tracked on the PR.

Earlier attempts exposed and fixed two verification issues: Paper state can
arrive before the terminal RPC reply, and `[AI]` in an entity name is not its
position list. The fixture regression requires the pre-dispatch sample fence;
physical verification parses the trailing position list and asserts arrival.
