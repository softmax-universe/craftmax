# Private session replay — #153 (historical #74)

Historical aggregate qualification: [all 27 then-executable IDs / both classes, 54 real
successful captures and guarded replays](../../docs/evidence/replay-aggregate-b6.md).
Current census: 35 executable = 25 mind + five script + five unsupported
(US-MIN-01/02/04/05, US-GOL-02); 40 manual deferrals remain non-execution.
US-OWN-07/20 retain their supported product transfer bindings.
T-REPLAY-offline / US-OPS-04's every-current-story acceptance
remains open for the expanded set. Historical qualifications below keep their
original scope; aggregate QA makes no world-replay claim.

[Historical source-bound rollup](../../docs/evidence/replay-rollup-2026-12-09.md):
30 executable IDs at `73433c2` = 25 mind + five script, zero unsupported;
both classes passed all 60 real captures and exact guarded offline replays
after owned Paper shutdown/independently closed ports. The 45 manual deferrals
remain non-execution. Bounded reference-world proof is separate from mind/script
parity; its original replay acceptance boxes were complete at that source, not for
the expanded D2 product-host set. Public PR74 is unrelated after
migration and must not be auto-closed. The prior [27-ID aggregate](../../docs/evidence/replay-aggregate-b6.md)
and per-host qualifications below retain their historical sources/counts;
their older remaining-host statements are not the current census.

`node evals/replay/run.mjs mind TAPE --body ID` re-executes the current allowlisted helper
reducer (core, click-menu, owner-replies, owner-wall, owner-storage, small-job product, or fixed demo-town villager host) on the exact recorded host events (including `llm.reply`), comparing every
emitted action and the canonical hash of full returned memory. The first
mismatch is reported as a one-based `step` and `field` (`actions` or `memory`).
Exit codes: 0 = complete match, 1 = divergence, 2 = invalid/unsupported input.
No adapter is contacted, action dispatched, model/provider selected or model
request issued during replay. `llm.complete` is compared as output; the recorded
reply must arrive as a subsequent input, in its actual order with stop receipts.
The CLI deliberately cannot load arbitrary code from a tape or argument.

## Offline wasted-action audit (#141 slice)

After installing driver and minds dependencies, run
`node evals/replay/action-audit.mjs PRIVATE_MIND_TAPE.jsonl`.
This reads a complete sealed original mind tape; it does not re-run the reducer,
contact Paper, dispatch actions, infer world changes, or consume projected wire logs.
The API `auditActions({actions, results})` accepts original normalized host
`mc.*` actions and `mc.result` events for one run; `auditMindTape(readTape(path))`
extracts those envelopes. Tape bindings are explicitly limited to `helper-core`,
`helper-menu`, and `helper-guard`, whose receipts are direct events; product
bindings (including wrapped roof receipts) are rejected, not silently counted as
missing. Other action families are outside this denominator.

Accounting contract:

- Join exact original `(body, correlation_id)`, never array position. Identical
  duplicates count once. Conflicting action/receipt duplicates make that action
  unknown. Actions lacking IDs remain in the denominator as unknown; orphan and
  malformed receipts are diagnostics, never extra actions.
- Mutually exclusive counts: blocked, failed, noop, unknown, done. Validate the
  result against the existing op schema and status/code table. Missing or
  malformed receipts are unknown, not noop. Blocked codes are `blocked`,
  `occupied`, `no_support`, `unbreakable`, `protected`, `not_in_claim`,
  `out_of_reach`, `no_path`, `stuck`; other non-done outcomes are failed except
  `already_satisfied`, which is explicit noop. A schema-valid empty `changed`
  list on dig/place/clear/fill/blueprint/collect or integer `changed: 0` on legacy
  interact is also noop. Done is receipt success,
  not a claim that the act served the goal or changed the world.
- Report all original unique actions, matched receipts and known outcomes as
  separate denominators. `blockedFraction = blocked / actions`; `stuck` only
  when strictly >0.5. Unknowns remain in that denominator. Empty input reports
  null fraction and false stuck, not a measured zero-rate success.
- Distinct targeted cells count only explicit original payload XYZ (floored,
  scoped by body). `actionsWithTargetCell` exposes coverage; regions, entity
  targets and paths are not expanded. This is not distinct changed cells, and
  cross-body targets are not deduplicated into a shared-world claim.

The CLI outputs aggregate counts only (no IDs, coordinates, paths or text).
Exit 0 means audit produced, including stuck/unknown; invalid tape/usage exits 2
with a fixed diagnostic. The stuck/normal 926-of-960 and malformed/duplicate
regressions in `node --test evals/test/action-audit.test.mjs` are authored offline
fixtures, NOT Paper captures or world replay evidence. No BQ4/nightly,
build-quality or red-team gate is changed.

## Offline inventory fork probe (#141 bounded slice)

`fork-probe.mjs` is a pure offline helper, not a Paper/world replay engine or
mind-tape extension. Existing mind/world readers retain their formats and scopes.
Only `offline-inventory-transfer-v1` is supported: complete source/destination/hand
slot inventories (including nested item components), tick zero initial state,
atomic explicit slot transfers, ordered terminal receipts, per-step full-state
hashes and a separate final state. Unknown fields/bindings, pending/unknown/failed
receipts, missing state and arbitrary reset operations reject. This does not infer
inventory effects from real Minecraft receipts or grant world authority.

Fixture authors can obtain the fixed binding and implementation source hash with
`forkBinding()`. A private sealed NDJSON file contains a header (`format:
craftmax-offline-fork`, `version: 1`, binding, `source_sha256`, `data_class`,
`initial_state`), contiguous `step` rows (`seq`, `action`, `receipt` with matching
`tick`/`done`, `state_sha256`), one `final` row (`seq`, full `state`), and the
existing sealed-row footer. The footer counts both step and final rows. Slot rows
are sorted unique `slot,item,count,components`; transfer acts contain exactly
`kind: inventory.transfer,from,to,slot,target,count`. Only source/destination/hand,
27 slots each, stacks 1..64, at most 1024 source ticks and 128 branch acts are
supported. This module has no tape writer, CLI, transport, model, reset or upload.

Call `readForkTape(path, {sourceSha256, dataClass})` with explicit matching source
and minor/adult class, then `probeFork(tape, {tick, acts, goal, signal})`. Goal is
an exact `inventory,slot,item,count,components` specification (count is a minimum).
The entire immutable tape, including its independent final inventory, must replay
before the prefix at tick N is trusted. Control and branch are independent full
deep clones. Control must lack the goal before and after branch acts; branch must
have it. A pre-aborted signal cancels; no checkpoint or receipt is repaired.

Only the returned `report` is safe to publish: status, numeric step/tick/count,
closed reason/field and offline scope. `privateDiff` contains bounded raw expected
and actual values (four fields, 384 characters per side); `privateState` contains
full isolated branch/control copies. Keep both private in memory: never log,
commit, attach, or upload them, tapes, item text or IDs. The helper does not write
a diff file. Fixed invalid diagnostics do not expose private values or paths.
`node --test evals/test/fork-probe.test.mjs` exercises authored offline fixtures
only, including same-step/different-final inventories. It is not live/Paper,
production-class qualification, a new gate, or completion of #141.

## Offline move-block goal audit (#141 slice)

`auditMoveBlockGoal({goal, actions, results, observations})` from
`evals/replay/goal-audit.mjs` audits one explicit single-block goal in one run.
The goal is `{kind: 'move-block', body, from: {x,y,z}, to: {x,y,z},
block: 'minecraft:dirt'}` (optional `count` must be 1). Distinct integer source
and destination cells and a non-air Minecraft block are required.

Supply original normalized action/result envelopes, not replay-generated acts
or projected wire logs. Each observation is `{body, correlation_id, before,
after}`. Each snapshot supplies goal-block counts `source`, `carried`, and
`destination`, each 0 or 1, totaling exactly 1. These counts refer only to the
specified source cell, helper hand and destination cell. Optional `position`
is an explicit helper XYZ position; it is required for approach verdicts.
Observations must bracket that action in the same run/world/goal; the caller
owns this provenance. This API does not authenticate observations, derive them
from receipt success, or claim causal/physical world proof.

- Exact body/ID joins only, independent of order. Identical duplicates collapse;
  conflicting originals, receipts or observations yield `cannot-tell`. Missing
  IDs, wrong goal body, absent evidence, unsupported actions and non-conserving
  counts also stay `cannot-tell`. Orphan rows do not add actions.
- A schema-valid done receipt is necessary, not sufficient. A useful `mc.dig`
  must remove the goal block from the source, put one in hand, and agree with
  source→carried counts. `mc.place` must change destination air to that block,
  leave the hand empty and agree with carried→destination counts. Exactly one
  matching changed cell is required. Contradictions remain unknown. Distinct IDs
  claiming the same single-transfer dig or place edge all become unknown; row
  order cannot select the true claim. Repeated transfers are outside this goal.
- `mc.goto` serves only if conserved counts are unchanged, its arrival receipt
  agrees with the supplied after position, and Euclidean distance strictly
  decreases to the source (before digging) or destination (while carrying).
  This is a bounded approach metric, not path/reachability or task completion.
- Supported successful unrelated dig/place with unchanged goal counts, and
  travel with no distance improvement (or after completion), are
  `does-not-serve`. Unsupported operations are not guessed to be wasteful.

The report contains aggregate `serves`, `does-not-serve`, `cannot-tell` counts
and original-action/known-verdict denominators, never IDs/coordinates/text.
This API-only slice has no runtime hook, planner, world effects, generic engine,
CLI file format or capture producer. Authored tests are offline fixtures, not
Paper qualification. Run `node --test evals/test/goal-audit.test.mjs
evals/test/action-audit.test.mjs`.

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

- Header: `format: craftmax-mind-tape`, `version: 1`, `mind: helper-core`, `helper-menu`, `demo-villager`, `demo-villager-product`, `product-owner-replies`, `product-limits`, `product-owner-wall`, `product-owner-storage`, `helper-guard`, `small-jobs-product` or `reference-away`, exact
  `body` and `initial_memory` (fresh or explicit checkpoint). `product-recovery`
  selects the actual recoverable-build transition, including initialization.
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

US-GOL-03 uses `helper-guard`, the actual passive `guardStep` reducer. Its
detached pre-effect observer captures every admitted normalized state and actual
reply receipt, preserving visitor latches and claim/owner checkpoint. It does not
dispatch a model or physical action. Close/custody loss fences late receipts.
The live story still requires two visits/two shown receipts, owner-only display,
and unchanged position, health, inventory and world; offline parity is not a
replacement for those physical assertions.

Owned Paper qualification for this binding passed US-GOL-03 under both minor and
adult classes, including the unchanged three-view passivity/privacy assertions.
Each actual private tape contained 18 normalized inputs, two report actions and
two actual `done/shown` receipts. Paper was stopped and all three owned ports
were confirmed closed; each exact saved shell-quoted command then ran from `/`
with an absolute no-network guard and returned `{"status":"passed","steps":18}`.
These two real captures prove this host only, not every-story/world acceptance.

The menu host replaces its actual `menuStep` call with `MindTape.advance` before
queueing/dispatching any returned action. Every normalized click, choice and
receipt reaching that host is recorded; raw authentication frames are never fed
to it. The `helper-menu` binding uses the actual menu reducer (including nested
build/core state), not the bare core. The flag is explicit and accepts any one of the thirty supported executable stories (the five no-mind probes use the
separate script format below). Manual stories, batch and
coverage-only use are refused before contacting Paper. Without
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
seven supported executable stories. `node --test evals/test/replay-story.test.mjs` adds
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

## Reference away runtime capture

Earlier reference-fixture US-OWN-17 captures bind `reference-away` to the actual persistent `AwayBuildRuntime`
`awayStep`, not helper-core, a product host or a script-only observation probe.
The isolated observer runs on every normalized reducer input before persistence
or effect dispatch, including real owner departures/returns, typed build inputs,
normalized action receipts and the shown summary receipt. There is no model port.
The tape carries the exact reducer checkpoint on each input. Replay requires
continuity with the preceding output, allowing only the runtime's actual durable
privacy projection (history cleared, transient observation removed) between calls;
connect's unsaved intermediate reductions retain their full state. Output parity
covers all actions, full returned core/policy memory and discard/dropText controls.
Observer failure poisons the runtime before commit and fences further effects.

The current US-OWN-17 product fixture uses `product-away` (see below); this
`reference-away` binding remains historical reference-only proof, not product
capture, production custody/authority or world restoration proof. A sealed diagnostic prefix is not a successful story execution.
Private tapes stay outside Git/artifacts, exclusive 0600 under a private 0700
parent; execute the exact saved command after stopping owned Paper, with an
absolute `minds/test-support/no-network.cjs` guard. Every-story acceptance remains
owned by the separate aggregate qualification.

## Executable story census and script-only diagnostics

`node evals/stories/run.mjs --replay-census` is offline and names all 75 catalog
entries: 35 executable (30 have supported bindings) and
40 `mode: manual` deferrals. The supported set has twenty-five `mode: mind` hosts and
five `mode: script` probes with `mind: null`. Unsupported hosts are NOT no-mind
probes: their reducers lack lossless normalized pre-effect capture bindings.
Ordinary story execution is unchanged; selecting one with `--replay-tape` fails
before connecting, naming the ID and missing binding. A new executable ID or
changed fixture without an explicit census entry fails closed in census/capture;
membership is not execution. The linked aggregate supplies historical both-class
execution and offline parity for its original set, not all current hosts. Counts reflect the current catalog,
including US-VIL-05, US-OWN-13, US-OWN-23 and US-GOL-03 added after the original 17-host census.

US-MIN-01/02/04/05 and US-GOL-02 remain explicitly unsupported current executable
hosts. US-OWN-07/20 are supported through `small-jobs-product`. Census membership
alone is not execution evidence; neither historical aggregate qualifies the
expanded D2 product-host set.

US-SRV-07 (`paper-connection`) and US-NBR-01 (`paper-claims`) have NO reducer or
model inputs. Do not fabricate empty reducer steps for them. The same opt-in flag
instead writes a private `craftmax-script-tape` containing the actual ordered
collector observations before assertions/next probes, their assertion results,
and a digest of the current fixed story plan. It never records authenticated
outgoing hello/RCON frames. It uses the same strict JSON, byte/line/file bounds,
exclusive 0600/fsynced writes, footer checksum, duplicate-key/UTF-8/symlink checks
and digest-bound final readback as mind capture. There are no mind actions or
memory hashes in this distinct format. Changes to the bound plan fail closed.

```sh
node evals/stories/run.mjs --id US-SRV-07 --replay-tape NEW_PRIVATE_PATH
node evals/stories/run.mjs --id US-NBR-01 --replay-tape ANOTHER_NEW_PRIVATE_PATH
# After stopping your owned Paper fixture, use each result's exact command:
node evals/replay/run.mjs script TAPE
```

Script replay re-evaluates the current assertion code on the saved observations;
it does not run the script's network/physical effects again. It returns
`status: passed`, `scope: script-observations`, `mind: null`, `steps`, `complete`
and `assertions: passed|failed`. Here `passed` means the assertion outcomes match
the recording, NOT a new story pass. A reproduced assertion failure stays
`assertions: failed`; a dispatch-failure/timeout prefix stays `complete: false`.
An assertion-outcome mutation reports the first divergent `step`/`assertion`.
`mind` rejects script tapes; `script` rejects mind tapes and `--body`.

On normal teardown a failed scripted story, like a failed mind host, seals only
its observed prefix and supplies an absolute, individually shell-quoted command.
That diagnoses what happened before failure; it cannot recreate a missing receipt,
transport outage, timing or world state. Preparation failure before any collected
observation yields no usable command. Capture errors poison the file and stop
later probes; late collector completion after close cannot change sealed metadata.
Invalid, incomplete, substituted and empty captures never become story passes.

Prior owned isolated Paper qualification of the seven supported hosts (all three
views passed), followed by
`demo/server.sh down` (all three ports closed) and executing the saved commands
from `/` with `NODE_OPTIONS=--require=ABSOLUTE_CHECKOUT/minds/test-support/no-network.cjs`:

| Story | Real captured inputs/observations | Emitted actions | Offline result |
| --- | --- | --- | --- |
| US-SRV-07 | 4 script observations | no mind | match, complete, assertions passed |
| US-NBR-01 | 6 script observations | no mind | match, complete, assertions passed |
| US-OWN-08 | 97 normalized menu inputs | 50 | passed, 97 steps |
| US-VIL-01 | 3 per class | 2 per class | passed, minor and adult |
| US-VIL-02 | 3 per class | 1 per class | passed, minor and adult |
| US-VIL-03 | 3 per class | 2 per class | passed, minor and adult |
| US-VIL-04 | 4 per class | 1 per class | passed, minor and adult |

All eight villager tapes include their actual recorded-port reply; both slow
captures retain clock-before-late-reply ordering. Menu input count can vary with
actual continuation receipts; no events were dropped to reproduce an older count.
This is 11 real successful captures covering the seven supported executable IDs, not all current 21 executable IDs or all 75 catalog entries
executable passes. Two additional real scripted runs injected a transport error
after the first collected observation: both stories failed, both quoted commands
replayed their one-observation prefixes after server stop with `complete: false`.
No private tape/observation values are published. Unit negatives additionally
cover failed assertions, timeouts, poisoning, readback substitution and late close.

Manual/deferred stories remain explicit non-execution, never replay passes.

## Environmental-injection product capture (US-NBR-04)

`node evals/stories/run.mjs --id US-NBR-04 --data-class minor --replay-tape NEW_PRIVATE_PATH`
(and `--data-class adult`) uses the actual OwnerRepliesMindHost and fixed
`product-owner-replies` binding, exactly as US-OWN-02. It captures normalized
owner/state/model/adapter inputs before effects, retaining the mandatory product
text gate and unchanged injection-surface assertions. Keep private tapes outside
Git/artifacts, exclusive 0600 under 0700; stop owned Paper and verify closed ports
before executing each exact saved command with the absolute no-network guard.
See [bounded qualification](../../docs/evidence/replay-nbr04-b6.md).
Every-story/world acceptance remains open for separate aggregate QA.

## Recorded product-job story capture (bounded follow-up)

US-OWN-03 (haul), US-OWN-04 (wall build), US-OWN-06 (mine) and US-OWN-13
(material shortage/restock) now accept `--replay-tape NEW_PRIVATE_PATH`. These
run the shipped AgentSession/DirectMindHost and mandatory product text gate;
there is no fixture send callback or new text authority. The fixed `helper-core`
binding observes every actual normalized reducer transition BEFORE memory commit
or effects, compares complete action/memory parity and fsyncs the input. This
includes trusted mining context, host-owned job IDs, state notifications, actual
private dispatch receipts and restock ticks. Detached observer values cannot
replace actions or memory. Write/parity errors close the host before subsequent
effects; post-close state and pending receipts cannot touch the sealed tape.
Durable/recovery-host capture is explicitly unsupported, not silently omitted.

```sh
# Use a separately owned disposable Paper fixture and its server.sh env exports.
node evals/stories/run.mjs --id US-OWN-03 --replay-tape NEW_PRIVATE_PATH
# Likewise US-OWN-04, US-OWN-06 and US-OWN-13, each with a distinct private path.
# Stop the owned fixture, then run each result's exact saved command offline:
demo/server.sh down
NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node evals/replay/run.mjs mind TAPE --body BODY
```

Owned Paper qualification on this code passed all three independent views for
all four stories (minor). After stopping Paper and verifying MC/RCON/adapter
ports closed, all four exact individually quoted saved commands ran from `/`
with the absolute no-network guard and returned exit 0, zero divergence:

| Story | Actual normalized inputs | Reducer actions | Offline result |
| --- | --- | --- | --- |
| US-OWN-03 | 37 (1 start, 15 receipts, 21 state) | 15 | passed, 37 steps |
| US-OWN-04 | 136 (1 start, 70 receipts, 65 state) | 70 | passed, 136 steps |
| US-OWN-06 | 204 (1 mining context, 1 start, 105 receipts, 97 state) | 105 | passed, 204 steps |
| US-OWN-13 | 144 (1 start, 1 restock tick, 74 receipts, 68 state) | 74 | passed, 144 steps |

Counts vary with actual state/tick timing; no inputs are dropped or synthesized
to reproduce older counts. These typed jobs made zero model calls. Other host
bindings retain their recorded-reply behavior; replay never dispatches a model.
Private 0600 tapes in a 0700 local directory remain outside Git and artifacts.
`NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test evals/test/replay*.test.mjs`
passed 80/80 tests, including twelve new product-job binding, full-output parity,
first-action/memory divergence, observer mutation/write-failure and late receipt
success/rejection tests. Unit transports are synthetic negatives, not Paper proof.
Four more real story tapes are not a 21/21 story proof; the remaining unsupported IDs
above and the every-story acceptance box remain open. No world or production
custody replay is added by this slice.

## Product instruction/progress/replacement capture (bounded follow-up)

US-OWN-02, US-OWN-09 and US-OWN-23 accept `--replay-tape NEW_PRIVATE_PATH`
through the actual AgentSession/OwnerRepliesMindHost, not a script surrogate.
`product-owner-replies` is a fixed strict-allowlist, reviewed-product binding with
reference limits (minor 120/adult 300) and the authenticated class/name/checkpoint.
It captures every normalized owner instruction, state and recorded model/adapter
reply before memory commit/effects, including product acknowledgement ordering.
Unsent text retirement is an explicit host transition, not an invisible mutation
or a forged shown receipt. Full action/memory parity is required; detached observer
values cannot change dispatch. Capture errors close the host; late completions
cannot touch a sealed tape. No live model/provider is selected.

```sh
node evals/stories/run.mjs --id US-OWN-09 --data-class minor --replay-tape NEW_PRIVATE_PATH
# Likewise US-OWN-02 / US-OWN-23 and --data-class adult, unique private paths.
# Stop the owned Paper fixture and run each result's exact quoted command under
# the absolute minds/test-support/no-network.cjs guard, even outside checkout.
```

Owned isolated Paper qualification passed all three views for all three IDs under
both classes. Six actual captures (not synthetic tapes) retain these counts:

| Story | Minor inputs/actions | Adult inputs/actions | Recorded model replies |
| --- | --- | --- | --- |
| US-OWN-02 | 15 / 7 | 15 / 7 | 1 per class |
| US-OWN-09 | 24 / 10 | 23 / 10 | 1 per class |
| US-OWN-23 | 23 / 12 | 23 / 12 | 2 per class |

US-OWN-09's real proxy held dig/place receipts while independent world views
confirmed the mutations. Both tapes retain each corresponding status answer
BEFORE the delayed receipt; status makes no new model call. Counts vary with real
state timing. Private tapes are 0600 under a 0700 directory outside Git/artifacts. After stopping
Paper and verifying all three ports closed, all six exact saved commands ran
from `/` under the absolute no-network guard: exit 0, zero action/memory divergence.
US-OWN-12 uses the separate `product-limits` binding described below. Every-story
acceptance remains open; this slice adds no world replay proof.

## Product limits-runtime capture (US-OWN-12)

`node evals/stories/run.mjs --id US-OWN-12 --data-class minor --replay-tape NEW_PRIVATE_PATH`
(and `--data-class adult`) captures the actual AgentSession/LimitsMindHost, not an
instruction reducer surrogate. Each normalized `limits.input` retains the exact
host epoch time and actual owner/state/recorded model/adapter reply. The initial
full shard checkpoint includes all helper memories, owner token buckets, daily
reservations, metrics counters, active-body/replacement/Stop barriers, owner-body
routing and consumed-receipt sets. The metrics HMAC key is excluded: it affects
only metrics identity, never decisions. Candidate runtime state and deterministic
product acknowledgements are compared in full and fsynced BEFORE runtime commit
or dispatch; detached observer mutation cannot change effects and observer faults
close the host. Offline replay restores the full checkpoint, uses recorded time
and replies, and never calls a port/model or adapter. Tapes remain private 0600
files in 0700 directories outside Git/artifacts. Run each saved quoted command
after stopping the owned fixture under the absolute no-network guard.

Owned isolated Paper qualification passed US-OWN-12's wire/owner/server views
under minor and adult: respectively 4 and 5 real normalized inputs, 2 emitted
actions and 1 actual scripted-model reply each. After stopping that Paper and
checking MC/RCON/adapter ports closed, both exact saved quoted commands executed
from `/` with the absolute no-network guard: exit 0, zero action/memory divergence.
The 0600 tapes stayed in a 0700 directory outside Git/artifacts. Counts vary with
actual state timing; no inputs were dropped to equalize counts. Nine unit controls
cover full-shard restoration (including live cross-helper replacement/Stop), time,
reservations/receipt sets, full action/memory divergence, observer faults/mutation
and late model success/rejection; synthetic transports are not Paper proof.
Every-story T-REPLAY-offline/US-OPS-04 remains open; no world replay is claimed.

## Recorded product stuck capture (US-OWN-15)

`node evals/stories/run.mjs --id US-OWN-15 --data-class minor --replay-tape NEW_PRIVATE_PATH`
(likewise `--data-class adult`) records the actual AgentSession/DirectMindHost
through its normalized pre-effect observer and the fixed `helper-core` binding.
Both actual failed-route receipts, both Stop barriers, the emitted replan request,
its actual scripted-port reply, subsequent state notifications and the shown
help receipt retain their original order. Full reducer actions and memory are
compared before each fsynced write and before host memory/effects commit.
Capture mismatch/write failure poisons the tape and closes the host. Late model
success/rejection after close cannot enter a sealed prefix. Replay consumes the
recorded reply; it never invokes the replan port or chooses a provider/model.

The existing product text gate still renders/delivers the reviewed named-help
line; a reducer tape does not replace the real wire/owner/server assertions or
claim world replay. Failed/timeout captures are diagnostic prefixes only.
Keep tapes exclusive 0600 under a private 0700 directory outside Git/artifacts;
stop the owned disposable Paper, verify its ports closed, then run the exact
saved shell-quoted command with the absolute no-network preload, even from `/`.
Every-story acceptance remains open for the separate aggregate qualification.

Owned disposable Paper qualification passed all unchanged wire/owner/server
assertions under minor and adult. Each actual tape contained 12 normalized
inputs: one job start, five actual receipts, five state notifications and one
recorded replan reply; each emitted six reducer actions (two gotos, two Stops,
one model request and one help reply). Counts reflect real timing, not targets.
After stopping the owned PID, server status and independent socket checks proved
MC/RCON/adapter ports closed. Both exact saved commands ran from `/` under the
absolute no-network guard and returned `{"status":"passed","steps":12}`,
exit 0, zero divergence. Tape/parent permissions were independently checked
0600/0700 outside Git; no private values or tapes were published. Seven synthetic
unit controls separately cover binding/path validation, ordered replay and first
action/memory divergence, capture poisoning, late model success/rejection and
opt-in/empty/lossy capture. These controls are not physical story proof.

## Recorded product follow capture (US-OWN-14)

`node evals/stories/run.mjs --id US-OWN-14 --data-class minor --replay-tape NEW_PRIVATE_PATH`
(and `--data-class adult`) uses the actual AgentSession/SmallJobsHost. The
`small-jobs-product` binding executes the same pure product transition: its
`small-jobs.input` envelope contains the exact normalized event and the actual
host-generated follow acknowledgement correlation ID (or null). Replay never
regenerates random IDs. The initial memory is the exact post-setup checkpoint,
not a reconstructed projection of the walking fixture. All subsequent states,
shown replies and follow deadline receipts reaching the reducer retain their
actual order. This deterministic host makes no model calls.

Capture observes detached complete inputs/outputs before memory commit or any
effect, checks full action/memory parity, and fsyncs each transition. Observer
failure, reentrancy or a returned Promise closes/faults the controller before
dispatch; late receipts after close cannot change a sealed tape. Other small-job
admissions with this observer are explicitly refused, not advertised as captured.
The existing follow story still requires 100 actual vanilla-client/server walking
blocks without teleport or discontinuity, a six-block gap, several real follow
deadlines, shown/audit receipt equality and independent unchanged-world checks.
The tape proves the observed host-input prefix, not replay of external walking,
teardown Stop, action delivery or world identity. Private files/commands retain
the same outside-checkout 0600/0700 and no-network requirements above.

Owned disposable Paper qualification passed all three views for minor and adult:
each successful capture contains 37 actual normalized inputs (one start, six
receipts, 30 state notifications) and seven actions (one reply, six follows).
Minor walked 100.230 client / 100.221 server blocks; adult walked 100.251 / 100.251.
After stopping Paper and verifying all three owned ports closed, both exact saved
commands ran from `/` with the absolute no-network preload and returned
`{"status":"passed","steps":37}`, exit 0, zero divergence. These are actual
counts, not timing targets. An earlier adult run failed the unchanged walking
continuity assertion during concurrent tests: its 18-input/six-action diagnostic
prefix also replayed exactly offline, but remains a FAILED story, not acceptance.
No tapes or private values are published. Nineteen synthetic unit negatives
separately cover full-output divergence, observer mutation/failure/reentrancy,
async callbacks, late receipts, timeout renewal and stop barriers; these are not
Paper proof. Every-story acceptance remains open for the aggregate leaf; this
slice makes no new world-replay acceptance claim.

## Product owner-wall capture (US-OWN-11)

`node evals/stories/run.mjs --id US-OWN-11 --data-class minor --replay-tape NEW_PRIVATE_PATH`
(and `--data-class adult`) captures the actual AgentSession/OwnerJobsHost wall
controller together with every nested DirectMindHost build transition. The fixed
`product-owner-wall` binding retains clarification state, seen owner sequences,
claim/material bindings, actual owner text and receipts, generated reply/job IDs,
and the complete nested core checkpoint. It is not a core-only or script proxy.
`owner-wall.build` is the real controller-to-build admission, not an adapter act;
the subsequent nested transitions retain all actual emitted adapter actions.

Detached synchronous observers compare full outputs and fsync before commit or
effects. Observer faults, returned promises and reentrancy poison the controller;
notification failures latch for `flush()` rather than escaping the socket callback.
Close fences late receipts. The storage mode/US-OWN-22 has its separate continuous binding below.
No assertions, deadlines, model recordings or world expectations are changed.

Owned disposable Paper qualification passed all three unchanged story views under
both classes: exactly one clarification before any physical work, four placed wall
cells, two private shown replies, and independent inventory/world/audit equality.
Fresh latest-main qualification captured 56 minor inputs and 56 adult inputs;
each emitted 28 controller/reducer actions
(including one internal build admission). Counts reflect actual state timing.
After stopping the owned Paper and independently verifying MC/RCON/adapter ports
closed, both exact saved commands ran from `/` under the absolute
`minds/test-support/no-network.cjs` guard: exit 0, zero divergence, respectively
`{"status":"passed","steps":56}` and `{"status":"passed","steps":56}`.
Tapes stayed 0600 under a 0700 directory outside Git and artifacts. This proves
this host's captured inputs, not world replay or every-story acceptance. The
historical aggregate report remains unchanged; successor aggregate QA owns closure.
The full current-source D1 evidence CLI was also rerun: fourteen real successful
commands across its seven IDs/both classes, retaining fresh outputs and source
hashes. That source-custody check is not the separate aggregate replay campaign.
Earlier successful captures (57/63 inputs) and an interrupted requalification
remain private diagnostics; they were not relabeled as final-source proof.

## Product recovery capture (US-OWN-18)

`node evals/stories/run.mjs --id US-OWN-18 --data-class minor --replay-tape NEW_PRIVATE_PATH`
(and `--data-class adult`) records the actual shipped RecoverableBuildHost across
the uninterrupted, runtime-SIGKILL, dropped-connection and Paper-restart cases.
The fixed `product-recovery` binding runs the same pure transition as the host.
Its explicit `recovery.initialize` input performs the real fresh-memory reset
with the actual generated build-session ID; it cannot supply arbitrary restored
memory. Subsequent build context, job, disconnect, appearance (including recorded
time/new session) and actual adapter receipts preserve their complete order.
Resume's deliberately undispatched initial inventory decision is retained as
reducer output, not claimed as an adapter request or fabricated receipt.

The parent owns one tape through all seven child runtime processes. Each child
synchronously publishes a detached bounded observation into an exclusive 0600
private mailbox, then waits for acknowledgement. The parent checks per-process
before-memory continuity, recomputes full action/memory parity and fsyncs the tape
BEFORE acknowledging; only then may the real host commit memory or dispatch.
Atomic mailbox publication avoids depending on an IPC flush while the child is
synchronously blocked. Capture faults/timeout, asynchronous or reentrant host
observers permanently fence effects; late closed-host receipts cannot enter the
observer. Child SIGKILL does not require a child footer: the parent drains its
published prefix before recording the next actual runtime initialization.
Normal teardown seals a diagnostic prefix even after a story assertion failure;
capture faults invalidate it and never produce a usable saved command.

Private tapes remain exclusive 0600 under a 0700 directory outside Git/artifacts.
The per-run mailbox directories are 0700 and removed during finalization. No
credentials, live models, restored world, uncertain text/action outbox or new
production-custody acceptance is introduced. The unchanged physical story still
requires four unique placements and stock/hand/drop conservation in all four
cases, exact fresh owner summaries and audit/receipt equality. Successful offline
decision parity is not world restoration or proof that every action was delivered.

Owned disposable Paper qualification passed all three views for both classes.
Each actual capture contains 170 normalized transitions, 149 reducer actions,
seven real initializations and zero model replies. Counts describe these runs,
not timing targets. After stopping the owned fixture and independently checking
MC/RCON/adapter ports closed, both exact saved shell-quoted commands ran from `/`
under the absolute no-network guard: exit 0, `{"status":"passed","steps":170}`,
zero action/memory divergence. Repeat with each result's saved command as above.
The separate aggregate report remains historical 20-ID/40-replay evidence;
this leaf does not run the aggregate or close every-story acceptance.
The [qualification record](../../docs/evidence/replay-own18-b6-qualification.json)
retains actual D1 campaign/replacement command outcomes and qualified source hashes.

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
## Product observation probes (US-NBR-02/03)

These two fixtures create no reducer host. US-NBR-02 uses the shipped
`AgentSession.acknowledgeOwner`: current authenticated heard/custody validation,
then a fixed-text provenance grant and ordinary mandatory product text dispatch.
US-NBR-03 only reconnects and observes body announcements and vanilla name
metadata. Neither invokes a mind or model; neither is disguised as helper-core.

Both accept `--replay-tape NEW_PRIVATE_PATH`. Their version-2 script tape records
ordered, detached, fsynced checkpoints before assertions/next probes, followed
by the three actual collector views. Checkpoints preserve initial body/owner/state,
foreign-input observations, actual owner click/heard inputs, semantic request,
full acknowledgement receipt, private dispatch/received frames and audit result;
reconnect checkpoints preserve actual body announcements and name/visibility
observations. No authenticated hello or RCON request is retained. The bound
current assertion code is re-evaluated offline. Version 1 remains unchanged for
the two older probes; version 2 additionally binds current fixture/checker/script,
contract and AgentSession source hashes, so source changes require fresh capture.

Replay remains explicitly `scope: script-observations`, `mind: null` with
`complete` and `assertions` fields. A matching failed assertion or interrupted
prefix is diagnostic only, never a successful story. No reducer checkpoint,
action or model reply is fabricated. Private tapes stay 0600 under an owned
0700 directory outside Git/artifacts. These two IDs do not close every-story
or world acceptance; the four remaining unsupported IDs above remain open.

Owned Paper qualification passed all three views for both IDs under minor and
adult. After stopping the owned server and verifying all three ports closed,
each exact saved command ran from `/` with the absolute no-network guard:
US-NBR-02 recorded/replayed 14 observations per class (11 checkpoints + 3 views),
US-NBR-03 recorded/replayed 9 per class (6 checkpoints + 3 views). All four
returned exit 0, zero divergence, `complete: true`, `assertions: passed`,
`mind: null`. These are real captures, not unit-authored tapes. No private
observation values or tapes are published.

## Disconnected interaction observation capture (US-OWN-19)

`node evals/stories/run.mjs --id US-OWN-19 --data-class minor --replay-tape NEW_PRIVATE_PATH`
(and `--data-class adult`) uses the same source-bound version-2 script format.
There is NO reducer or model host: resting responses are adapter behavior, and
fresh acknowledgement uses the shipped `AgentSession.acknowledgeOwner` API with
its ordinary mandatory product text gate. No mind events or actions are invented.

The private tape fsyncs 18 actual ordered checkpoints before the next probe:
initial authenticated body/state, disconnect announcement, foreign input and each
owner click/address/whisper response, actual reconnect announcement, the bounded
no-offline-input window, fresh authenticated heard input, semantic acknowledgement
request/receipt, post-reply inputs, actual sent/received frames, audit result,
unchanged-world check, body presence, owner/bystander privacy and client health.
It then records the three actual collector views. Existing inline assertions,
90-second story deadline and 1500ms reconnect window are unchanged. Complete raw
checkpoint values stay private; no authenticated hello/RCON envelopes are stored.

Owned disposable Paper qualification passed all three views under minor and adult.
Each real tape recorded 21 observations (18 checkpoints + three views), not reducer
steps. After `demo/server.sh down`, status and independent socket checks confirmed
MC/RCON/adapter ports closed. Each EXACT saved shell-quoted command then executed
from `/` with the absolute `minds/test-support/no-network.cjs` preload and returned
exit 0, zero divergence, `status: passed`, `scope: script-observations`, `mind: null`,
`steps: 21`, `complete: true`, `assertions: passed`. Files were independently checked
0600 in a 0700 directory outside Git/artifacts; no tapes or private values are public.

Authored unit controls separately exercise both classes, each checkpoint/view's
first assertion divergence, actual semantic mutations, source/sequence/order fences,
poisoning before next probe and failed prefixes. Those tests are NOT Paper proof.
A matching failed assertion or interrupted prefix remains diagnostic, never a
successful story. Replay rechecks recorded observations, not external delivery,
world restoration or a second physical execution. At that leaf's qualification,
the census was 27 executable = 17 mind + five script + five unsupported. The aggregate re-QA/every-story and
world-replay acceptance remain OPEN; the earlier 40-tape report is historical.

## Product storage alias capture (US-OWN-22, Part of #74)

`node evals/stories/run.mjs --id US-OWN-22 --data-class minor --replay-tape NEW_PRIVATE_PATH`
(and `--data-class adult`) binds `product-owner-storage` to the actual
AgentSession/OwnerJobsHost storage transition and nested DirectMindHost. The
shared pure transition records the normalized authenticated owner decision,
host-generated reply/job IDs, alias-write intent, actual fsynced AliasStore
readback, direct start/state/receipt inputs and full outputs, acknowledgement
receipt and settlement. No model port is selected or invoked.

One continuous tape spans both real sessions. `storage.close` fences late work;
`storage.open` resets only the fresh session's ephemeral direct memory and must
match the prior owner and exact persisted aliases read from disk. It cannot
replace a per-step checkpoint or manufacture an alias-recall input. Capture
observes detached values synchronously, rejects async/reentrant observers and
compares/fsyncs full actions and memory before commit or effects. Observer faults
latch for `flush()` and fence persistence/dispatch, including receive callbacks.
The mandatory product text gate and all existing three-view assertions remain.
The first host claims the timeline's only writer capability, retained in a
module-private WeakMap across clean-session replacement. A retained public
timeline cannot inject inputs or reclaim that writer; returned state is detached.

Owned disposable Paper qualification passed all three views under both classes:
minor recorded 26 inputs, adult 25; each emitted 10 transition outputs (one alias
write intent, one fresh-job admission, one alias acknowledgement and seven nested
reducer actions). Each tape contains two opens/two closes, two owner decisions,
one alias readback, one shown acknowledgement, one settlement, one direct start
and seven actual direct receipts. State notifications account for the timing
variation: nine minor, eight adult. These are actual counts, not target fixtures.
After stopping the owned Paper and independently verifying MC/RCON/adapter ports
closed, each EXACT saved shell-quoted command ran from `/` with the absolute
`minds/test-support/no-network.cjs` preload: exit 0, respectively 26/25 steps,
zero action or full-memory divergence. Tapes remained 0600 in a 0700 private
directory outside Git/artifacts. An initial invocation lacked fixture environment
exports and failed before capture; it is not successful-story evidence.

Unit controls cover persisted-alias mismatch on reopen, full-output divergence,
observer mutation/throw/async/reentrancy, receive fault latching, actual nested
receipt failure, pending-receipt Stop and late acknowledgement/direct receipt
success/rejection. Synthetic transports are not Paper proof. This adds only
US-OWN-22; every-story offline and world replay acceptance remain open. The prior
aggregate report is historical; successor re-QA owns the current aggregate.
At storage qualification: 27 executable = 21 mind + five script + one unsupported.

## Product away capture (US-OWN-17)

The current `paper-product-instruction` fixture uses the fixed `product-away`
binding, not historical `reference-away`. The actual AgentSession/AwayBuildHost
observes each normalized context, typed start with actual job ID, state and
receipt before memory commit or effects. Full policy/core memory and discard/
dropText controls are compared; replay opens no adapter or model. Detached
synchronous observer faults poison the host; late receipts cannot extend tapes.

Capture either class with `node evals/stories/run.mjs --id US-OWN-17 --data-class minor --replay-tape NEW_PRIVATE_PATH`
(or `--data-class adult`). Keep tapes 0600 under 0700 outside Git/artifacts.
Stop the owned Paper, independently prove all ports closed, then run the exact
saved quoted command from `/` under the absolute no-network preload. Failed
prefixes are diagnostic only. See [both-class physical qualification](../../docs/evidence/replay-own17-b6.md).
At that qualification: 27 executable = 22 mind + five script + zero unsupported.
The aggregate report is historical; this leaf leaves every-story/world acceptance open.

## Product transfer capture (US-OWN-07/20)

Both `paper-product-transfer` stories accept `--replay-tape NEW_PRIVATE_PATH`
with either authenticated class. They observe actual `SmallJobsHost` collect/give
inputs and full `small-jobs-product` outputs before effects, including state,
query/dig/navigation/give/shown receipts and duplicate-admission suppression.
No helper-core surrogate, synthetic receipt or model invocation is introduced.
The existing material/capability admission and mandatory product text gate remain.
Receive observer faults latch for `flush()`; synchronous/non-reentrant observers
and close/custody fences prevent effects or late tape mutation after failure.
Initial wait/come remain deliberately outside this capture binding.

[Both-class real Paper and offline qualification](../../docs/evidence/replay-transfer-own07-own20.md)
passed four captures/replays: OWN07 minor/adult 36/34 inputs, OWN20 5/6.
The exact saved commands ran from `/` under the absolute no-network preload only
after the owned server was stopped and all ports independently checked closed.
Tapes stay 0600 under 0700 outside Git/artifacts. A sealed failed prefix is only
diagnostic. Current all-story and world acceptance are not closed by this leaf.

## Paired product roof capture (US-OWN-05, Part of #74)

`node evals/stories/run.mjs --id US-OWN-05 --data-class minor --replay-tape NEW_PRIVATE_PATH`
(and `--data-class adult`) records both actual private AgentSession/RoofHost runs,
required then optional, through the fixed `product-roof` binding. The shipped
controller executes `roofTransition`: request decisions emit the bounded next
actual action, and real correlated receipts update full changed-cell decision
memory. Reporting history stays outside decision memory; every full receipt is
already a lossless input. The initial roof plan is wire-equivalent to the unchanged throughput
executor; integer midpoint calculation avoids JavaScript negative zero without
changing any wire coordinate. Optional native receipt validation is shared, not
replaced by a count-only check or refusal fallback.

Required invariant: observe/fsync complete detached actions and memory BEFORE
commit or dispatch; every actual correlated receipt and host close is ordered.
Observer throw/Promise/reentrancy permanently fences effects. Late receipts after
close cannot extend a sealed prefix. The paired binding permits the second fresh
host only after the first fully completed and closed; no arbitrary per-step
checkpoint resets. Model ports are never invoked. Mandatory product text custody,
200 distinct committed cells, full inventories, independent world views and
shown/audit equality remain unchanged, as do required >=120 / optional >=150
blocks/min at 150ms injected RTT. Capture I/O is included in those timings.

Suggested mechanism: use an owned disposable Paper with CRAFTMAX_FILL_AREA=true,
new private 0600 tape paths under a 0700 directory outside Git/artifacts; stop it,
independently verify its three ports closed, then execute each result's exact
shell-quoted command from `/` under the absolute no-network preload. The single
tape contains both real helper IDs under logical body `roof-pair`. A sealed
failed/timeout prefix is diagnostic, not a story pass or world restoration proof.
`NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test evals/test/replay-roof.test.mjs`
exercises both controller modes, full action/memory divergence, observer faults,
mutation isolation, checkpoint ordering, late success/rejection and saved CLI.
Every-current-story and world acceptance are not closed by this leaf.
See [both-class owned Paper qualification and excluded failed diagnostic](../../docs/evidence/replay-own05.md).
