# Aggregate offline replay qualification — Part of #74

## Successor re-QA, 2026-12-08: current executable set PASS

Qualification source: public `softmax-universe/craftmax` main
`a21177478f0992fefd4190a4a5ddfa311c92527e`. Frozen prerequisite
`db9c8d37ecaaca8723448f0f588d7b36b9af7114` and all remediation merge
commits (PR29/30/31/32/33/34/65) are ancestors. No executable source,
capture binding, assertion, deadline or expected world was edited for this QA.

`node evals/stories/run.mjs --replay-census` returned 75 catalog entries:
27 executable = 22 mind + 5 script, zero unsupported; 48 manual deferrals
remain non-execution. The denominator grew from frozen-base 21 to 27 as
PR23 made NBR04/OWN11/OWN15/OWN18/OWN19/OWN22 executable. OWN17 now uses
`product-away`, not historical `reference-away`. The first aggregate below
was honestly negative; its seven missing bindings have since landed.

All 27 current supported IDs ran under BOTH minor and adult with fresh real
lossless private captures on owned disposable Paper 1.21.8: 54 successful
story executions, all recorded wire/owner/server assertions passed, no skips.
Counts below are actual, not synthesized or adjusted to match older reports.
No live model/provider was selected. Scripted model-port replies remain
recorded host inputs, not replay-time model requests.

Owned state and tapes were outside Git; tape files were independently checked
0600 under a 0700 parent. Paper used loopback ports 29765/29775/29780.
After the last capture, `demo/server.sh down; demo/server.sh status` printed:

```
stopped paper (2646689)
paper: stopped
port 29765: closed
port 29775: closed
port 29780: closed
```

Independent socket `connect_ex` checks required all three ports closed BEFORE
replay. Each exact individually shell-quoted `result.replay.command` then ran
from `/` with `NODE_OPTIONS=--require=ABSOLUTE_CHECKOUT/minds/test-support/no-network.cjs`.
All 54 successful-story tapes returned exit 0, status passed, zero divergence:
44 mind tapes compare every action/full-memory hash; 10 script tapes returned
`scope: script-observations`, `mind: null`, `complete: true`, `assertions: passed`.
Script observation parity is not reducer execution or another physical run.

| Story | Minor inputs/observations | Adult inputs/observations | Format |
| --- | ---: | ---: | --- |
| US-GOL-03 | 18 | 18 | mind |
| US-NBR-01 | 6 | 6 | script |
| US-NBR-02 | 14 | 14 | script |
| US-NBR-03 | 9 | 9 | script |
| US-NBR-04 | 16 | 16 | mind |
| US-OWN-02 | 16 | 15 | mind |
| US-OWN-03 | 41 | 38 | mind |
| US-OWN-04 | 133 | 134 | mind |
| US-OWN-06 | 209 | 207 | mind |
| US-OWN-08 | 94 | 94 | mind |
| US-OWN-09 | 25 | 25 | mind |
| US-OWN-11 | 56 | 57 | mind |
| US-OWN-12 | 5 | 5 | mind |
| US-OWN-13 | 144 | 147 | mind |
| US-OWN-14 | 36 | 36 | mind |
| US-OWN-15 | 12 | 12 | mind |
| US-OWN-17 | 39 | 38 | mind |
| US-OWN-18 | 170 | 170 | mind |
| US-OWN-19 | 21 | 21 | script |
| US-OWN-22 | 26 | 24 | mind |
| US-OWN-23 | 24 | 25 | mind |
| US-SRV-07 | 4 | 4 | script |
| US-VIL-01 | 3 | 3 | mind |
| US-VIL-02 | 3 | 3 | mind |
| US-VIL-03 | 3 | 3 | mind |
| US-VIL-04 | 4 | 4 | mind |
| US-VIL-05 | 3 | 3 | mind |

### Preserved unsuccessful invocation (excluded from 54)

The first OWN23/adult attempt failed the unchanged grounding-port assertion:
actual `move-block-replan`, expected `instruction-grounding`. No transcript
assertion passed. Its genuine sealed 20-input diagnostic and original stdout/
stderr remain private and unmodified. After an owned Paper restart, the exact
unchanged story passed at a NEW tape path (25 inputs). The failed attempt's
exact saved command also replayed after final shutdown with exit 0, zero
divergence, 20 steps. Thus 55 commands replayed, but ONLY 54 successful-story
replays qualify acceptance. This retry is not a code fix or proof of flake absence.

### Scope and reproduction

Required invariant: cover every current executable ID and both classes with
real successful captures, then execute their exact saved commands with all
owned ports closed and networking prohibited. Suggested mechanism:

```
node evals/stories/run.mjs --replay-census
# Every mind/script ID above, each class, unique new private paths:
node evals/stories/run.mjs --id ID --data-class minor --replay-tape NEW_PRIVATE_PATH
node evals/stories/run.mjs --id ID --data-class adult --replay-tape ANOTHER_NEW_PRIVATE_PATH
demo/server.sh down
demo/server.sh status
# Independently verify MC/RCON/adapter ports closed, then from /:
NODE_OPTIONS=--require=ABSOLUTE_CHECKOUT/minds/test-support/no-network.cjs SAVED_COMMAND
```

T-REPLAY-offline and US-OPS-04's recorded-session/mind acceptance are qualified
for the current 27 executable IDs. All 48 manual deferrals remain named
non-execution; US-OPS-04 itself remains a manual catalog entry, not a new
Paper fixture. This report does not grant executable status to manual stories.
No world-restoration/result/final-world acceptance is claimed or changed.
Private tapes, body IDs, collector values and machine-specific exact commands
are not uploaded. Never reconstruct lost tapes from public counts or hashes.

---

# Historical first aggregate — bounded negative result, 2026-12-06


Qualification source: public `softmax-universe/craftmax` main
`6264a0dc86372cb9e4e8ad35001dfe5a57930988` (2026-12-06).
Frozen prerequisite `db9c8d37ecaaca8723448f0f588d7b36b9af7114` is an ancestor.
All five prerequisite leaves landed (PR17/18/19/20/21; additional limits PR22).
This report changes no executable source or capture binding.

## Historical verdict at 6264a0d: every-story acceptance remained OPEN

`node evals/stories/run.mjs --replay-census` returned 75 catalog entries:
27 executable = 16 supported mind hosts + 4 supported script probes + 7
unsupported product hosts; 48 manual deferrals are non-execution.
The frozen base had 21 executable entries, not the historical 17. Since that
base, PR23 added six formerly manual executable IDs (NBR04, OWN11, OWN15,
OWN18, OWN19, OWN22) and replaced OWN17's reference fixture with a product
fixture. Historical reference-away replay is not current product OWN17 proof.

Unsupported: `US-NBR-04`, `US-OWN-11`, `US-OWN-15`, `US-OWN-17`,
`US-OWN-18`, `US-OWN-19`, `US-OWN-22`.
Do not tick T-REPLAY-offline, US-OPS-04 or the idea's every-story acceptance.
No world-restoration/result/final-world acceptance is claimed by this report.

## Executed campaign

Owned disposable Paper 1.21.8, isolated private state outside Git; loopback
ports 28765/28775/28780. No live model/provider was selected. Each of the
20 currently supported IDs ran with BOTH `--data-class minor` and `adult`,
each with a fresh `--replay-tape` path outside the checkout. All 40 selected
successful executions exited 0 with status passed and every recorded assertion
passing across actual wire, owner and server views (claims has multiple
assertions per view). Census membership was not counted as execution.

After capture, `demo/server.sh down` stopped the owned PID; status printed:

```
paper: stopped
port 28765: closed
port 28775: closed
port 28780: closed
```

Independent Python socket connect_ex checks also confirmed every port closed
BEFORE replay. Each result's EXACT individually shell-quoted saved command was
executed from `/` with `NODE_OPTIONS=--require=ABSOLUTE_CHECKOUT/minds/test-support/no-network.cjs`.
All 40 successful-story tapes returned exit 0 and zero divergence. Script tapes
additionally returned `scope: script-observations`, `mind: null`,
`complete: true`, `assertions: passed`; matching observations are not reducer
execution or a second physical story run. Mind tapes compare every action and
full-memory hash including recorded replies, never dispatching a model.

| Story | Minor actual inputs/observations | Adult actual inputs/observations | Offline |
| --- | ---: | ---: | --- |
| US-GOL-03 | 18 | 18 | both passed |
| US-NBR-01 (script) | 6 | 6 | both complete, assertions passed |
| US-NBR-02 (script) | 14 | 14 | both complete, assertions passed |
| US-NBR-03 (script) | 9 | 9 | both complete, assertions passed |
| US-OWN-02 | 15 | 15 | both passed |
| US-OWN-03 | 39 | 35 | both passed |
| US-OWN-04 | 138 | 137 | both passed |
| US-OWN-06 | 207 | 207 | both passed |
| US-OWN-08 | 93 | 94 | both passed |
| US-OWN-09 | 24 | 24 | both passed |
| US-OWN-12 | 4 | 4 | both passed |
| US-OWN-13 | 145 | 147 | both passed |
| US-OWN-14 | 36 | 37 | both passed |
| US-OWN-23 | 24 | 23 | both passed |
| US-SRV-07 (script) | 4 | 4 | both complete, assertions passed |
| US-VIL-01 | 3 | 3 | both passed |
| US-VIL-02 | 3 | 3 | both passed |
| US-VIL-03 | 3 | 3 | both passed |
| US-VIL-04 | 4 | 4 | both passed |
| US-VIL-05 | 3 | 3 | both passed |

Actual counts vary with real state/tick timing; no events were synthesized,
dropped or refreshed to match earlier leaf counts. In total this is 32 successful
mind tapes and 8 successful script tapes covering 20/27 executable IDs, not
27/27 or 75/75 acceptance.

## Preserved failed attempt (not acceptance)

Before the selected OWN23/minor success, the first real attempt exited 1 with
`actual move-block-replan` versus `expected instruction-grounding` at the
recorded grounding port. No transcript assertion passed. Its actual sealed
19-input prefix was retained; after Paper stopped, its exact command also
returned exit 0, `{"status":"passed","steps":19}`. This is diagnostic parity,
NOT a successful story, and is excluded from the 40 successful-story replays.
The original failed stdout/tape were never overwritten. An owned Paper restart
and a NEW tape path allowed the exact unchanged OWN23/minor story to pass;
no source, assertion, deadline, model recording or world expectation was weakened.
A successful retry does not establish a code fix or erase the failed attempt.

## Reproduction and private custody

```
node evals/stories/run.mjs --replay-census
# For every mode mind/script ID above, and each class, with NEW private path:
node evals/stories/run.mjs --id ID --data-class minor --replay-tape NEW_PRIVATE_PATH
node evals/stories/run.mjs --id ID --data-class adult --replay-tape ANOTHER_NEW_PRIVATE_PATH
demo/server.sh down
demo/server.sh status
# Independently require MC, RCON and adapter sockets CLOSED.
# Run each result.replay.command exactly, from /, with the absolute guard:
NODE_OPTIONS=--require=ABSOLUTE_CHECKOUT/minds/test-support/no-network.cjs SAVED_COMMAND
```

Tape files were independently checked 0600 under a 0700 directory outside Git.
Raw captures, full collector observations, body IDs and exact machine-specific
saved commands remain private local evidence, never Git/PR/CI artifacts.
This public report contains only commands with placeholders and aggregate counts.
Retain private evidence only for local qualification/review; do not reconstruct
missing tapes from redacted logs, public counts, fixture definitions or hashes.
