# Small jobs (partial #53)

`core/small-jobs.js` exports `initialSmallJobsMemory(body, config)` and
`smallJobsStep(event, memory) -> {actions, memory}`. This is a separate pure
reducer entrypoint, not a change to the move-block reducer's golden recordings.
It uses the same normalized host envelopes described in [core/README.md](core/README.md).
Every step copies JSON inputs; the recursive core purity lint covers this file.

## Host contract

`config` contains `owner` (pseudonymous player ID), `ops` (the body's reported
capabilities), `deadline_s_max` (hello's limit, 1–60), and `claim` (an array of
inclusive `{min:{x,y,z}, max:{x,y,z}}` boxes). All are trusted host authorization,
never raw chat, model output or a player-supplied job field. Empty claims forbid
collect. Current reference v0.1 does not carry claim boxes; the disposable eval
host knows its operator-created fixture claim. Production acquisition/update of
claim bounds remains connector work, not an invented wire field. The server
still authoritatively rechecks every action against the live claim and rules.

A trusted `job.start` has `{id, kind, params}`. Kinds are `follow`, `come`, `wait`
with empty params, `collect` with `{block, count}`, and the deferred `give` with
`{item, count}`. Counts are integers 1–64. IDs are consumed once. The host selects
this reducer for small jobs; chat grounding and production routing are separate.

Actions add explicit `deadline_s` to the existing host envelope. The fixture host
maps it and `correlation_id` to Connector's deadline/ID, validates responses via
that existing Connector, and feeds normalized events back serially. Production
hosts must persist memory/outbox before executing effects, as for the move reducer;
the disposable test host is not a durable production connector.

- Initial online state defaults to following the configured owner at distance 3,
  in tasks of `min(4, deadline_s_max)` seconds. Correlated duration completion or
  wire timeout renews once, never overlaps tasks, and stale receipts do nothing.
- `come` goes to the owner, replies, then restores idle follow. `wait` preempts
  with `mc.stop`, waits for its successful receipt, and stays stationary.
- A new job preempts through the same stop barrier. New intent received during
  stopping replaces the queued intent without releasing that barrier; in
  particular a late wait cannot be lost behind a queued collect. Failed stops
  retain the barrier. Body loss fences all old events. Owner-away state stops
  work without automatic resurrection; away/resume policy remains #56/#57.
- Collect queries fresh inventory and visible blocks, filters matching material
  against the trusted claim, approaches and digs with `expectedBlock`, then
  queries inventory again. It counts only the actual gain over the baseline,
  visits a coordinate once, and stops at the requested count or hand capacity.
  It returns to the owner and reports the exact count/visible shortfall, then
  follows at idle. It never explores unseen terrain or claims a global shortage.
- The reference fixture delivers one plain block item directly into the hand on
  dig. Oak logs are explicitly added to its safe palette for this acceptance.
  No blind `mc.pickup` is sent: that action has no item/target argument and could
  collect unrelated stacks. Different loot/drop policies need integration, not
  an assumed gain. Unexpected block changes, wrong inventory, refused actions,
  or stuck stop and ask for help; failed semantic actions are not retried.
- Give checks the reported optional name but remains `unsupported` even if a
  future body advertises it: no give result/schema is invented. There is no drop
  operation or fly-and-drop fallback. `T-JOB-give` must remain open until #26.

All owner text uses moderated `mc.reply`. These already-grounded deterministic
jobs make zero model completions; the fixture host constructs only the existing
default recorded model port and cannot select a provider/model. The pure reducer
does not import that port. No new model backend, live call or chat parser exists.

## Verification

Offline (after dependency install):

```sh
NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test
```

The small-job tests freeze inputs, run each step twice, replay the ten-log
sequence byte-for-byte, and cover preemption/interleavings, absent capabilities,
wrong evidence, incompatible inventory, counts/capacity, outside-claim targets,
owner loss, duplicate IDs and future-give refusal. They are synthetic, not world
proof. Real Paper acceptance uses a separate player client and operator RCON:

```sh
npm --prefix driver ci && npm --prefix minds ci --ignore-scripts --no-audit --no-fund
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon test jar)
demo/server.sh up
eval "$(demo/server.sh env)"
node evals/jobs/run.mjs --only small-jobs
# Individual selections: --only follow / --only collect
# --only give deliberately exits 2 (unimplemented), never green or fake inventory.
demo/server.sh down
```

Preserve an isolated `CRAFTMAX_STATE` and ports throughout if defaults are busy.
The follow fixture walks a measured 100-block route within the permitted roam
area using actual owner movement packets, samples both RCON and owner-client
distances, checks wire-state distances and at least three task deadlines, then
proves stationary wait. Collect asks for 16 with 10 claim logs plus one visible
foreign log; wire inventory must rise 0→10, both independent views see the same
hand and removed blocks, the foreign log remains and the owner sees the shortfall.
"Brings back" means carried to the owner, not handed into the owner's inventory;
that final transfer is explicitly the unimplemented give acceptance. These job
tests do not mark the separate production chat/story-runner rows as passed.
