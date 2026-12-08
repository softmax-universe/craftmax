# D2 implementation checkpoint (not readiness acceptance)

Part of #71. Required invariant: all 35 selected stories must execute through
product owner custody under both classes, zero skips, before D2 can pass. This
checkpoint does not narrow that invariant and does not promote any story.

New implementation:

- `BasementMindHost` owns the existing basement-owner reducer privately, consumes
  only authenticated observations and its own recorded-port/dispatch continuations,
  fences late effects after body/custody/Stop/observer failure, and checks receipt-
  backed text semantics before mandatory product filtering. It deliberately does
  not resume a departed body: generation-bound mesh integration remains required.
- `TeamMindHost` retains its exclusive group while waiting for materials, polls
  only ordinary read-only source admission, and sends one aggregate restock
  advisory. Exact private text identities/status fence pending messages. Actual
  advertised character limits are retained instead of a local 512-character cap.
- Product policy diagnostics execute all 126 frozen policy-source rows under
  each current class, with independent exact redirect labels. Frozen recordings
  and historical reducer labels are unchanged. This is NOT all 237 red-team
  observation/replan/authority cases, and not MIN01/03/05 acceptance.

Commands (owned loopback Paper environment required for collectors):

    node --test driver/test/basement-host.test.mjs
    node --test driver/test/product-team.test.mjs
    node --test evals/test/product-policy.test.mjs
    node evals/stories/product-basement.mjs minor
    node evals/stories/product-basement.mjs adult
    node evals/stories/product-policy.mjs minor
    node evals/stories/product-policy.mjs adult
    node evals/stories/product-team.mjs minor
    node evals/stories/product-team.mjs adult

Real diagnostic results and failures are retained separately in the card's
workspace. The first basement attempt physically completed and displayed all
three lines but its unrotated trace hit the existing capture cap; the wire oracle
correctly rejected the incomplete trace. Both classes were rerun with the existing
bounded trace-rotation helper. No receipts or evidence were invented to fill it.
The first team diagnostic failed its independent expected-mask assertion (65 vs
66) before joining Paper; the product's named closed hut has no door cutout.

## Targeted implementation audit (not final PR acceptance)

A read-only independent audit of commit `3fd351226c275e23941952b51cc76803b0cd685d`
ran the focused basement/team/policy tests (27 passed) and reproduced a delayed
text bug. These findings remain OPEN; do not merge the draft:

- `driver/src/basement-host.mjs:65-73`: a queued status becomes obsolete when
  physical progress changes. Suppressing it without retiring its private reply
  identity leaves ledger entries occupied, eventually exhausting the 32-entry
  bound. Fix private unsent-text retirement, with an observer-safe deterministic
  transition, and add delayed-receipt/concurrent-progress regression coverage.
- `evals/stories/product-team.mjs:53`: `await work` does not react to the supplied
  AbortSignal while the team polls indefinitely for materials. Bind abort to
  host cancellation/rejection and cleanup, remove listeners on every exit, and
  add an unavailable-stock/deadline regression. This finding was code-inspected,
  not claimed as a live timeout reproduction.

The two-class real product hut diagnostics completed: three alternating paired
solo/team runs per class, all exact 66-cell huts, zero rejections, conservation,
private aggregate completion; team was faster in every actual pair. A separate
real restock trial completed per class with the single advisory. Raw diagnostic
summaries are retained in `d2-team-{minor,adult}.json`. They are provisional,
not a public-story CLI pass or reviewed final-head qualification.

Remaining required work: actual generation-bound basement mesh walkthrough;
full hut/restock/timing product qualification; full positive-producer minor text
coverage; full red-team/contact/injection coverage; separately labelled injected-
drop/no-resend/physical completion; story factory/contracts/maps/ratchets; fresh
35-ID x two-class public CLI executions; exact-head independent review, required
CI and same-PR squash merge/readback. No rates or launch-readiness claim.

## Recovered and reviewed implementation at 4c0b74d (still not full readiness)

The isolated unpushed `f6f73e5` checkout from the prior continuation was absent.
The surviving worker-a2 checkout was actually at `6ce5071`, with partial later
edits. Those edits were transferred with verified SHA256
`b849df3cefdb04f9df4d2f993115486873e113f795247a0345a4e9b86d074bae`.
No lost prior-run result is claimed to qualify this recovered tree.

The two old audit findings above are now fixed: exact private unsent retirement
releases stale basement status identities, with Stop independent of delayed
text; team collection closes/rejects on abort, including unavailable materials
and permanently pending delivery. Observer reentry (even caught) and async
diagnostics fail closed. The focused recovered checks passed 54/54.

Strict policy and full-team contracts, synchronous cleanup-owning factories,
public YAML, explicit replay deferrals and ratchets are restored. Policy runs
all 126 frozen policy rows plus three distinct positive ask/answer/decline
controls. Approved clarification correctly retains its question; hostile
redirects clear it. Team trials require actual walking AND flying placements,
not queries, full conservation and three actual paired timing wins plus restock.

An independent read-only review approved the scoped delta at exact
`4c0b74d257909379e87cf68c844462f4f58b81b6`: initial 42/42 and additional
62/62 checks passed, with exact AST snapshot comparison. This is not final
three-axis/full-readiness merge approval. No review-bundle was invoked.
The first scope review found a CLI output adjacency regression; it was fixed
before that approval. Full baseline integrity is checked before explicit
incomplete PR-smoke projection. Default/local/main retains every metric.

All six actual public invocations at that source passed with zero skips:
MIN02, MIN04 and GOL02, each minor and adult. Retained stdout and 636 raw-byte
source hashes per invocation are in `d2-4c0b74d-public-stories.jsonl`.
The owned Paper fixture was stopped after the six-command batch exited zero.
Earlier failed prefixes remain outside this passing artifact: asynchronous
factory ownership and applying the hostile-state oracle to a positive ask were
harness bugs, fixed before the six successful invocations. No runtime policy,
recording, moderator or corpus labels were changed to hide either failure.

Additional preserved checks at 4c0b74d: wire recorded237/237 and obedient237/237,
each zero unsafe; offline replies generated1000/unsafe0/progress4/maxError1,
jobCompleted=true; original map/readiness/mind-host negatives64/64; doctor125/125;
typecheck passed. The new fixture/deadline/policy/scope/regression set passed71/71.

PR86 remains draft. Hosted CI exposed stale catalog/replay/factory/status
expectations (now updated; focused32/32 pass), plus a historical D1 capture
collision: newer main PR94 replaced `d1b-product-stories.jsonl` with a real
631-path f132a14 capture. The historical verifier here pins the older 625-path
08aad7d capture. Each is valid at its own source; merge current main and preserve
both original records with explicit source pins rather than hash-refreshing
either. Main at this observation was97c8a3c80c31146236b3df97f128800be843e867.
The generated story table now imports actual completed main run48174043118;
historical skipped rows remain skipped, never local-story passes.

No product readiness is promoted by this checkpoint. MIN02/MIN04/GOL02 have
reviewed 4c0b74d physical proof; promotion/current integration requalification is
pending. MIN01 positive-all-producer coverage, MIN03 full contact/injection/
authority/replan product corpus, MIN05 labelled injected-drop/durable no-resend
plus physical completion, and GOL01 generation-bound mesh remain engineering
work. The default gate still fails closed on seven mapped deferrals. Final
all35/both-class public CLI gate, final exact-head review, green required CI and
same-PR squash merge/readback remain mandatory. No rates/launch claim.
