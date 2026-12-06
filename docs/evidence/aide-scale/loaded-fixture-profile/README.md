# Loaded reference-fixture CPU profile — not AIDE capacity

2026-12-05; diagnostic handoff for #43. No acceptance box is completed here.
Measured Craftmax `3c5e151c61fb38d612236eb4f2ea7622af945efb`, after partial
PR163 landed. The reference bridge, driver, PlayerOwner, adapter and dependencies
were unchanged. No AIDE backend, helper policy jobs, model or provider was run.

## Placement and command

Shared `hermes-worker-a4`; this card's cgroup allowed four CPU equivalents and
15,032,385,536 bytes memory. Other cards were active on the host. This is NOT the
isolated 16-physical-core instance required for the remaining capacity proof.
[Host receipt](host.json): Node22.23.5, Paper1.21.8, Paper Xmx5G,
Node old-space limit7168MiB, 10,000us V8 profiling interval. The process also uses
external memory, so its old-space limit is not a total-memory bound.

`npm --prefix driver ci; npm --prefix evals ci`; pinned JDK21;
`(cd adapter && ./gradlew --no-daemon test jar)` preceded the diagnostic.
The operator Java wrapper called the resolved real JDK binary with the original
arguments followed by `--max-players 400`. Server rules/view/simulation distances
and all client physics/settings were left unchanged. Disposable loopback ports
29665/29675/29680 and an explicitly owned state path were used.

From the repository root (create the Java wrapper as above; never print server env):

```sh
export CRAFTMAX_STATE="$PWD/.profile300/world" MC_PORT=29665 RCON_PORT=29675 ADAPTER_PORT=29680
export JAVA=/absolute/operator-java-wrapper PAPER_XMX=5G
# State contains local fixture credentials: NEVER stage it.
demo/server.sh up
eval "$(demo/server.sh env)"
AIDE_SCALE_DISPOSABLE_WORLD=yes node --max-old-space-size=7168 \
  --cpu-prof --cpu-prof-interval=10000 --cpu-prof-dir=.profile300 \
  --cpu-prof-name=fixture.cpuprofile \
  docs/evidence/aide-scale/loaded-fixture-profile/profile.mjs .profile300/result.json 300
# Preserve the nonzero result, then ALWAYS stop the owned server.
demo/server.sh down
python3 docs/evidence/aide-scale/loaded-fixture-profile/analyze.py \
  .profile300/fixture.cpuprofile .profile300/profile-summary.json
```

The measured profiler originally lived at `.profile300/profile.mjs`. Its SHA256
was `6d31f75a664b6c1e8570b0863ae85c074b17c53e249313f69f5c867402f5995e`.
The included executable differs only in relative import paths; that equality was
checked programmatically. It wraps existing async methods without replacing
results, and records per-operation timings plus 10s CPU/memory/event-loop samples.
Setup retains the existing1,200,000ms bound; preparations would retain30,000ms,
width8 and200ms offers. They were never reached in this run. Teardown is30,000ms.
A separate process guarded shared-slot memory at13GiB (a safety stop, not a
performance gate); it never fired. No operator signal or rental was used.

## Result and custody

Process exit1: `Error: setup exceeded 1200000ms diagnostic deadline`.
Setup lasted1,200,168.618ms. 204 actual owners logged on;203 complete owner/body
mappings were retained. Zero owner instructions and zero AIDE jobs were run.
The deadline stopped the fixture and its sockets; the owned Paper server was
subsequently stopped. Both this world and the later smoke world were stopped.

Files retain the original failed data, not a repaired success:

- [Raw snapshot](result.json.gz), uncompressed SHA256
  `67b125fb4ebe4a3ba4e09f93d5e143cac7b1e20b310212c1cae3ac6d085fb610`.
- [Append-only operation journal](operations.jsonl.gz),1750 rows. The raw snapshot
  has1748 rows: cancellation's late RCON rejection and outer `fixture.open`
  rejection arrived after the snapshot write, but are preserved in this journal.
  Do not claim the snapshot includes those final two operations or that this
  diagnostic is a complete scale recording. The late command reports the closed
  RCON socket; the final open row spans1,200,448.676ms.
- [Periodic samples](samples.jsonl.gz); [original V8 CPU profile](fixture.cpuprofile.gz);
  [recomputed profile summary](profile-summary.json.gz); [Paper log](paper.log.gz).
  Compressed files were checked against both local fixture secrets before inclusion;
  neither value occurs. The world/config/credentials are not included.

Peak sampled Node RSS6,287,843,328 bytes; external4,284,710,176 bytes;
heap-used1,448,120,704 bytes. External memory's specific allocation source is NOT
proved by this CPU profile. Maximum sampled event-loop delay2,334.130ms.
Frame counting attached only after the first10s: afterward665 `mc.state`,186
`body.appeared` and117 responses were counted. These are not whole-run totals.
This does not support a state-flood diagnosis. Paper retained27 tick-lag warnings;
a separate live `tps` read during setup reported13.27/17.7/19.17 for1m/5m/15m.
That single read is not a time series or proof of a causal direction.

## What the CPU profile establishes

117,824 samples/time deltas span1,231,276.513ms, including startup and the tail
after the final fixture report. Percentages below are time-delta-weighted V8
sampled time, INCLUDING idle/GC; they are not whole-system CPU utilization.
Inclusive stacks overlap and must not be summed.

- Mineflayer `doPhysics`:49.204% inclusive; `tickPhysics`:48.713% inclusive.
- `prismarine-physics` `PlayerState`:27.382% inclusive.
- `minecraft-data` `Version`:19.177% self.236,123ms of its sampled self time is
  on `Version <- toMajor <- minecraft-data export <- PlayerState <- tickPhysics`.
- Garbage collector:11.243% self; idle:6.505% self.
- `onStreamRead`:27.518% inclusive, covering multiple packet-processing stacks;
  this is not a measured chunk-only percentage.

Installed versions were Mineflayer4.39.0, prismarine-physics1.11.1,
minecraft-data3.119.0. `prismarine-physics/index.js:805` calls
`require('minecraft-data')(bot.version)` for every PlayerState construction.
`minecraft-data/index.js:59` calls `toMajor` before its cache check; `toMajor`
constructs `Version`, whose constructor iterates the version index. The captured
stack directly identifies repeated version construction on the physics path;
no dependency patch or upstream tuning was attempted.

These observations establish substantial actual-owner-client CPU work before
AIDE jobs start. They do NOT establish that this is the sole cause of the earlier
isolated300 preparation failure, that Wasm fixes it, or that any new fixture
architecture passes. Profiling overhead, shared placement, server load and the
smaller CPU quota prevent capacity extrapolation. Do not disable owner physics,
replace clients or lower observation rigor just to obtain a passing number.

## Reproducer smoke and remaining work

The relocated executable was actually run on a second fresh disposable Paper
world with count2: exit0,2 complete mappings,2 real owner-chat instructions,
31 timed operations, raw-snapshot wall11,750.607ms (console end11,750.826ms). [Raw smoke](relocated-smoke.json.gz).
This checks the diagnostic's imports, deadline plumbing and reset/chat path,
not AIDE, five-action jobs or a three-view capacity audit.

Recommend Repo Manager split the existing multi-PR milestone into one-PR leaves:
benchmark-only client-fixture scalability repair with fresh audited real smoke;
then an isolated complete100/300 AIDE/reference measurement; then final
idea/design/launch closeout. Keep actual clients, owner/body bijection, client
observations, original due/queue timing, action receipts and failure custody.
Process-sharded owner simulation is a candidate to investigate, NOT an adopted
or proven implementation here. Dependency fixes are separate scope.

Both remaining acceptance boxes in `docs/ideas/aide-scale-check.md` stay open.
The300-helper/16-physical-core/p99<250ms bar remains an UNAPPROVED STAND-IN;
David owns the real gate. Prior backend/100-case evidence is unchanged. No full
capacity or launch PASS/FAIL, no `Closes #43`, and no launch-row completion.
