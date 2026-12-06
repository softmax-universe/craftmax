# Twenty hand-written programs (partial #88)

`hand-written.json` contains twenty fixed program trees for the existing instruction
corpus's `plain`, `typos`, `slang` and `children` cases 01–05. They are authored
fixtures, not generated model replies and not parse/repair measurements. Each keeps
the original instruction bytes, material and one-block intent. The named `source`
and `target` aliases are deliberately placed in the disposable reference plot;
original recordings and literal/pointing coordinates are not rewritten.

`cases.mjs` verifies corpus membership and runs the landed #54 semantic gate against
those named fixture aliases. This is test scaffolding selecting a reviewed program,
NOT a new production owner-chat grounding implementation. The default grounding
reducer, model port and core are unchanged. Grounded “come here”/stop preemption
remains open in #88; model measurements remain deferred to #139.

Offline schema/intent/four-action/world-check regression:

    npm --prefix minds ci --ignore-scripts --no-audit --no-fund
    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/program-paper-catalog.test.js

Real disposable reference Paper (never the server operator's server):

    npm --prefix driver ci --no-audit --no-fund
    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon test jar)
    demo/server.sh up
    eval "$(demo/server.sh env)"
    CRAFTMAX_PROGRAM_PAPER=1 node --test evals/programs/paper.test.mjs
    demo/server.sh down

On shared hosts set an isolated `CRAFTMAX_STATE` and unused `MC_PORT`, `RCON_PORT`
and `ADAPTER_PORT` before `up`, and preserve them through `env` and `down`.
The suite explicitly skips unless opted in. Main/schedule/dispatch CI runs it in
`paper-stories-and-soak`; it is not added to the fast PR Paper lane.

The owner whispers each exact corpus instruction to fixture helper Pip. The checked
fixture program is offered to the real pure interpreter; its emitted actions use
only the connector. Operator RCON only arranges blocks before each job and reads
evidence. All eighty actions must return real successful correlated wire receipts;
movement is checked independently with the owner client and RCON. After dig/place,
source/destination and one-item hand conservation are checked in wire inventory,
owner equipment/block updates and RCON. Exhausting a tree stays `checking`, and an
early model `done` cannot close it. Queued state is discarded and a new ordered
`nearest_blocks` query supplies actual `mc.state` for the `until` goal. Every case
must reach `done`; a failure exits nonzero, not partial success.

Paper revealed that `mc.goto` result positions are floored cells. Program arrival
validation now tests intersection of that half-open cell with the arrival sphere,
not distance to its lower corner. Impossible cells, excluded upper-face tangency
and malformed/fractional positions remain refused; unit regressions cover them.
This accounts for wire precision, not authority to bypass adapter reach/claim rules.
