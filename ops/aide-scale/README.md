# AIDE backend scale fixture (Part of #43)

The [bounded isolated100/300 run](../../docs/evidence/aide-scale/reference-bounded-failure.md)
completed100 but hit its30s preparation deadline at300 after all300 owners/bodies
were mapped. The original failed raw file is retained and rejected by the success
auditor. This is not the missing complete300 capacity verdict.

The 100/300/1,000 population evidence still uses the recorded adapter. The
benchmark-only reference bridge now has a combined real AIDE + real Paper
2-helper, 2-round smoke; that is plumbing proof, not the missing scale result.

## Reference bridge smoke and next capacity run

Install both `driver` and `evals` dependencies, build the unmodified adapter jar,
and start `demo/server.sh up` with a unique `CRAFTMAX_STATE` and free MC/RCON/
adapter ports (never use or stop a sibling's world). Load its environment with
`eval "$(demo/server.sh env)"`. The explicit destructive-world opt-in is required:

```sh
AIDE_SCALE_DISPOSABLE_WORLD=yes node ops/aide-scale/run.mjs \
  --adapter=reference --harness=../aide-harness --populations=2 \
  --rounds=2 --period-ms=20000 --out=reference-smoke.json
node ops/aide-scale/verify-reference.mjs reference-smoke.json
# Live CI bridge test (without private AIDE); combined backend test also enabled locally:
AIDE_SCALE_DISPOSABLE_WORLD=yes CRAFTMAX_REAL_REFERENCE_BRIDGE=1 \
  AIDE_SCALE_REFERENCE=1 AIDE_SCALE_HARNESS=../aide-harness \
  node --test ops/aide-scale/*.test.mjs
```

For the preserved pre-pointing smoke only, pass its original wire revision as the
auditor's second argument: `a9a1f31bda61bcf9602aeae132365c38727b76b2`.
`historical-heard-schema.json` preserves that revision's exact event, definitions
and notification schemas; historical mode also requires the recorded jar hash.
It reports the revision and never fills in missing observations. Current is the
default; live Connector validation and new-recording audits remain strict.

`reference.mjs` creates one actual PlayerOwner Minecraft client and one claimed
reference body per logical helper. It uses the existing driver Connector, actual
owner `say` → `mc.heard`, actual goto/dig/place/private reply, independent client
block observations, empty-hand query and operator action-log reconciliation.
`replay` validates the authored action sequence only; its fake outcomes are never
returned in reference mode. A bijective body mapping and 20-block plot grid map
logical coordinates to world coordinates (y +14); raw actual replies are retained
and reversibly translated back for the unchanged pure reducer.

The scale bridge's owners are stationary observers: it explicitly passes Mineflayer
`physicsEnabled:false` and client `viewDistance:2`. The two-chunk requested radius
contains every local plot block/helper; server view/simulation distances are unchanged.
This skips client locomotion/PlayerState simulation (and
its per-tick minecraft-data Version construction), not the physics plugin or
network/observation plugins. Teleport acknowledgement and periodic position
packets remain enabled; chunks within the requested view, entities, block changes
and chat are received normally. There is no synthetic world view or chunk pruning.
Normal `joinOwner` callers still default to physics on and view distance `far`.
`walkTo` rejects
an explicitly physics-disabled owner rather than claiming movement. The scale
bridge asserts the option took effect (rerun `npm --prefix evals ci` after driver
changes because evals installs a copy of the local driver package), and refuses
setup completion if any owner disconnected. Do not use this mode for workloads
that move owners or measure owner locomotion. Helper movement/physics is unchanged.
See [fixture-only before/after profiles](../../docs/evidence/aide-scale/stationary-fixture-profile/README.md);
these do not settle the outstanding real AIDE 100/300 audit. Cleanup uses at most
eight independent owner sockets concurrently, retaining per-owner dismiss-before-
logoff ordering and the same global 30s deadline. Cancellation still fences helper
actions before cleanup and always ends all sockets in `finally`.

Every round resets the two blocks and sends a preparatory real `mc.goto` before
owner chat. The plot has floor y76, support blocks y77 and work blocks y78; the
owner starts y77 and helper y78 on integer z=1. This deliberately simple,
repeatable scene avoids driving a radius-1 goto into a solid block, and avoids
diagonal integer-position rounding at the arrival boundary. It is not general
navigation or continuous-world job proof. Reset/owner delay stays in scheduled
end-to-end latency, and the raw reset response is audited. No server rules or
reducer predictions are changed to make jobs succeed.

For the remaining capacity run use an isolated named/priced host, working bwrap,
`--populations=100,300 --rounds=3 --period-ms=60000`, and a Paper player admission
limit >=300. The pinned Paper CLI supports `--max-players 400` (verified via
`--help`); append this through an operator-owned JAVA wrapper when invoking
`demo/server.sh up`, not an adapter change. Run Paper and benchmark in the same
dedicated accounting cgroup, and record active unrelated slots. The smoke used a
shared worker/card cgroup and is NOT a substitute for this run. No cost or
capacity verdict is emitted by `verify-reference.mjs`.

Scene preparation is now pipelined (`--preparations=8` default), independently
bounded from total reservations (`--concurrency=32`, including preparing bodies
through final completion). Per-body ownership is reserved before reset/chat;
overlapping rounds fail before side effects. Original due timestamps survive
both queues. Keep fixture queue time separate from AIDE routing/start costs; a
slow bridge is not evidence that another runtime removes that bottleneck.

`--setup-ms=1200000` bounds serial owner/body setup and final three-view verification;
`--preparation-ms=30000` bounds each reset/chat; `--teardown-ms=30000` bounds cleanup.
These are fixture safety budgets, not capacity gates. Retain them in reproduction
commands and allow them inside the guest/service lifetime. Named `stages` preserve
start/end/duration/status on success and failure. Timeouts fence subsequent
mutation boundaries and final cleanup closes sockets; SIGTERM/SIGINT retain an
explicit `operatorStop`. Synchronous Node work is not preemptible. Failed evidence
never passes the success auditor. See [bounded-admission evidence](../../docs/evidence/aide-scale/bounded-admission.md)
for real concurrent and repeated-round smokes, plus deliberate setup-timeout custody.

New recordings retain every action-arrival and result-send timestamp. The existing
`stepEndToEndMs` includes physical adapter wait, e.g. bare-hand stone's ~11.25 s
break. `runtimeStepMs` separately subtracts that wait, but its first interval still
includes admission, scene reset, owner chat, backend routing and sandbox startup.
Do not silently change the proposed step bar to a different metric when deciding
the full design verdict. Neither smoke latency nor a known physical break delay
by itself settles the proposed 300-helper/16-core stand-in.

The committed smoke auditor replays the real normalized outcomes through the
pure reducer, checks exact helper/round/action/exit counts, rejects padding or
schedule/timestamp forgery and reconciles CPU/memory with sampled counters.
The full backend evidence auditor remains `verify.mjs`; no historical raw data
or previous backend-only capacity verdict was changed.

This measures the current, unmodified `aide-harness` backend, not a fake runtime.
It is not the production connector/shim, a Minecraft load test, a model benchmark,
or a launch approval. All sizes currently use a recorded wire-level adapter.
The 100/300 reference-adapter runs remain outstanding; only the largest size was
allowed to substitute a fake in the idea's proposed design.

## Reproduce

Linux, Node 22.23.5, git, bubblewrap 0.9.0; unprivileged user/PID namespaces must
work. Use a disposable machine with no credentials or unrelated workloads. The
canonical AIDE sandbox mounts the root filesystem read-only; this benchmark does
not add a broader host-secret isolation guarantee than upstream AIDE has.

```sh
# Keep both repositories private. Authenticate git through the token broker.
git clone https://github.com/softmax-universe/aide-harness.git ../aide-harness
git -C ../aide-harness checkout c0e0b2830e883209122df6639c81f1424459fea2
npm --prefix ../aide-harness ci --ignore-scripts --no-audit --no-fund
# AIDE's fixed image mount is required; empty is enough because Pi is not run.
sudo mkdir -p /opt/node-compile-cache
bwrap --ro-bind / / --proc /proc --dev /dev /bin/true
AIDE_SCALE_HARNESS=../aide-harness node --test ops/aide-scale/contract.test.mjs ops/aide-scale/backend.test.mjs
mkdir -p "$PWD/.scale-tmp"
# A dedicated system service gives whole-tree CPU/memory accounting, with no slot quota.
sudo systemd-run --unit=craftmax-aide-scale --uid="$(id -un)" \
  --property=CPUAccounting=yes --property=MemoryAccounting=yes \
  --property=RuntimeMaxSec=1500 --working-directory="$PWD" \
  --setenv=HOME="$HOME" --setenv=PATH="$PATH" --setenv=TMPDIR="$PWD/.scale-tmp" \
  "$(command -v node)" ops/aide-scale/run.mjs --harness=../aide-harness \
  --populations=100,300,1000 --rounds=3 --period-ms=60000 \
  --instance-type=c7i.8xlarge-SMT-off --hourly-usd=1.428 --out="$PWD/aide-scale-result.json"
journalctl -u craftmax-aide-scale -f
node ops/aide-scale/verify.mjs aide-scale-result.json
```

A c7i.8xlarge normally has 32 vCPUs. The measured host was explicitly launched
with `CoreCount=16,ThreadsPerCore=1`: 16 physical cores and 16 available logical
CPUs. The EC2 price remains that of the full c7i.8xlarge. Do not label a normal
16-vCPU/8-core instance a 16-core result. The proposed 300 helpers / 16 cores /
step p99 <250 ms bar is a STAND-IN, not David's approved launch gate.

Without a pinned harness, CI runs contract/recorded-evidence checks and explicitly
skips the two full-backend tests. With `AIDE_SCALE_HARNESS`, the latter boot the
real backend twice: a successful two-helper/two-round run and a SIGKILL during
final drain that must produce failed evidence. CI does not rent machines or run
the capacity workload. Fast check: `node --test ops/aide-scale/*.test.mjs`.

## Actual path and workload

1. A private scratch copy of the pinned harness changes only `agents.json`: one
   supported custom, idle setup-agent program, no wakes or model calls. Server,
   common sandbox code and locked dependencies are unchanged. A published Git
   workspace and one documented `policies` row are preprovisioned before startup;
   policy registration/publishing is excluded from timing.
2. The real shared `FakeOwner.say` emits `mc.heard`. Its instruction has a constant,
   authored grounding result (`jobFor`); there is no natural-language parser or
   provider/model choice. One complete move-block instruction/helper/minute, three
   uncompressed minutes/population, uniformly staggered. First sweep includes cold
   per-helper memory creation; later sweeps reuse it. No soak or burst claim.
3. Loopback relay fixture → actual server `surface.event` handler → canonical
   `bwrap ... sandbox(...)` → executable policy → actual `minds/core/step`.
4. Each job starts a fresh sandboxed Node policy, hosting one logical helper's
   memory. This is AIDE's supported on-event policy mode, not 1,000 resident Pi
   processes or one workspace per player. The fixture caps in-flight jobs at 32;
   queue delay is retained. The backend has no new limiter or runtime tuning.
5. Five emitted actions (goto/dig/goto/place/owner reply) pass authenticated
   `/policy` calls, real AIDE `surface.act` requests and authored `replies.json`
   results. The relay checks body, action order, arguments and correlations. The
   reducer receives six events per job; state is atomically renamed before actions.
   This simple host is not the bounded/durable production memory/outbox module.
6. Completion is a separate fixture envelope, never the early AIDE event ack.
   Every final memory's job IDs and every policy's exit code are checked. Failed,
   missing, duplicate and timed-out work cannot be silently excluded. The policy
   also asserts that bootstrap and backend SQLite files are hidden by the actual
   sandbox. Backend/process death and non-finite timing invalidate success.

The fake adapter simulates no physics, claims, moderation, reach, break time or
server contention. It acknowledges all authored actions immediately. There is no
model call on this happy path; the fake grounding cost is included, model
inference/network/structured-output processing is not. The stock Docker hosting
relay and its contract validator are not used. This does not certify the host server wire
conformance or production helper throughput.

## Metric meanings

- `stepEndToEndMs`: scheduled instruction → first action, then each recorded result
  → next action/completion. First step includes admission queue, backend routing,
  sandbox and Node start. Six samples/job. Not just the reducer's microsecond CPU.
- `endToEndMs`: entire six-event job, including queue/start, filesystem writes and
  five AIDE action round trips. `startMs`: send → first policy instruction.
  `reducerMs` is separately timed pure synchronous work only. Percentiles use
  nearest rank; all requested jobs are counted.
- Cgroup CPU includes fixture, backend, bwrap, Node policy children and kernel
  work. Fixture CPU is separately reported; this conservatively attributes the
  whole group to the workload. `backendWaitedCpuMs` is diagnostic only: bwrap
  descendants are not reliably charged to the backend's wait counters.
- Memory: 200 ms sampled cgroup memory (kernel charge, including fixture and
  cached files); and summed process-tree RSS (double-counts shared pages, not PSS).
  Sampling can miss brief peaks. Populations run sequentially in one service;
  later cases include retained raw evidence/prior helper files. Per-helper RSS
  divides that inclusive peak by logical population; it is not a resident mind's
  intrinsic allocation. Raw per-policy `resourceUsage.maxRSS` is retained too.
- `hourlyUsd/helpers` is provisioned EC2 compute cost/helper-hour at this workload,
  excluding model, Paper, storage, network, discounts and operational overhead.
  It is not an invoice or a complete launch cost model. Pricing provenance and
  teardown receipt live beside committed evidence.

Raw JSON preserves every job's five action/result receipts, timestamps, step
samples, process samples, exact source hashes and CPU topology. `verify.mjs`
recomputes counts, identity coverage and percentiles; it is an audit of historical
evidence, not a rerun against today's code. Keep failed output and backend logs
for diagnosis; only a complete verified run can support a performance claim.

The current recording retains job timestamps but not the five independent action
receipt timestamps. Its step split is collector-attested; the auditor conservatively
uses timestamp-derived whole-job p99 as an upper bound for the proposed step bar.
It reconciles queue/start/job durations with timestamps and resource totals with
finite, monotonic cgroup samples. Preserve action timestamps in the next recording
before claiming independently reconstructed per-step latency.
