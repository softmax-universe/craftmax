# Away build acceptance (#57)

These are actual disposable Paper outputs, not simulated API replies. `source.json`
pins the exercised reducer, durable host, shared dispatcher, text vocabulary,
physical collector and story by SHA256. The final recapture uses main base
`08b5a40dfc43ee4b27dde10b68b57cfd25c2245b` with those branch source changes.
Source hashes, rather than a later Git commit timestamp, bind the observations.

Scope: typed builds on the opt-in reference fixture host. No new offline jobs,
production world/container custody (#296), product route/text-host integration
(#71), live model/provider, operator cap or launch gate is delivered or selected.
The callback seam is still AST-fenced as product-unreachable. Every text send
passes the real shared-owner OwnerTextGate and actual reference moderation; exact
shown text is asserted, not just a successful generic fallback receipt.

## Commands actually run

From the repository root after installing driver/minds/connector/evals lockfiles:

    export JAVA_HOME="$(demo/jdk.sh home)" JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=2
    (cd adapter && ./gradlew --no-daemon --max-workers=2 test jar)
    export CRAFTMAX_STATE="$PWD/.local-away-host" MC_PORT=28665 RCON_PORT=28675 ADAPTER_PORT=28680 CRAFTMAX_AWAY_ACTIONS=20
    demo/server.sh up
    eval "$(demo/server.sh env)"
    CRAFTMAX_AWAY_PAPER=1 node --test evals/jobs/away-paper.test.mjs
    node evals/stories/run.mjs --id US-OWN-17
    node evals/stories/run.mjs --id US-OWN-17 --data-class adult
    bash scripts/check.sh stories

`server.sh env` was evaluated in-process; credentials were never printed or copied
into these evidence files. The20-admission/15-minute cap is a bounded TEST fixture
profile, not an operator policy choice. Use fresh owned state and unused loopback
ports when reproducing; shut it down with `demo/server.sh down`.

## Original acceptance, three views

`physical.tap`:3 tests,3 passed,0 failed/cancelled/skipped,33228.880986ms.

| Scenario | Actual offline sends | Independently checked cells | Exact return summaries | Return wire state to owner display |
| --- | --- | --- | --- | --- |
| Off | 0 through a1200ms hold | 0/8 | 1 | 125.244943ms |
| On | 17 | 2/2 complete | 1 | 130.760793ms |
| Cap | 20 admitted +1 refused | 2/8 parked, no ban/failure | 1 | 127.617634ms |

Every case has zero offline replies and zero model calls. The independent player
stays online during owner absence and observes blocks, helper equipment and an
actual chest window. RCON independently checks each cell, source stock and no
item entities. Source + verified world + hand conserve all12 initial planks.
The completed-cell set selects exact expected positions, never an assumed action
count. Correlated results alone do not establish physical progress.

`story-minor.jsonl` and `story-adult.jsonl`: each CLI run reports1 story passed,
0 failed/skipped and all3 assertions/views true. Actual owner summary latencies
are128.093141ms and128.891155ms. Measurement starts at the first incoming online
owner state, INCLUDING time waiting for the real owner's client join/collector;
it does not start after the summary has been queued or after its shown receipt.
The story uses the same reference host, actual current presence/setting and
independent observer/RCON checks. It is not a product-host or moderator-rate pass
for the separately planned #71 campaign. The generated docs/stories.md status
remains `not run` until the existing main-evidence pipeline records a main run;
local/PR evidence is not inserted as fake main history.

The full story gate reports75 catalog entries:8 passed,0 failed,67 explicit
manual skips;17 measured story metrics PASS. The baseline ratchets only the
additional executable member/count, its passed/assertion metrics and aggregate8.
No unrelated score, tolerance, deferral or scope was weakened.

## Failures preserved, not relabelled

`initial-vocabulary-failure.json` preserves the raw TAP of the FIRST physical
attempt (JSON-escaped, including original whitespace):1/3 passed,2 failed.
The safe off/cap summary strings were not in the host's reviewed vocabulary;
OwnerTextGate replaced them with its generic game redirect. The actual moderator
showed that fallback, which was correctly rejected by exact-text assertions.
The repair adds only six fixed reason labels with bounded numeric fields to the
host template allowlist. Both-class tests reject free prose, malformed/oversized
counts and any model-answer use of those templates. The adapter/rules are unchanged.

Independent pre-commit review also found queue wake/return races. New regressions
exercise dropping only a queued summary without waking the wrong task, an
independently shown summary before a delayed cap receipt, unresolved task Stop,
uncertain late receipts and actual child SIGKILL before summary receipt. No test
or timeout was weakened. The earlier guarded reducer/runtime/filter/shared-recovery
command reported58/58 passed, including real child process recovery tests, not a
Paper fault matrix. A later exact-head cold review found overlapping unresolved
Stop and summary could overwrite one shared promise and resend Stop. Urgent work
now has a per-ID pending map and explicit discard retirement; a regression holds
Stop unresolved through summary completion and proves exactly one invocation.
The repaired guarded reducer/runtime/filter subset passes37/37. Full final-head
suite counts and approval are in the PR, not inferred from the earlier58-test run.

## Verify retained evidence

    python3 docs/evidence/away-mode/verify.py

This checks six CURRENT source hashes, all three unique physical scenarios and
both CLI three-view transcripts. It reports `verified:true`; it is retained
capture verification, NOT a new gameplay execution. Full local suites, doctor,
independent exact-head review and hosted required-check results are recorded in
the PR body because those are final-head landing evidence rather than this capture.
