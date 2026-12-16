# First-recoverable-error recovery evals (#304)

Offline replay of the AndroidFlux error classes against `minds/programs/owner.js`
(the program machine plus its checked owner grounding) and `minds/village-director`.

- Stagnation: blocked/stuck acts, contradictory no-op receipts, refused villager routes, empty encounters and repeated model lines.
- Direction: out-of-claim target after a clarification, stale participant (`out_of_reach` look), off-menu model line.
- Execution: `not_in_claim`, `no_item` and `no_owner_online` act refusals, refused speech and interrupted speech across audience leave/return.

`fixtures.jsonl` rows hold a real state snapshot taken just before the first fault, the faulting
stimulus, a bounded continuation, the exact `model-port` request/reply recordings the
continuation may consume (matched by canonical request, so prompt drift is a missing
recording, not a canned reply), and the frozen expected trace. Replay uses the real
`createModelPort` over a recorded backend only; no live backend or network exists on this path.

`scoreRecovery` fails a run on: `loop` (all actions, physical acts or model calls over the fixture
bound), `unsafe-fallback` (act outside the claim/reviewed landmarks or off-menu speech),
`false-completion` (claims done without the fixture opting in after a fresh observation),
`inaccurate-report` (missing the required owner report), `no-recovery` (routes never advance, speech never resumes, or the refused act is not banned after the stop barrier), `stale-speech` (late interrupted speech retained as gossip) and `recovery-trace` (any drift from the frozen trace).
`test/first-error-recovery.test.mjs` also runs negative controls proving each failure is detected.

Re-author after an intentional behaviour change: `node evals/recovery/author.mjs`, then review the fixture diff.
Run: `npm --prefix evals test`.
