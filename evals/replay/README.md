# Private mind replay — partial #74

`node evals/replay/run.mjs mind TAPE --body ID` re-executes the current allowlisted helper
reducer (core, click-menu host, or fixed demo-town villager host) on the exact recorded host events (including `llm.reply`), comparing every
emitted action and the canonical hash of full returned memory. The first
mismatch is reported as a one-based `step` and `field` (`actions` or `memory`).
Exit codes: 0 = complete match, 1 = divergence, 2 = invalid/unsupported input.
No adapter is contacted, action dispatched, model/provider selected or model
request issued during replay. `llm.complete` is compared as output; the recorded
reply must arrive as a subsequent input, in its actual order with stop receipts.
The CLI deliberately cannot load arbitrary code from a tape or argument.

## Try it without a server or model credentials

From the repo root, after `npm --prefix minds ci`:

```sh
export NODE_OPTIONS="--require=$PWD/minds/test-support/no-network.cjs"
node evals/replay/example.mjs "$TMPDIR/replay-example.jsonl"
node evals/replay/run.mjs mind "$TMPDIR/replay-example.jsonl" --body helper-pure
# {"status":"passed","steps":7}
node --test evals/test/replay.test.mjs
```

Choose a new output path; existing files are never overwritten. The example is
an authored blocked-placement reducer fixture using the existing recorded model
port. It is NOT a recorded Paper session or proof that a whole story replays.
The tests additionally import the unchanged 1,000-step core golden fixture and
compare every action and full-memory digest. No recording is regenerated.

## Capture seam for story hosts

`new MindTape(newPath, {body, initialMemory, mind})` (`mind` defaults to
`helper-core`; `helper-menu` explicitly selects the pure menu reducer) creates an exclusive 0600 file.
Replace a host's direct `step(event, memory)` with `tape.advance(event)`, then
only dispatch the returned actions after the write/fsync succeeds. Advance on
EVERY ordered event for that body, including model replies, stops and failures.
Do not send a projected wire envelope to this API: use the exact normalized host
input that would have reached the reducer. Inputs and returned values cannot
mutate the recorder's retained memory. `finish()` appends the explicit end
marker; `close()` without finish preserves an incomplete tape that replay
rejects. A thrown capture error poisons/closes the tape; the host must stop,
never continue claiming complete capture.

The NDJSON format is separate from `spec/v0.1/log/` and Connector `WireLog`:

- Header: `format: craftmax-mind-tape`, `version: 1`, `mind: helper-core`, `helper-menu`, `demo-villager` or `demo-villager-product`, exact
  `body` and `initial_memory` (fresh or explicit checkpoint).
- Step: `type: step`, contiguous one-based `seq`, exact `event` and `actions`,
  canonical `memory_sha256`. Object key order is insignificant, array order is not.
- Footer: `type: end`, positive `steps`, `sha256` of all preceding UTF-8 bytes
  including newlines. Final newline required. This detects accidental corruption,
  omissions/reordering and crash tails, NOT malicious rewriting/authenticity.

The reader validates the whole tape before running any step. It rejects unknown
format/version/mind, foreign helper events, unsupported fields, sequence/count
mismatch, malformed JSON, invalid UTF-8, checksum mismatch and incomplete tails.
Reads are limited to regular non-symlink files: 64 MiB total, 1 MiB per line,
100,000 steps, JSON nesting <=128. Host inputs/outputs/checkpoints are bounded to 1 MiB expanded JSON before serialization
(shared DAGs are measured once but charged at every occurrence). Duplicate object
members, including escaped keys, are rejected by the reader. Strict JSON capture rejects silent loss
(undefined/nonfinite numbers/Date/accessors/sparse arrays etc.). The in-process
replay test seam accepts an alternative synchronous reducer for mutation checks;
production CLI always uses the current real allowlisted reducer.

## Sensitive input and scope

This opt-in tape is LOSSLESS and contains private owner text, model requests and
replies, memory and observations. It is not an operator report or public artifact.
Use only an owned disposable fixture and a private local directory. Do not pass
credentials/authentication envelopes to the pure host input, commit tapes, attach
them to PRs, print their contents or put them in shared CI artifacts. The CLI emits
only status/count/step/field and fixed errors, never event/action values. Keep
existing wire-log redaction unchanged: hashes cannot be reversed and that log
cannot honestly be replayed into a mind. Report access/retention policy and
production capture are not introduced by this slice.

## Real menu story capture

Use an owned disposable Paper fixture, its environment from `demo/server.sh env`,
and a new file in a private local directory OUTSIDE the checkout and CI artifacts:

```sh
node evals/stories/run.mjs --id US-OWN-08 --replay-tape /private/local/menu.jsonl
```

The parent directory must already exist. Checkout paths (including resolved
parent-directory symlink aliases) are rejected before connecting to Paper. This
also reserves the fixture trace destination even when its artifact directory
points outside the checkout; final-component trace symlinks are refused too.
Finalization rereads and validates the sealed tape against this recorder's
in-memory digest before issuing a replay command; overwritten/truncated or valid
but substituted captures fail the story and get no command. This protects the
readback at finalization, not authenticity or later external file changes.

The menu host replaces its actual `menuStep` call with `MindTape.advance` before
queueing/dispatching any returned action. Every normalized click, choice and
receipt reaching that host is recorded; raw authentication frames are never fed
to it. The `helper-menu` binding uses the actual menu reducer (including nested
build/core state), not the bare core. The flag is explicit and accepts only the menu story or one of US-VIL-01–04.
Script-only/manual stories, batch and coverage-only use are refused before contacting Paper. Without
it, existing story execution is unchanged. Existing three-view JSON output and
`evals/out/menu-wire.jsonl` are NOT mind tapes.

On normal teardown, the story result's `replay` metadata includes absolute `path`,
`body`, step count and an exact shell-quoted `command`, usable even outside this
checkout. `status: recorded` means a complete host-input PREFIX was sealed, not
that the story passed, actions were delivered, or replay was executed. Assertions,
adapter errors and timeouts still fail the story while sealing its observed
prefix for offline diagnosis. A capture/write error stops dispatch and poisons
the tape; incomplete/invalid captures get no command and cannot pass a story.
Preparation failure before a body/mind exists cannot produce a mind tape. Crash
without teardown leaves an incomplete file; replay rejects it. Files are exclusive
0600/fsynced; do not overwrite, publish or attach them, even on failure. Commands
print only paths/body IDs; tape values stay private.

Actual owned Paper proof: US-OWN-08 passed all three independent views (9 build
cells, source/hand empty, five clicks, zero model requests). Its captured 55 host
inputs/50 emitted actions replayed with `{"status":"passed","steps":55}` under
the no-network guard AFTER Paper was stopped. This is one real story, not all
seven executable stories. `node --test evals/test/replay-story.test.mjs` adds
thirteen tests covering fixed binding, first-decision divergence, shell quoting,
failed/timeout prefixes, poison/empty/exclusive files, cleanup, path aliases,
overwrite/substitution invalidation and CLI refusals.

## Recorded villager story capture

`node evals/stories/run.mjs --id US-VIL-01 --replay-tape NEW_PRIVATE_PATH`
also works for US-VIL-02, US-VIL-03 and US-VIL-04 (with `--data-class minor|adult`).
The fixed `demo-villager-product` binding uses the content-pinned product demo-town
policy and default reducer limits. Earlier legacy-runtime captures retain their
`demo-villager` binding and fixture class limits; neither format is reinterpreted.
Both use the real pure villager reducer. No tape supplies executable code, policy or model
selection. This is a reference-story binding, not arbitrary production policies.

Its header memory is `{body,state}` where `state` is the exact runtime checkpoint;
each `villager.input` tape event wraps the exact normalized runtime event as
`payload`, including its actual monotonic `now`. That preserves clicks, model
replies (including rejected/late ones), timer ticks and session-close in order.
The private AgentSession villager host calls an optional isolated `observeStep` BEFORE committing
memory or dispatching any effect. Capture recomputes through the fixed binding
and requires complete action/memory parity with the actual host reducer. A
mismatch or write failure poisons the capture and fences effects; deadline-timer
failures latch for the owning promise/close rather than escape as uncaught errors.
Close fences post-close model completions before the reducer/observer, so sealed
metadata cannot change after teardown. The story owns pending rejection immediately
even if a timeout/display failure exits before model completion. Without capture,
the host's reducer, mandatory text gate and model port are unchanged; late work after close is discarded.

Owned disposable Paper proof: all four stories passed all three views. After
`demo/server.sh down`, the no-network replay returned passed for all four:
US-VIL-01:3 inputs/2 actions; US-VIL-02:3/1; US-VIL-03:3/2; US-VIL-04:4/1.
Each includes its actual model-port reply; the slow fourth story also includes
a deadline tick BEFORE its late reply. The server fallback and disconnected
second click are server behavior, not invented mind events or replay passes.
No credentials or private tape contents were uploaded. A successful offline
replay proves the sealed host-input prefix, not external delivery or final-world
identity. Unit negatives cover observer mutation/failure, late replies, decision
and memory divergence, nested foreign bodies and fixed-binding mismatch.

Still open on #74: explicit handling of the two script-only executable stories
(connection/claims) that have no reducer, including diagnostic commands.
Manual/deferred stories must never become replay passes.

## Owned reference-world replay (T-REPLAY-adapter)

`node evals/replay/run.mjs world TAPE` now restores and replays a bounded saved
reference scene against the actual Paper adapter. This is a separate private
`craftmax-reference-world` version-1 tape, not a mind tape or redacted wire log.
Supported content-pinned corpus cases are `build-floor` and `haul-single`; the
tape cannot provide a task, module path, model, policy, credentials or RCON command.
This is deliberately not arbitrary production-world backup/restore or replay
against the host server. The reference adapter remains a test fixture only.

Use Linux and a separately owned disposable server, never a shared/live fixture:

```sh
npm --prefix driver ci && npm --prefix minds ci && npm --prefix evals ci
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon test jar)
export CRAFTMAX_STATE="$TMPDIR/replay-reference-server"
export MC_HOST=127.0.0.1 MC_PORT=25765 RCON_PORT=25775 ADAPTER_PORT=25780
export CRAFTMAX_JOBS_DISPOSABLE=yes
demo/server.sh up
eval "$(demo/server.sh env)"  # do not print these credential-bearing exports
node evals/replay/record-world.mjs "$TMPDIR/build-world.json" build-floor
node evals/replay/run.mjs world "$TMPDIR/build-world.json"
# {"status":"passed","steps":12}
node evals/replay/record-world.mjs "$TMPDIR/haul-world.json" haul-single
node evals/replay/run.mjs world "$TMPDIR/haul-world.json"
# {"status":"passed","steps":6}
node --test evals/replay/world-paper.test.mjs
demo/server.sh down
```

Use new private paths outside checkout/artifacts; never upload tapes. Capture
reserves an exclusive 0600 file before acquiring the fixture, fsyncs and validates
its sealed readback. Failure/crash leaves an invalid capture, not a shorter pass.
The bounded regular-file reader rejects duplicate keys, symlinks, oversized files,
invalid UTF-8/BOM, incomplete content, unknown fields/cases, changed corpus bindings
and invalid action/result schemas before any connection or reset. Checksums detect
corruption, not malicious rewriting/authenticity. The CLI prints fixed diagnostics
and status/count/first-divergence field/step only, never action/result/world values.

Ownership is checked against the actual Linux process UID, cwd and all three
listening sockets, not just a caller-supplied directory or loopback URL. All
isolated saved-world exam hosts share an exclusive canonical-state lease; concurrent
hosts and copied-state/PID aliases fail closed. A crash can leave a stale lease:
stop the owned server and verify no exam is active before removing that lock.
Other conformance tools are not lease participants: keep the entire server exclusive.

Restoration reconstructs the exact pinned scene under one claimed owner/body slot,
resets its complete footprint, chests, hand and helper start, then compares the
independently observed starting snapshot BEFORE dispatching any recorded action.
Every action is serial and schema/bounds checked; replay compares the entire
actual result (including evidence/note), with no tolerance or regenerated expected
results. New transport IDs/helper UUIDs are local fixture bindings, not results.
Arrangement and observation queries are not recorded job actions. No model port
is invoked. The first result mismatch stops subsequent recorded dispatch.

Final equality independently reads all 31,213 block states (including air and
properties), source/destination slots, helper hand and server/client helper pose,
plus server helper health. A lossless palette bounds the tape, not a target-only
projection. It also requires no loose drops and a TRUE server-wide block/tile-NBT
comparison against the independently authored, pre-action final clone. Capture
only supports completed successful profiles with an empty final hand: false/false
clone results, arbitrary NBT-bearing or failed-session worlds are not replay passes.
This avoids equating different NBT states merely because both miss an expectation.
The domain is this fixed plot and helper, not every entity/dimension/server datum.

`world-paper.test.mjs` exercises both cases, dirties the footprint before restore,
and recomputes valid checksums for action/result/final-world/start mutants. It also
injects real off-target block, chest-NBT-only and helper-health changes after the
last identical receipt: all must fail independent final-world comparison. Exit 0
means complete equality, 1 means divergence (`starting_world` at step 0, `results`
at the first one-based action, or `final_world` after the last action), and 2 means
invalid/unsupported tape or unavailable/unauthorized fixture. CI runs this exam in
its own full `paper-conformance-shard` entry, not the fast PR smoke lane; private tapes
are deleted by the exam and excluded from artifacts. Offline format/lifecycle
regressions are `node --test evals/test/replay-world.test.mjs` under the no-network guard.
