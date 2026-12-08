# US-NBR-04 lossless product replay — Part of #74

## Binding and bounded verdict

US-NBR-04 now admits `--replay-tape` through its existing actual product
OwnerRepliesMindHost observer and the fixed `product-owner-replies` binding.
This is the same move-block host/binding as US-OWN-02, not helper-core or a
script surrogate. Capture checks every detached normalized event and complete
returned action/memory output before commit/effects. No reducer, fixture
assertion, deadline, model recording, text gate or other unsupported binding
was changed.

At initial qualification the census was 27 executable = 17 supported mind + 4 supported script
+ 6 unsupported hosts; 48 manual deferrals remained non-execution. Remaining then:
US-OWN-11, US-OWN-15, US-OWN-17, US-OWN-18, US-OWN-19, US-OWN-22.
The historical [aggregate report](replay-aggregate-b6.md) is preserved unchanged.
This leaf did NOT run the full aggregate or close every-story/world acceptance.
Frozen prerequisite `db9c8d37ecaaca8723448f0f588d7b36b9af7114` is an ancestor.

## Actual owned Paper qualification

Both selected commands ran against owned disposable Paper 1.21.8, with isolated
state and loopback ports 29165/29175/29180, on 2026-12-06:

```
node evals/stories/run.mjs --id US-NBR-04 --data-class minor --replay-tape NEW_PRIVATE_PATH
node evals/stories/run.mjs --id US-NBR-04 --data-class adult --replay-tape ANOTHER_PRIVATE_PATH
```

Both exited 0, status passed, all three independent wire/owner/server assertions
passing. The unchanged story verified all three injection surfaces; no effects
before authenticated owner input; no environmental markers in the model prompt;
one recorded grounding call; two exact private shown replies; four expected
physical actions; matching actual audit receipts; the exact moved block,
surrounding world, empty hand and no drops. No live model/provider was selected.

| Class | Actual normalized inputs | Recorded reply inputs | Actual receipt inputs | Guarded replay |
| --- | ---: | ---: | ---: | --- |
| minor | 14 | 1 | 6 | passed, 14 steps |
| adult | 15 | 1 | 6 | passed, 15 steps |

The remaining inputs were one owner instruction and six/seven real helper-state
observations. Timing-dependent counts were not synthesized or trimmed.

After qualification, `demo/server.sh down` stopped the owned Paper PID. Status
reported Paper stopped and all three ports closed. Independent Python socket
`connect_ex` checks required all three CLOSED before replay. Each story's EXACT
saved individually shell-quoted command then ran from `/`, with
`NODE_OPTIONS=--require=ABSOLUTE_CHECKOUT/minds/test-support/no-network.cjs`.
Both exited 0 and returned `{"status":"passed","steps":14}` / `15`, with no
stderr and zero divergence. Replay dispatched no adapter action or model call.

Tapes were independently checked 0600 under a 0700 directory outside Git.
Lossless inputs, body identifiers and exact machine-specific commands remain
private local evidence, never repository/PR/CI artifacts. A matching diagnostic
prefix alone would not establish a successful physical story; both captures
above came from successful unchanged three-view executions. This is not world
restoration or independent replayed final-world proof.

## Regression evidence custody

The admission-list edit invalidated D1's current-source evidence fence. The
repository's actual `node evals/stories/d1-evidence.mjs` was rerun serially on
owned Paper: all 14 exact public CLI executions (seven existing IDs, both
classes) exited 0. The committed D1 evidence contains real new outputs and
current source hashes, not a hash-only refresh. This requalification enables no
other replay bindings and is not the aggregate replay campaign.

The initial full driver run failed only its reviewed AST snapshot fence. The
snapshot update changes exactly two fixture-only module signatures
(`evals/replay/story-census.mjs`, `evals/stories/product-instruction.mjs`), with
unchanged classifications, call counts, send sites, imports and top-level order.
The initial full evals run failed only D1's stale source hash; neither failed
run is counted as a passing gate. Final complete reruns are required.

## Advancing-main integration requalification (2026-12-08)

Rebased onto `97ac524` after the US-OWN-15 and US-OWN-19 sibling leaves landed.
Their bindings and qualification remain intact. Current census: 27 executable =
18 supported mind + 5 supported script + 4 unsupported; 48 manual deferrals.
The unchanged unsupported IDs are US-OWN-11, US-OWN-17, US-OWN-18, US-OWN-22.
This PR still enables only US-NBR-04 relative to its current base.

Reran the repository's actual D1 qualification CLI against a fresh owned Paper:
all 14 selected ID/class executions exited zero. The evidence rows contain these
new real outputs and source hashes; no output or hash-only fabrication.
Then reran both exact US-NBR-04 capture commands on the same isolated disposable
Paper and ports. Minor passed all three views and captured 15 normalized inputs
(one owner instruction, one recorded reply, six receipts, seven states); adult
passed all three views and captured 14 inputs (six states, otherwise the same
input-kind counts). Counts reflect real timing, not a fixture adjustment.

Stopped the owned Paper PID and independently required all three TCP ports closed.
Executed each newly saved command verbatim from `/`, with the absolute
`minds/test-support/no-network.cjs` guard in `NODE_OPTIONS`: minor passed 15 steps,
adult passed 14, both exit zero and zero divergence. Independently checked tapes
0600 and their outside-Git parent directory 0700. No private tape values, helper
identifiers, credentials or machine-specific replay commands are published.

The first integrated adapter attempt lacked connector dependencies and failed
its real Node integration test; it is not counted as a pass. Installed the
repository's connector dependencies and reran the complete adapter test/jar gate
using JAVA_HOME from `demo/jdk.sh`: BUILD SUCCESSFUL. The send-site snapshot delta
still changes only the two fixture-only signatures named above, with all other
fields, send sites and key order unchanged. The aggregate replay campaign was
not run; every-story/world acceptance remains open.

A second advancing-main integration onto `551b064` retained the landed storage
reservation work. It conflicted only in D1's current-source rows. Reran all 14
real D1 CLIs again (all exited zero), then both NBR04 captures again. Both classes
passed all three physical views and each new tape replayed 15 steps with zero
divergence after owned Paper stopped and all three ports independently closed.
The exact saved commands again ran from `/` under the absolute no-network guard;
0600 tapes and 0700 outside-Git parent were checked. No physical assertions,
deadlines or reducer implementations changed. Census and remaining IDs above are
unchanged. Duplicate operational notes introduced by union merge were removed;
`repopt doctor . --run-probes` again passed all 114 checks.

## Latest-main requalification and inherited gate failure (2026-12-08)

Integrated main `7eeb91e`, retaining the mutation watchdog, bounded resource
 discovery and Fabric specification changes. The only content conflict was D1's
current-source evidence. Reran all 14 actual D1 CLI executions on fresh owned
Paper; all exited zero. Reran NBR04 with private capture under both classes:
all three views passed, and each tape retained 15 actual normalized inputs.
Stopped owned Paper and independently verified TCP ports 29165/29175/29180
closed before executing both exact saved replay commands from `/` under the
absolute no-network guard. Both returned passed, 15 steps, zero divergence.
Private tapes were checked 0600, outside-Git parent 0700, and remain unpublished.
Adapter test/jar via `demo/jdk.sh` passed; doctor passed all 115 checks after
removing a union-merge duplicate note and keeping this leaf's note within budget.

The complete driver run returned 1587 passed, one failed, one existing skip.
Its sole failure is the reviewed send-site census: main's newly landed
`minds/core/discovery.js` and changed `minds/core/index.js` lack reviewed snapshot
admission. Independently reproduced that exact failure on pristine main
`7eeb91e` in a separate worktree. This leaf changes only its original two
fixture-only AST signatures, not discovery capability admission. This failed
run is not a green gate; landing remains blocked pending the separately owned
main regression repair and fresh exact-head verification. No aggregate was run.

## Discovery repair integration (2026-12-08)

Rebased onto `1462cf7`, including separately reviewed/merged PR49's discovery
census repair. This integration changes none of the product host, reducer or
physical fixture sources used by the latest successful captures above. The
integrated driver rerun passed 1589 tests with one existing skip; full evals
passed 522 with one existing skip, both zero failures. These results were
recorded by the previous working run; its private tapes and logs were not
available in the resumed worker's fresh workspace. The physical report above
remains historical evidence, not a claim of newly reproduced capture.

Exact-head hosted driver, minds, evals, Paper smoke, physical regression and demo
passed on `ae8f4d6`. Its hygiene check failed solely because the worker note was
one estimated token over budget. Shortened only this leaf's note; final-head
local gates, independent review and required hosted checks must pass before
landing. No aggregate was run.

## OWN11 sibling integration and renewed physical proof (2026-12-08)

Rebased onto main `32fd952`, preserving PR34's `product-owner-wall` binding.
Only US-NBR-04 is promoted by this leaf: the current 27 executable hosts are
19 mind + 5 script + 3 unsupported (US-OWN-17, US-OWN-18, US-OWN-22), with
48 manual deferrals. No other binding, reducer, fixture assertion or deadline
was changed. The reviewed AST snapshot changes only the executable/call
signatures of the same two fixture-only modules, with every other field intact.

On a fresh owned disposable Paper with isolated state and loopback ports
29165/29175/29180, reran the actual D1 qualification CLI: all 14 selected
ID/class commands exited zero. These new real outputs and current source hashes
replace the conflicting current-source rows; this is not a hash-only refresh.
Both NBR04 capture commands then passed all three unchanged physical views.
Each class retained 15 actual normalized inputs. Stopped the owned Paper PID,
independently required all three TCP ports closed, and ran each exact saved
shell-quoted command from `/` under the absolute no-network guard: both returned
passed, 15 steps, zero divergence. Tapes were checked 0600 under an outside-Git
0700 directory and were not published. Adapter full test/jar via `demo/jdk.sh`
passed (BUILD SUCCESSFUL); doctor with probes passed 122 checks. Final-head
full driver/evals, independent review and hosted gates remain landing requirements.
No aggregate replay or every-story/world acceptance closure was performed.

## Adapter/main integration and renewed proof (2026-12-08)

Rebased onto `074224b`, retaining landed adapter SPI and village work without
changing this leaf's binding. Reran all 14 actual D1 CLI invocations on fresh
owned disposable Paper; every command exited zero. Both new NBR04 captures
passed the unchanged physical story and retained 15 inputs each. Stopped owned
Paper and independently required ports 29165/29175/29180 closed. Both exact saved
commands ran from `/` under the absolute no-network guard and returned passed,
15 steps, zero divergence. New private tapes remain 0600 outside Git under 0700.

The first integrated adapter run linked older-checkout Node dependencies and
failed the real paced-endpoint schema check; it is not counted as a pass.
Installed dependencies in the actual integrated checkout and reran the complete
adapter test/jar gate with JAVA_HOME via `demo/jdk.sh`: BUILD SUCCESSFUL.
Removed a union-merge duplicate worker note and compacted the leaf note to stay
within budget; doctor with probes and quiz passed 123 checks. Final integrated
full driver/evals, independent exact-head review and hosted checks remain
landing requirements. No aggregate or acceptance-checkbox changes.

## Voice-ingress main integration and renewed proof (2026-12-08)

Integrated main `aeb4ce3` after PR51 landed. Only D1 current-source evidence
conflicted; no binding, reducer, assertion or deadline changed. Reran the actual
D1 CLI on fresh owned disposable Paper: all 14 commands exited zero. Both new
NBR04 captures passed all three views and each retained 15 actual inputs. Stopped
the owned Paper PID and independently required ports 29165/29175/29180 closed.
Both exact saved commands ran from `/` under the absolute no-network guard:
passed, 15 steps each, zero divergence. Private tapes remain 0600 under an
outside-Git 0700 directory. Adapter full test/jar via `demo/jdk.sh` passed.
No aggregate replay or acceptance-checkbox changes. Full serial gates and renewed
independent exact-head review remain required before landing.

## Recovery sibling integration (2026-12-08)

Integrated main `2ca577f`, preserving PR33's product-recovery binding. Current
census is 27 executable: 20 mind, five script, two unsupported (US-OWN-17,
US-OWN-22), plus 48 manual deferrals. Only NBR04 is promoted by this PR.
Fresh actual D1 qualification and both NBR04 captures completed successfully
on owned disposable Paper. After shutdown and independent closed-port checks,
both exact saved replay commands ran from `/` under the absolute no-network
guard: passed, 15 steps each, zero divergence. Private tapes remain 0600 under
0700 outside Git. Final integrated full suites, independent exact-head review
and hosted required CI remain required before landing. No aggregate was run.

