# PR260 active D1b requalification

The assembled source was frozen at `47ba21d366baf9e80cdd4f9ccc41a0da213cef76`.
Main #266 changed `driver/src/creative-build-job.mjs` after the previous active
capture. `evals/test/d1b-product-evidence.test.mjs:151-169` explicitly requires
current-source execution, so only the active canonical six rows were refreshed.
Historical records were not recaptured or relabeled; the preceding active rows
remain available at `47ba21d3:docs/evidence/reply-filter/d1b-product-stories.jsonl`.

The adapter jar was built from that frozen source with Java 21. Six real Node22
CLI subprocesses ran serially on an owned disposable loopback Paper 1.21.8-60
fixture, with `CRAFTMAX_FILL_AREA=true` and dedicated ports 28665/28675/28680:

    node evals/stories/run.mjs --id US-OWN-05 --data-class minor
    node evals/stories/run.mjs --id US-OWN-05 --data-class adult
    node evals/stories/run.mjs --id US-OWN-07 --data-class minor
    node evals/stories/run.mjs --id US-OWN-07 --data-class adult
    node evals/stories/run.mjs --id US-OWN-20 --data-class minor
    node evals/stories/run.mjs --id US-OWN-20 --data-class adult

All six exited zero with empty stderr and passed `checkStoryExecution`.
`d1b-product-stories.jsonl` retains each actual stdout/stderr/exit and the complete
704-path source manifest selected by the acceptance test. The controller checked
the manifest unchanged before and after every invocation; no hash-only refresh.
The fixture was stopped after capture; all three owned ports were verified closed.
This is reference Paper product-story proof, not production or live-model proof.

## Current-main integration requalification

Main `a0fe86983c86c87ac0c3d6096f97179c8a1f1f1c` changed
`minds/reply-filter/owner.js` and `minds/reply-filter/rules.json` while PR260
checks ran. Its active six rows did not include the block-state changes, and the
PR's preceding rows did not include those new owner-grounding bytes. Both
original captures remain unchanged in their immutable Git commits (`a0fe8698`
and `68e5bf9face336b1199902408948218d0afe2944`); neither was relabeled.

The merged source was frozen at `25be80ca` and the adapter rebuilt with Java21.
The same six actual CLI commands above ran serially on an owned fresh loopback
Paper1.21.8-60 fixture with fill_area enabled and ports28665/28675/28680.
Every CLI exited zero with empty stderr and a passed selected story; the full
704-path source manifest was unchanged before and after each subprocess.
Only those six new actual rows replace the active canonical capture.
Subsequent integration of main `014ac326` changed no selected source path;
the focused D1b acceptance validates all source hashes against the final tree.
The fixture was stopped and all three owned ports verified closed. No historical
or backfill executions were recaptured; no stdout or source hashes were forged.

## Integration with main dc497dc7

The concrete current-source manifest assertion at
`evals/test/d1b-product-evidence.test.mjs:164` failed after integration with
main `dc497dc7a0421f75fd8b05d9b02163a2ea015072`. Neither branch's preceding
active rows qualify the combined source. Their original bytes remain in Git
at `543bde92` and `dc497dc7`; no historical record was recaptured or relabeled.

The selected production source was frozen at
`bc9b580919fb03256a702f1998015d047c78aec2`, and the adapter rebuilt with Java21.
All six CLI commands listed above actually executed serially on an owned
loopback Paper1.21.8-60 fixture with fill_area enabled and dedicated
ports28665/28675/28680. Each exited zero, with empty stderr, one passed story
and one passed summary. The complete 713-path selected source manifest was
unchanged before and after every subprocess. Only the six active canonical
rows were replaced with these real executions; no hash-only refresh.

Focused Java BlockWorld/BlockStates/SurvivalBreak tests and the Paper
block-state smoke passed. A separate owned creative-mode Paper fixture also
passed that smoke, including native furniture placement and unchanged stock.
Both fixtures were stopped; the three owned ports were verified closed.
These are reference product-story/native Paper proofs, not live-model or
production deployment evidence.

Main repair `04d07d79313faf227ffb81354170294966196641` changes evidence and
its historical assertion only, not any selected production-source bytes.
Integration retains its pre-connector-auth-and-presence historical capture and
assertion, and keeps the six actual combined block-state executions above as
the active canonical rows. The main repair's original active executions remain
unchanged in its immutable Git commit; neither execution set was relabeled or
recaptured for this evidence-only merge.

## Integration with main 62700dd

The exact-source acceptance failed on OwnerSnapshot.java after current-main
integration. The combined source was frozen at merge commit 0547269. The adapter
was rebuilt with Java21; focused BlockStates, BlockWorld and SurvivalBreak tests
and the native Paper block-state smoke passed. The six commands listed above
then ran as actual CLI subprocesses on an owned loopback Paper1.21.8-60 fixture
with fill_area enabled and ports28665/28675/28680. All six exited zero with empty
stderr and passed story summaries. The complete 713-path production manifest
was checked unchanged before and after every execution. These new actual rows
replace only the active capture; all historical captures and earlier actual
rows remain at their original immutable commits. No hash-only refresh, historical
recapture, inference export or live-model execution was performed.

## Strict pushed-observation compatibility correction

The corrected source was frozen at `1fc2b1e59d912150b69a0a94b358ccc3548afb5c`,
including main `73d1930`. Pushed `mc.state.near` and `scan` retain their strict
legacy shape; canonical block properties remain an explicit nearest-block query
result. The schema and generated-type correction changed selected source bytes,
and the exact-source assertion failed at `driver/src/protocol.d.ts`, requiring
one new active capture rather than relabeling old executions.

The adapter was rebuilt on Java21. Focused Java tests passed 18/18, native Paper
block-state smoke passed, focused schema and blocker-recording tests passed
478/478, and driver typecheck passed. The same six public CLI commands listed
above actually ran on this rebuilt disposable loopback Paper1.21.8-60 fixture,
with fill_area enabled and ports28665/28675/28680. Every execution exited zero
with empty stderr; the complete 713-path manifest was checked stable before and
after each invocation. Only the six active rows were replaced. Previous active
rows remain in immutable commit `a23d9f9ae9cc8b471dff7e71311a0e28fd31954b`;
all historical records are unchanged. No live inference or inference-key export.

## Mining query compatibility integration

Hosted `evals-unit` on `afdccceec8c6cdda7b61e9c0a704224c6ed6da3b`
failed the explicit current-source assertion at
`evals/test/d1b-product-evidence.test.mjs:172` on `minds/core/mine.js`.
The source was frozen at that commit and the adapter rebuilt with Java21.
Only the six active CLI commands listed above were executed again, serially
on owned loopback Paper1.21.8-60 with fill_area enabled and ports
28665/28675/28680. Each exited zero with empty stderr and a passed story
summary; the complete 713-path manifest was unchanged before and after each
subprocess. The active rows contain these actual outputs, not refreshed hashes
on previous outputs. All historical files remain untouched; the preceding active
rows remain in immutable commit `afdccce`.

Fresh focused Java tests, strict observation/consumer tests, driver acceptance,
driver typecheck and SDK production-package/type tests passed. The native
block-state smoke passed in separate survival and creative fixture launches;
survival stock was consumed and furniture stayed refused, while creative stock
was preserved and furniture placement succeeded. The fixture was stopped and
all three owned ports verified closed. This is reference Paper proof, not
production deployment or live-model proof. No inference key was exported.


## Integration with main 8ee18f31 (Command Deck native Coglet host)

Main advanced past the previous PR260 head and left it unmergeable. Conflicts were in
generated protocol declarations (regenerated from the merged spec with
`npm --prefix driver run gen:types` and `npm --prefix sdk/js run gen:declarations`),
the offline cogent fixture (kept the PR's session-scoped fencing, a superset of
main's hello fence), the send-site census snapshot for that fixture (refreshed by the
documented review script after reading the call-site diff), a duplicated import block
in `examples/cogent-e2e/demo.test.mjs`, and the D1b evidence files.

Main's active rows (captured at `81d3416a`, before block-state support) are retained
byte-for-byte as `d1b-81d3416a-product-stories.jsonl` and bound by the historical
test to that revision's complete manifest. They are not relabeled.

The adapter was rebuilt with Java 21 (`gradlew test jar`, all green) and six actual
`node evals/stories/run.mjs --id ID --data-class CLASS` CLIs ran serially on an owned
disposable loopback Paper 1.21.8-60 fixture (fill_area on, ports 28665/28675/28680)
through the repository's serial capture runner, which checks the complete 732-path
manifest before and after each subprocess. All six exited 0 with empty stderr and
passed `checkStoryExecution`; they replace only the active canonical rows. No
historical recapture, no hash-only refresh. The fixture is stopped after capture.

Main then advanced to `d589063b` (#353), which only replaced main's own active rows
(captured at `8ee18f31`, without block-state support) and added evidence docs; no
selected source path changed. Those rows are retained byte-for-byte as
`d1b-main-8ee18f31-product-stories.jsonl` under a historical-test row bound to
`8ee18f31`; PR260's six combined-source executions above stay the active rows, since
only they cover the merged source.
