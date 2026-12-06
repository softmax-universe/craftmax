# Reference-fixture throughput budget

PROVISIONAL EVIDENCE ONLY. Measured on the disposable reference fixture with
scripted/recorded replies (zero model calls). These are not launch thresholds,
the host server staging measurements, production capacity, or completion of the build mind or
US-OWN-05's human willingness-to-wait requirement. David sets launch gates.

## Reproduce

From the repository root, on an owned disposable loopback fixture:

```sh
npm --prefix driver ci
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon test jar)
export CRAFTMAX_STATE="$PWD/.throughput-server"
export CRAFTMAX_FILL_AREA=true CRAFTMAX_CLEAR_AREA=true
demo/server.sh up
eval "$(demo/server.sh env)"
export CRAFTMAX_THROUGHPUT_DISPOSABLE=yes
node driver/bench/throughput.mjs
demo/server.sh down
```

The default command prints all 18 rows, writes `.throughput-latest.json`, and
compares every case with `results.json` within 10% wall time, with identical
units, action counts and loaded trips (`T-JOB-throughput`, docs/tests.md). A
refusal, short transfer, incomplete composite, wrong block/inventory, schema
violation, missing/duplicate baseline case or timing drift exits nonzero. Failed
and partial output is retained and cannot count as success. The committed
baseline is never overwritten by comparison. To collect a new candidate rather
than compare, explicitly use `--record --output <new-file.json>`; this refuses an
existing destination and does not authorize adopting the candidate as a gate.
`--job roof|pit|haul`, `--mode required|optional`, `--latency 0|50|150` select
subsets for diagnosis, not full-matrix acceptance.

Custom `CRAFTMAX_CONFIG` is rejected before acquiring connections: the shared
fixture must not redirect destructive operator setup to an unvalidated host.
Both the actual fixture host and adapter URL must be loopback. A second driver
replaces the first; run this alone. Server secrets stay in the local disposable
state, never in evidence. Stop the owned server before removing its state.

## What is measured

- Roof: exactly 200 distinct dirt cells at y81 (a 14×14 slab plus four cells),
  supported by an unchanged stone scaffold at y80. Its access anchor x6 and
  elevated stock chest x−6 are 12 blocks apart horizontally; the helper starts
  at the access anchor. Supply and return paths to the spread-out patches vary,
  so this is not a claim that every cell is 12 blocks from the chest. Four loaded
  acquisitions (64/64/64/8), identical 50 local patches/navigation in each mode;
  `mc.place` versus `mc.fill_area`. The elevated chest keeps material acquisition
  reachable without flying through the scaffold. This fits the existing 16×16
  claim without enlarging claims, speeding the adapter or changing flight rules.
- Pit: exactly 5×5×3 dirt cells, top down in 15 five-cell strips, preserving the
  stone floor and padded neighbours. `mc.dig {expectedBlock}` versus
  `mc.clear_area`; two unload trips (60/15), with the same safe navigation.
- Haul: exactly ten 64-item stacks between chests x−6/x6, 12 blocks apart,
  ten loaded deliveries. There is no optional haul capability, so both modes
  intentionally use the same 40 required actions. Neither `mc.give` nor a new
  invented composite is substituted.

Wall time starts before first action admission and ends at the last receipt. It
includes real flight, vanilla block hardness, one-stack fetching/unloading,
negotiated action pacing and network delay. Fixture setup, pre-positioning and
independent grading are outside the timed interval. RCON only arranges and
grades; no operator call supplies job execution or a fallback world read.
All job actions go through the real schema-checked connector and adapter. Both
modes use the same adapter settings/capabilities; the required mode sends no
optional action. Adapter speed, hardness, limits and block rules are unchanged.

FaultProxy delays application frames by RTT/2 in each direction: 0/25/75 ms each
way produces 0/50/150 ms added RTT, not that much per direction. Frames are not
dropped/retried, and control-frame liveness remains end to end. Action counts
exclude hello, setup and post-job grading queries. Trips mean loaded stock
acquisitions (roof) or loaded unload/delivery journeys (pit/haul), not every
navigation waypoint. Haul rates are items/minute, never blocks/minute.

Every case checks final blocks via independent owner packets and RCON predicates,
hand contents via wire/owner/RCON, source/destination counts via per-slot RCON and
actual owner-opened chest contents, and absence of loose drops. The reviewed
repeat additionally checks the full padded scene before and after (roof 816,
pit 245, haul 135 cells), including supports, air shell and floor; paired final
scene digests must agree. Evidence includes every action's args, times and
terminal receipt, never the authentication handshake or tokens. This is a
single-helper sequential benchmark, not a statistical p95 or a load/soak test.


## Initial measurement

Initial capture: source `da4b9b941c74117a7c9679a2dc6840ad2d830e8c`, 2026-12-05T04:37:15.222Z to 2026-12-05T04:53:28.017Z. `results.json` contains 18 verified cases and 1,734 timed action receipts. Initial target/stock grading preceded the review-expanded padded-scene repeat; both raw captures are retained separately.

| Job | Added RTT ms | Mode | Wall s | Actions | Loaded trips | Rate / min |
| --- | ---: | --- | ---: | ---: | ---: | ---: |
| roof (blocks) | 0 | required | 42.819 | 258 | 4 | 280.25 |
| roof (blocks) | 0 | optional | 44.612 | 108 | 4 | 268.98 |
| pit (blocks) | 0 | required | 65.834 | 96 | 2 | 68.35 |
| pit (blocks) | 0 | optional | 65.879 | 36 | 2 | 68.31 |
| haul (items) | 0 | required | 26.541 | 40 | 10 | 1446.81 |
| haul (items) | 0 | optional | 26.545 | 40 | 10 | 1446.62 |
| roof (blocks) | 50 | required | 56.117 | 258 | 4 | 213.84 |
| roof (blocks) | 50 | optional | 50.149 | 108 | 4 | 239.29 |
| pit (blocks) | 50 | required | 71.200 | 96 | 2 | 63.20 |
| pit (blocks) | 50 | optional | 67.689 | 36 | 2 | 66.48 |
| haul (items) | 50 | required | 28.545 | 40 | 10 | 1345.22 |
| haul (items) | 50 | optional | 28.548 | 40 | 10 | 1345.10 |
| roof (blocks) | 150 | required | 82.911 | 258 | 4 | 144.73 |
| roof (blocks) | 150 | optional | 60.829 | 108 | 4 | 197.28 |
| pit (blocks) | 150 | required | 80.743 | 96 | 2 | 55.73 |
| pit (blocks) | 150 | optional | 71.340 | 36 | 2 | 63.08 |
| haul (items) | 150 | required | 32.546 | 40 | 10 | 1179.86 |
| haul (items) | 150 | optional | 32.545 | 40 | 10 | 1179.91 |

At 150 ms added RTT, optional placement cuts roof wall time 26.63% (82.911→60.829s), with 258→108 actions and the same four loaded stock trips. Pit clearing cuts 11.65% (80.743→71.340s), with 96→36 actions and the same two unload trips. At 0 ms, the native roof path is slightly slower (44.612 versus 42.819s): fewer wire calls are not an unconditional speedup. Haul sends the same 40 actions in either mode and shows no optional benefit. These are individual paired observations, not general confidence bounds.

## Reviewed-source repeat

`CRAFTMAX_THROUGHPUT_DISPOSABLE=yes node driver/bench/throughput.mjs` exited 0: **18/18 verified, 18/18 within 10% of the committed baseline**, with 1,734 terminal done action receipts. `repeat.json` preserves the full output from source `00763bf56b60bd71ab1fdea3cb78cc675b18bf55`. Maximum wall-time drift was **1.083%**, maximum recomputed rate drift **1.072%**. All nine required/native pairs have equal independently checked padded-world digests (816 roof, 245 pit, 135 haul cells). No benchmark/test source changed after the repeat source commit; subsequent changes are evidence/closeout documentation.

`npm --prefix driver test`: 700 tests, 700 pass, zero failures/skips. Java XML: 410 tests, zero failures/errors/skips; final Gradle test command BUILD SUCCESSFUL (unchanged Java tests up to date). `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz`: PASS96 before final closeout. The original flight/schema/overlap probe failures were corrected without tuning adapter rules. Early review's custom-config safety and collateral-world-grading findings were repaired and exercised by this full repeat. Exact-final-head review/hosted CI and merge are still required before card settlement.

## Recommendation proposed for the contract owner (the host server)

Prefer optional `mc.fill_area` for high-latency bulk placement while preserving required single-step compatibility, and validate `mc.clear_area` on staging before treating it as a material speed optimization.

This sentence is internal and proposed, not delivered or inserted into the frozen
partner contract. The binding scope ruling for #36 permits this internal location
instead of `docs/integration.md`, and provisional measured numbers instead of a
worker-selected launch gate. Follow-up [#192](https://github.com/softmax-universe/craftmax/issues/192),
[idea](../../ideas/throughput-contract-recommendation.md), was recorded separately
in [PR#193](https://github.com/softmax-universe/craftmax/pull/193); it stays open for
the contract owner's decision. `integration.md` and `interface.md` are untouched.
