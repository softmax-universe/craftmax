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

Remaining required work: actual generation-bound basement mesh walkthrough;
full hut/restock/timing product qualification; full positive-producer minor text
coverage; full red-team/contact/injection coverage; separately labelled injected-
drop/no-resend/physical completion; story factory/contracts/maps/ratchets; fresh
35-ID x two-class public CLI executions; exact-head independent review, required
CI and same-PR squash merge/readback. No rates or launch-readiness claim.
