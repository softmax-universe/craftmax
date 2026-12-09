# Session replay rollup qualification — 2026-12-09

## Current executable-set offline result: PASS

Qualification source: public `softmax-universe/craftmax` main `73433c2bfc7d9cfdb46db436fde04ff40e515d9d`.
Both roof PR92 (`d941a154b84e76cad424bf173db558ee243196d4`) and transfer
PR91 (`56515e148631ce8616c5ed05b1bdebe98150a1b0`) are landed inputs.
No executable source, binding, assertion, deadline, model recording or expected
world was changed for this qualification.

`node evals/stories/run.mjs --replay-census` returned 75 entries:
30 executable = 25 mind + five script bindings, zero unsupported; 45 manual
deferrals remain non-execution. All 30 IDs ran under BOTH minor and adult with
new real private tapes: 60 successful captures, all actual wire/owner/server
assertions passed, zero skips and empty stderr for every CLI invocation.

After `demo/server.sh down`, server status and independent `connect_ex` probes
required MC/RCON/adapter ports 33765/33775/33780 CLOSED. Every result's EXACT
saved shell-quoted command ran from `/` with the absolute no-network preload:
60/60 exit 0, passed, zero divergence and empty stderr. All 50 mind tapes compare
full actions and memory; the ten script tapes explicitly returned `mind: null`,
`scope: script-observations`, `complete: true`, `assertions: passed`. Script
observation parity is not reducer execution or a second physical run.

| Story | Minor inputs/observations | Adult inputs/observations | Format |
| --- | ---: | ---: | --- |
| US-GOL-03 | 18 | 18 | mind |
| US-NBR-01 | 6 | 6 | script |
| US-NBR-02 | 14 | 14 | script |
| US-NBR-03 | 9 | 9 | script |
| US-NBR-04 | 18 | 16 | mind |
| US-OWN-02 | 16 | 17 | mind |
| US-OWN-03 | 44 | 41 | mind |
| US-OWN-04 | 179 | 180 | mind |
| US-OWN-05 | 740 | 740 | mind |
| US-OWN-06 | 218 | 220 | mind |
| US-OWN-07 | 35 | 35 | mind |
| US-OWN-08 | 107 | 112 | mind |
| US-OWN-09 | 27 | 27 | mind |
| US-OWN-11 | 67 | 72 | mind |
| US-OWN-12 | 5 | 5 | mind |
| US-OWN-13 | 173 | 173 | mind |
| US-OWN-14 | 43 | 41 | mind |
| US-OWN-15 | 12 | 12 | mind |
| US-OWN-17 | 40 | 39 | mind |
| US-OWN-18 | 170 | 170 | mind |
| US-OWN-19 | 21 | 21 | script |
| US-OWN-20 | 6 | 6 | mind |
| US-OWN-22 | 28 | 27 | mind |
| US-OWN-23 | 28 | 25 | mind |
| US-SRV-07 | 4 | 4 | script |
| US-VIL-01 | 3 | 3 | mind |
| US-VIL-02 | 3 | 3 | mind |
| US-VIL-03 | 3 | 3 | mind |
| US-VIL-04 | 4 | 4 | mind |
| US-VIL-05 | 3 | 3 | mind |

Counts describe real timing, not target fixtures. The exact Cartesian product of
30 executable IDs × two classes was compared programmatically with collected
results; duplicate, missing, failed, skipped or incomplete rows cannot count.
All tape files were independently checked 0600 under their owned 0700 parent,
outside Git/artifacts. Private tapes/collector values/body IDs/exact local paths
are not published and must never be reconstructed from this table.

## Reproduction and scope

Required invariant: genuinely capture each executable ID/class through its actual
pre-effect host or ordered script observer; stop the owned fixture and prove all
ports closed before exact saved-command replay with networking prohibited.
Suggested mechanism (each tape path must be new/private/outside checkout):

```sh
node evals/stories/run.mjs --replay-census
node evals/stories/run.mjs --id ID --data-class minor --replay-tape PRIVATE_NEW_PATH
node evals/stories/run.mjs --id ID --data-class adult --replay-tape ANOTHER_PRIVATE_NEW_PATH
demo/server.sh down
demo/server.sh status
# Independently require MC/RCON/adapter sockets closed; then from /:
NODE_OPTIONS=--require=ABSOLUTE_CHECKOUT/minds/test-support/no-network.cjs SAVED_COMMAND
```

No failed story attempts occurred in this fresh 60-capture campaign. OWN23 was
run after an owned-server restart for each class; no source/assertion was changed.
Earlier failed prefixes and the 27-ID aggregate remain authentic historical
reports at their original source, not relabeled as this 30-ID qualification.
Recorded replies are inputs; offline replay invokes neither models nor adapters.
The 45 manual deferrals are not newly executable. This is reference-fixture
qualification, not production hosting, whole-server backup or model evaluation.

## Reference-world and regression gates

Guarded `node --test evals/test/replay*.test.mjs`: 257 tests, 257 passed,
zero failed/skipped. This includes the intentional decision/memory mutations and
first-divergence assertions; synthetic negatives do not replace real captures.
`(cd adapter && ./gradlew --no-daemon test jar)`: BUILD SUCCESSFUL;
613 JUnit tests, zero failures/errors/skips.

Fresh `node --test evals/replay/world-paper.test.mjs` passed 3/3 tests,
zero failures/skips, 370553.420516ms total. Both real `build-floor` and
`haul-single` scenes restore their owned starting world, match all 12/6 complete
results, and independently compare all 31,213 plot blocks, inventories/helper
state and TRUE authored final NBT clones. Valid-checksum action/result/start/
final mutants and actual off-target block, chest-NBT-only and helper-health
mutations fail at the asserted step/field, even with identical receipts;
concurrent destructive acquisition is refused. Each case ends with a pristine
successful replay. This is the bounded successful reference profile, not
arbitrary failed-world or production backup/restore.

The first local harness imposed an incorrect 360s outer limit on the unchanged
committed 600s exam: build-floor passed, then the harness timed out during
haul-single. That interrupted run is excluded, not counted as a full pass.
The complete rerun used the committed bound on a fresh separately owned fixture.
Both fixtures were stopped; independent socket checks required all six owned
MC/RCON/adapter ports closed. No repository assertion/deadline was changed.

The first full driver run failed two unchanged 700ms addressed-Stop receiver
assertions (`product-hosts.test.mjs:191`, minor limits/program) while the real
world exam was active: 1778 passed, two failed, one skipped. Its log is retained.
A COMPLETE quiet `npm --prefix driver test` rerun then passed 1780/1781 tests,
zero failed, one existing skip (335649.912065ms), without changing code, budgets
or assertions. This retry is not proof that the timing race is fixed.
The initial full evals gate then failed only the inherited current-source D1b
manifest; minds was not reached in that first serial pipeline. That failure is
retained, not counted as green. The integrated full reruns below supersede it.

## Advancing-main integration and genuine D1b requalification

Integrated main `736a6588430d9eaed60f8208f0f3f6112c60cc00` in `1204160`.
The executable story census is still 75 = 30 executable (25 mind + five script)
+ 45 manual; exact ID/class comparison against the 60-capture report has no
missing, duplicate or extra combinations. Executable story/reducer/host bytes
are unchanged from `73433c2` (the only `driver/src` delta is the generated
protocol type declaration). The original 60-run qualification remains pinned to
its actual source, not relabeled as a new capture campaign.

Main PR138 supplied genuine D1b requalification, but the subsequently landed
recipe support changed its complete source manifest again. We therefore executed
all SIX ordinary public commands on a fresh owned Paper fixture, not the replay
capture commands and not a hash-only refresh:

```sh
node evals/stories/run.mjs --id US-OWN-05 --data-class minor
node evals/stories/run.mjs --id US-OWN-05 --data-class adult
node evals/stories/run.mjs --id US-OWN-07 --data-class minor
node evals/stories/run.mjs --id US-OWN-07 --data-class adult
node evals/stories/run.mjs --id US-OWN-20 --data-class minor
node evals/stories/run.mjs --id US-OWN-20 --data-class adult
```

All six exited 0 with empty stderr, passing the unchanged wire/owner/server
assertions. Actual stdout/exits and complete 637-path current-source manifests
are retained in `reply-filter/d1b-product-stories.jsonl`; preceding evidence
remains unchanged in Git at `736a658`. Required/optional roof rates at 150ms
added RTT were minor 144.15250337379285 / 196.5326116967271 and adult
142.83028708189084 / 192.62480629719704 blocks/min (unchanged 120/150 floors).
The owned Paper was stopped and all three 35765/35775/35780 sockets were
independently closed. An initial setup-only attempt failed before connection
because a local wrapper parsed only the first assignment of `server.sh env`;
that diagnostic is excluded and retained separately. No repository code,
assertion, deadline or model selection was changed to repair the wrapper.

The integrated `(cd adapter && ./gradlew --no-daemon test jar)` returned
`BUILD SUCCESSFUL in 2m 24s`: 658 JUnit tests, zero failures/errors/skips.
`node --test evals/test/d1b-product-evidence.test.mjs`: five passed, zero
failures/skips; historical Git-object and current-source custody both hold.

Public #74 is an unrelated merged PR after migration, not this feature's current
issue. [Replacement tracking #153](https://github.com/softmax-universe/craftmax/issues/153)
was created and read back OPEN; it tracks the same feature, not a new scope.
Do not auto-close public PR74. This acceptance-complete closeout targets #153;
independent exact-head approval and all required checks must pass before merge.

## Final complete serial local gates

After integration and the six genuine D1b executions, ran without overlapping
the full suites or a Paper exam:

| Actual command | Observed complete output |
| --- | --- |
| `npm --prefix driver test` | 1782 tests; 1781 passed, 0 failed, 1 existing skip; 225680.310909ms |
| `npm --prefix evals test` | 652 tests; 651 passed, 0 failed, 1 existing skip; 153743.324238ms |
| `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test` | 1454 tests; 1454 passed, 0 failed/skipped; 418394.123679ms |
| `repopt doctor . --run-probes --quiz` | PASS — 124 checks passed |

The adapter gate above passed all 658 tests. Existing skips are not passes;
no test, policy, source fence, timeout or assertion was weakened. Private replay
tapes remain outside Git/artifacts. A redacted file scan raised 18 generic-key
findings: all are the existing, unchanged source SHA-256 fields for
`build-access.js`, `mine-access.js`, and `action.menu.open.bad-param-key.json`,
verified against tracked bytes and main, not credentials. No scanner allowlist
or guard was changed. Required hosted checks and the independent verdict bind
the exact closeout head; local success alone does not authorize landing.

## Final integration custody

Main subsequently advanced to `3e9dbad`; the only conflict was the current D1b
artifact. Both sides' complete 637-path source maps are byte-identical and match
the assembled tree. Retained this campaign's six authentic rows verbatim; the
other genuine qualification and its report remain in main's history. No story,
replay reducer/host, adapter or pinned world implementation changed in this
integration. Main's independent usage/connector work is not credited as replay
implementation, and the earlier full-suite counts remain bound to their actual
pre-integration execution. Final exact-head CI and integration reruns must pass.

The supplementary full owned world exam on `1abdb280` also passed 3/3 tests,
zero failures/skips, 376294.714481ms, exercising both scenes and all committed
negative controls without changing assertions or timeouts. Its Paper PID was
stopped and all three 36765/36775/36780 ports closed. This supplements, rather
than relabels, the original source-bound world proof above.
