# Menu jobs reference evidence (#59)

Disposable Paper 1.21.8/reference adapter only; no host server or delivery,
production host, live model/provider, rule or timing-budget change.

Start with the pinned JDK/adapter, an owned `CRAFTMAX_STATE` and unused loopback
ports, then load `demo/server.sh env` without printing its credentials:

    npm --prefix driver ci
    npm --prefix minds ci
    npm --prefix evals ci
    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon test jar)
    demo/server.sh up
    eval "$(demo/server.sh env)"
    node evals/stories/run.mjs --id US-OWN-08

The retained `wire.jsonl` is the generated `evals/out/menu-wire.jsonl` from this
real run (normalized events/actions/receipts only; authenticated hello omitted).
It has 105 rows / 50 outgoing actions:

    menu.open 4
    mc.query 11
    mc.goto 23
    mc.view_container 1
    mc.take 1
    mc.place 9
    mc.reply 1
    llm.* 0

Story result: 1 passed, 0 failed/skipped; all three views pass. Five real owner
clicks (helper, build, floor, size3, oak) place 9/9 cells at x=0..2,y=78,z=2..4.
Independent client block packets and RCON assert exact cells and a one-cell
halo, empty source/hand and no dropped items. Every actual menu title/label is
in `minds/menu/labels.js`; every client page/Stop is observed before clicking.
Removing each of 26 required-action dependencies hides the corresponding job.
No model port is invoked or inference credential installed.

Local verification:

- `node --test minds/test/menu.test.js`: 56 tests / 56 pass / 0 fail/cancel/skip.
- Guarded `npm --prefix minds test`: 436/436, 0 fail/cancel/skip.
- `npm --prefix driver test`: 740/740, 0 fail/cancel/skip.
- `(cd adapter && ./gradlew --no-daemon test jar)`: BUILD SUCCESSFUL; XML
  440 tests / 0 failures/errors/skips.
- `npm --prefix evals test`: 83 tests / 82 pass / 1 explicit skip / 0 fail.
- `npm --prefix driver run conformance -- --suite menu`: 12/12, 0 fail/cancel/skip,
  including unchanged adapter-owned Stop, offline Stop, owner/window/region gates.
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz`:
  PASS, 96 checks.

An initial combined story run failed when the next shape choice found the root
page instead. The fixture originally slept150ms after `lookAt(force)`, which
only changes local angles until Mineflayer's physics loop sends a movement
packet. It now waits for the outgoing move event before the GUI click and waits
for every actual page label/icon, rather than retaining an old window object.
No reducer/refusal was weakened. The full pre-fence rerun passed7/7; repeated
post-fence runs and final full-story outcomes are reported separately in the PR.

The first concurrent eval run also exceeded an inherited30s reply-wire child
process timeout and caught the status table still marking US-OWN-08 manual.
The table now says `not run` under its unchanged historical main provenance
(not a forged local/main pass); the full eval rerun above passes. No reply test,
timeout or assertion was changed.
