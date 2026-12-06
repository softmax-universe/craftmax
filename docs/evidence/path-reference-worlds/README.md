# Path reference worlds — actual execution evidence

Runtime/fixtures: `3c09c66b7e291068d41a4dd5aa61fbbaec271353`, incorporating
main `f410ef6edea9145a06d7333ded11b67272d48174` and the landed golem #37.
The implementation and saved worlds were committed and clean before this run.
Later evidence/docs/unit-assertion additions do not change the runtime or fixtures.

## Acceptance box 1: regenerate and match every reference

    node driver/bench/paths.mjs --check

    bridge-gap: 6 steps, cost 7, dig=false, place=true MATCH
    claim-edge: 3 steps, cost 3, dig=false, place=false MATCH
    door: 8 steps, cost 8, dig=false, place=false MATCH
    flat: 8 steps, cost 8, dig=false, place=false MATCH
    ladder: 7 steps, cost 8, dig=false, place=false MATCH
    lava-edge: 8 steps, cost 8, dig=false, place=false MATCH
    pit: 8 steps, cost 11, dig=false, place=false MATCH
    stairs: 8 steps, cost 10, dig=false, place=false MATCH
    wall: 8 steps, cost 14.5, dig=true, place=false MATCH
    water: 8 steps, cost 10.485281374238571, dig=false, place=false MATCH
    PASS 10/10 reference paths; all replayed under the pinned movement policy

Also executed with `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs`:
same ten matches. Candidate comparison:

    node driver/bench/paths.mjs --compare flat driver/bench/references/flat.json

Actual output: candidateCost=8, referenceCost=8, costRatio=1, steps=8. Costs are
pinned player movement-graph weights; not seconds, money or golem-optimal costs.

## Acceptance box 2: golem actually arrives in at least eight worlds

Owned disposable Paper: ports 34665/34675/34680, isolated state, Temurin21,
Paper1.21.8 build60 and unchanged reference adapter. Commands from repo root:

    export JAVA_HOME="$(demo/jdk.sh home)" JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=2
    export CRAFTMAX_STATE="$PWD/../path-server" MC_PORT=34665 RCON_PORT=34675 ADAPTER_PORT=34680 PAPER_XMX=1G
    demo/server.sh up
    eval "$(demo/server.sh env)"
    CRAFTMAX_PATH_DISPOSABLE=yes CRAFTMAX_PATH_REPORT="$PWD/../golem-recorded.json" node --test driver/bench/golem.test.mjs

`golem.tap` is the real output: 10 tests, 10 pass, 0 fail/cancel/skip;
`GOLEM 8/10 reached; misses: ladder, wall`. `golem.json` contains ten unique rows,
saved-world hashes, validated terminal receipts, prelude receipts and independent
RCON/owner-client positions. The fixed evidence unit check checks exact catalog,
current hashes, computed reached count, goals, wire/server/owner agreement, claim
refusal and all bridge prelude receipts; it is not a substitute for the live test.

Actual final positions (x,y,z): bridge-gap/door/flat/lava-edge/pit/water =
(3.5,78,0.5); stairs=(3.5,80,0.5); claim-edge=(6.5,78,0.5). All eight have
`done/arrived`, within the requested radius1 of the integer goal. Claim-edge's
foreign dig returns `not_in_claim`, with its stone unchanged in RCON/owner views.
Bridge takes8, places3 through ordinary protected calls, and retains5 cobblestone.

Misses are actual 12-second `timed_out/deadline` results, not skipped worlds:

- ladder: (-1.5,78,0.5), below the elevated goal; no climb primitive for this wide body.
- wall: (-3.5,78,0.5), before the dirt wall; goto does not silently dig a tunnel.

The water case has a dry detour, door states are saved open, pit has an explicit
saved ramp, and bridge has a declared ordinary-action prelude. These are bounded
reference comparisons, not swimming/closed-door/autonomous-terrain capabilities.

## Failed attempt retained

`first-attempt.tap` preserves the initial failure output with trailing whitespace
normalized for Git hygiene (failure messages/counts unchanged): bridge placement from
start x=-4 was `out_of_reach`; seven actual arrivals and two timed-out misses,
with the bridge missing from the partial report. No adapter gate was weakened.
The bridge saved start was corrected to x=-2 so all three normal placements are
within existing reach. The two subsequent complete runs each reached8/10; the
committed final run additionally checks claim-edge refusal and wire position
agreement. Neither the first failed run nor its partial count is a pass.

## Other required checks

- `npm --prefix driver test`: full-driver output/count is recorded in the PR body.
- `(cd adapter && ./gradlew --no-daemon test)`: BUILD SUCCESSFUL in8s (up-to-date),
  after a fresh successful2m18s `--max-workers=2 test jar`; JUnit XML440 tests,
  failures0/errors0/skipped0. `coreHasNoBukkit` passes; adapter source unchanged.
- `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz`:
  PASS96 checks.
- Exact-head independent review and hosted demo CI are recorded in the PR body.

All execution is local disposable reference behavior; no partner adapter, the host server
pathfinding, external model, production readiness or production delivery claim is made.
