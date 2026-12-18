# Offline Colympics parkour checkpoint grader

`scoreParkour(input)` is a pure, bounded evidence consumer. Run:

    node --test evals/colympics/parkour-score.test.mjs

This is a partial offline slice of #130, not a runnable event, Paper evidence,
recorded-reply qualification, a new act, a collector, or completion of that idea.
No live inference, packets, credentials, network, runner or catalog integration.

## Source and supported semantics

Read the original `softmax-universe/coworld-minecraft` definitions:
`game-pack/colympics.json` parkour brief; `server/plugins/colympics/src/main/java/
com/softmax/colympics/Course.java` lines 19–23, 34–44, 109–144, 232–249,
305–314; and `Match.java` lines 15, 65–72. For level L (1..3), the source
practice course has 3+L checkpoints at feet cells (3n,96,n%2), and a
1200-80L tick limit. A checkpoint requires grounded feet at the next cell.
The final checkpoint is the finish, not a separate invented finish region.
Timeout is checked before progress, so the deadline is exclusive.

Only `upstream-practice/no-restart/v1` is supported. Curated structures, shifted
geometry, purchased time, purchased restarts, teammate bridge/coins, axis rewards,
banking, full multi-stage matches and resets are not modeled. Unsupported valid
fixture semantics return `unsupported`, never a guessed parity score. The upstream
e2e teleports to checkpoints: that is not locomotion evidence and cannot pass here.

## Trust and immutable course

The caller must independently establish a trusted observer and bind its actual
actor, world incarnation, dimension, connection generation, run, course ID and
immutable course revision to the fixture. Every row must carry those exact IDs.
The revision must identify the whole immutable course, not just endpoint cells;
any geometry/world reset or connection change requires a different capture.
The grader rejects mismatches rather than filtering other actors out.
A source string or caller-authored JSON is NOT authentication. No shipped producer
is claimed. A collector that cannot attest continuous locomotion must emit null
motion, not infer traversal from position distance or successful endpoint replies.

## Required data shape

Top-level fields are exactly `version: "colympics-parkour/v1"`, `fixture`, and
`observations`. Fixture fields are exactly:

    semantics: "upstream-practice/no-restart/v1"
    actorId, worldId, dimension, connectionId, runId, courseId, courseRevision
    level: 1
    startTick: 100
    deadlineTick: 1220
    start: {x:0,y:96,z:0}
    checkpoints: [{x:3,y:96,z:1}, {x:6,y:96,z:0},
                  {x:9,y:96,z:1}, {x:12,y:96,z:0}]

Each observation has exactly the seven binding IDs above plus:

    source: "trusted-parkour-observer/v1"
    evidenceId: "read-100"
    tick: 100
    position: {x:0,y:96,z:0}
    onGround: true
    alive: true
    reset: false
    motion: null

Positions are integer feet block cells, not continuous coordinates. The first
row is at startTick/start. Each subsequent row is the next simulation tick and
has `motion: {fromEvidenceId:"read-100", kind:"locomotion", continuous:true}`
linking to the immediately previous evidence ID. The observer must attest the
whole interval contains ordinary locomotion with no teleport, respawn or
unobserved discontinuity; endpoints alone cannot establish this. Explicit
`teleport` and `discontinuity` kinds are negative evidence. Motion is null only
for the first row or when unmeasured. Position/onGround/alive/reset can also be
null for unmeasured channels. No model claims or extra fields are accepted.

Each next checkpoint needs an airborne observation since the previous landing.
Grounded dwelling does not advance twice. Skipping, reverse order and returning
to a previously landed checkpoint fail this strict single-attempt slice. This
is deliberately stricter than upstream's checkpoint counter, which ignores
out-of-order positions. It is not a replay of upstream reward accounting.

## Outcomes and limits

`pass` requires the full ordered chain before deadline with no missing evidence,
death/reset or non-locomotion interval. `witness` identifies the final landing.
`failure` reports explicit negative evidence, order violation or continuous
coverage through timeout. Missing channels/gaps/open capture give `unknown`,
never success; missing evidence takes precedence over a negative classification.
All supplied rows are validated, including suffixes after finish; negative or
missing suffix evidence conservatively invalidates a pass. `proof` is always
`offline`. Invalid data throws a static TypeError without echoing input.

Limits: 12,001 observations; 6 checkpoints; 1,200 fixture ticks; observations
within start..start+12,000; safe integer ticks; integer coordinates within
+/-30,000,000; 1..128-character binding/evidence IDs. Plain data records and
dense data arrays only. Duplicate checkpoint cells/evidence IDs, nonfinite
values, extra/getter properties and non-increasing ticks are rejected. No sorting
or coercion. The JS API caps structure, not transport bytes: callers must bound
serialized input before parsing. There is intentionally no file/network CLI.
