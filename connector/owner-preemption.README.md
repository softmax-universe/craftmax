# Owner-directed job preemption

Required invariant: a new direct owner stop/replacement cancels the previous
Minecraft goal and unfinished steps, awaits producer retirement, then awaits the
body's terminal Stop receipt before confirming abandonment or moving again.
Status/how-to requests leave work running. Unrelated work is not cancelled;
uncertain effects are never replayed and abandoned work is not automatically
recreated.

The app-owned hello guide and mc_stop description in `owner-preemption.mjs`
teach the existing generic Speaker tools: goal_update(dropped), relevant
standalone task_update(cancelled), then mc_stop, then direct mc_goto. No intent
regex, new model/provider, or Minecraft code in the harness is introduced.

The generic cancellation fence is supplied by aide-harness-v4 PR23, commit
`3d02bc936f77c01d274eaa894ba3273a599f63ee`. Its acknowledgement fences retired
publications, not OS process exit or effects already admitted to Paper. Adapter
Stop remains necessary. The raw wire mc.stop is deliberately still a body action;
it does not have access to Factory goal IDs. Deck direct-control buttons likewise
bypass Speaker guidance and are not qualified by this change.

## Offline regression

    npm --prefix driver ci
    npm --prefix connector ci
    npm --prefix minds ci --ignore-scripts
    node --test connector/test/owner-preemption.test.mjs

Recordings are authored synthetic typed plans with fixture-local symbolic IDs,
full purpose/prompt/schema inputs and normal model-port hash validation. They
are not live Speaker traces or an accuracy measurement. No test regenerates
recordings. Prior owner-follow recordings are retained; new explicitly authored
inputs preserve their replies for the expanded hello guide.

With an authorized clean checkout of the private harness at the pin above,
install its controller dependencies and run Node >=24.12:

    AIDE2_HARNESS_V4=/absolute/path/to/harness node --test connector/test/owner-preemption.test.mjs

This executes the unmodified Controller and Orchestrator with an authored
builder. The builder survives SIGTERM and publishes another clear only after the
cancellation and adapter Stop receipts; the test requires retired_generation and
zero new adapter effects. It also checks cancelled queued/standalone work,
unchanged unrelated work, and terminal arrival of the replacement goto.
`connector/test/preemption-speaker.test.mjs` additionally exercises the actual
Speaker with an authored Pi RPC transport (no inference): status leaves work
running, cancellation refusal prevents Stop, and Stop refusal prevents a
success confirmation or replacement. Recorded refusal continuations explain the
unresolved state through actual Speaker dispatch and shared-thread readback. The generic Speaker handles every tool request;
the test transport only supplies recorded decisions and consumes real replies.

## Owned Paper story

This command resets a disposable plot and spawns/dismisses a helper. Before
starting your owned Paper, set CRAFTMAX_CLEAR_AREA=true; use the same owned state
and ports throughout. Build the adapter normally, start `demo/server.sh up`, then:

    eval "$(demo/server.sh env)"
    AIDE2_HARNESS_V4=/absolute/path/to/harness node --test --test-concurrency=1 connector/paper/owner-preemption.test.mjs

Both come and stop enter through owner chat and the unmodified Speaker's actual
tool-dispatch path, using the same recorded decisions. They interrupt a delegated
96-cell clear after a real committed
change. Checks cover cancellation state, causally released stale publication,
wire silence after Stop, client block equality, independent RCON block equality,
and actual client/server arrival (come) or stationary body (stop). The recorded
confirmation is read back from the real shared AIDE conversation; this is not a
claim that arbitrary prose passed Minecraft's independent OwnerTextGate.

Default public CI runs the offline recorded regressions through connector-unit.
Actual-harness and Paper commands are opt-in: no private source, credentials or
new cross-repo Actions secret is published to make them run on public runners.
