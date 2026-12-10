# Negotiated pose qualification

At grounding source `e7e5e93ade99d8796e62d1814cc85519ef29da6e`, the owned loopback
Paper fixture passed all eight unique (game/Deck, break/come/pillar/nothing)
recorded-decision scenarios. `negotiated-shown-paper.log.gz` retains the actual
TAP and eight raw answer rows: independent owner chat, adapter evidence.shown,
receipt-labelled Sidecar projection, exact block/world effects and no-target
no-mutation control. No live model was called. This does not claim model accuracy
or browser visual acceptance. Tests did not regenerate recordings.

The installed and built plugin matched SHA256
`dc5c9143fac92abd221077f71693bc27f0463246d425f23cd82aabfd39d71a13`.
The native source is `d1ccf11c` (integrated unchanged in the grounding source).
Real Connector hello now opts into `owner_snapshot_v1`; fixing only the SDK's
separate hello had omitted pose from the actual game relay.

Latest focused Java source tests: 36 tests, zero failures/errors/skips, including
legacy flight projection, sequence-neutral suppression and mixed-version sockets.
Connector opt-in/plain-hello fallback: 2/2 actual loopback tests. Grounding doctor:
149 PASS after compacting notes; original text-policy baseline hashes unchanged.

Acceptance remains open: fresh complete six-story D1b qualification on each slice,
latest full suites, independent exact-head approval and hosted CI, then landing.
No prior-source capture or green check qualifies a later head.
