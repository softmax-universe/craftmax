# Tests we expect to pass

Dec 4, 2026 · None of these exists yet; each is built by the idea or spec named beside it

This is the full list of checks that must pass before real players get helpers. [stories.md](stories.md) says what people should be able to do; this says how each claim is checked. The launch gates in [launch.md](launch.md) are measured by the load and server-staging groups at the end.

## Rules for every test

- **Three views.** A check on the world passes only when the wire log, the owner's client and the server (RCON) agree. The adapter saying `done` is not enough.
- **No model needed.** Anything that calls a model runs in CI against recorded replies ([model-port](ideas/model-port.md)). Safety checks must also pass with a fake model that obeys any instruction it sees, which proves the limit is in code.
- **Deterministic.** A test that passes 19 times in 20 is failing. Time and randomness are inputs.
- **Item conservation and zero out-of-claim changes** are asserted in every job test, whatever else it checks.
- **One command (target, not yet complete).** The #70 gate implements `scripts/check.sh fast` for offline numeric scores and `scripts/check.sh full` for those scores plus fresh saved jobs/stories. Schema/unit/conformance/fault/replay/boundary checks remain separate workflow lanes; the proposed all-tests <5min/<30min commands remain open; required PR physical gating now prevents measured Paper-score drops ([regression-gate](ideas/regression-gate.md)).
- **A new operation, rule, skill or story adds its test in the same PR.**

Commands are written `… --suite x` for `npm --prefix driver run conformance -- --suite x`.


## Boundary and static (run on every PR, no server)

| Test | Passes when | Command | Built by |
| --- | --- | --- | --- |
| `T-BOUNDARY-doctor` | Loop hygiene and the partner-boundary probe pass: no internal runtime name in integration.md or interface.md. | `repopt doctor --run-probes` | [reference demo](demo/README.md) |
| `T-BOUNDARY-core-imports` | `adapter/.../core/` has no `org.bukkit` or `io.papermc` import. | `scripts/check.sh boundary` | [reference demo](demo/README.md) |
| `T-BOUNDARY-secrets` | No token in any log, image layer or wire log. | `scripts/check.sh secrets IMAGE.tar` (Docker-save archive; without it only socket/scanner regressions run) | [connector-security-adr](ideas/connector-security-adr.md) |
| `T-SCHEMA-fixtures` | Every valid example is accepted and every invalid one refused, by both the Node and the Java validator. | `npm --prefix driver test`; `(cd adapter && ./gradlew test)` | [reference demo](demo/README.md) |
| `T-SCHEMA-names` | Implemented operations in `spec/` are a subset of interface.md's table; their act names exist in coworld-minecraft's `schema.js`, with only `mc.reply` exempt as server-only, moderated owner chat; no operation names currency. | `npm --prefix driver test` | [align-wire-names](ideas/align-wire-names.md) |
| `T-ADAPTER-core` | Sessions, tasks, rules and the action log pass against a fake world. | `(cd adapter && ./gradlew test)` | [reference demo](demo/README.md) |
| `T-MIND-pure` | 1,000 recorded steps replay to identical outputs; lint finds no clock, random, network, file or timer use under `minds/`. | `npm --prefix minds test` | [mind-pure-step-loop](ideas/mind-pure-step-loop.md) |
| `T-MIND-modelport` | The whole mind test run passes with networking disabled and gives byte-identical wire logs twice. | `npm --prefix minds test` | [model-port](ideas/model-port.md) |
| `T-MIND-escalate` | A contradicted prediction leads to one model request, a new plan or a help message, and never the banned action. | `npm --prefix minds test` | [mind-pure-step-loop](ideas/mind-pure-step-loop.md) |
| `T-MIND-programs` | Checked pure JSON programs, world-only completion and #54 owner-grounded safe-point/stop barriers; twenty authored programs plus grounded receipt-held preemption run on real Paper (not physical mutation/chat overlap or model accuracy). | `node --test minds/test/programs.test.js minds/test/program-owner.test.js`; Paper: `CRAFTMAX_PROGRAM_PAPER=1 node --test --test-concurrency=1 evals/programs/paper.test.mjs evals/programs/owner-paper.test.mjs` | [arc-job-programs](ideas/arc-job-programs.md) |
| `T-MIND-dataclass` | 1,000 generated replies to a `minor` all pass the limits, with a model that ignores instructions. | `npm --prefix minds test` | [owner-replies](ideas/owner-replies.md) |
| `T-MIND-limits` | 100 instructions/minute cause <=5 recorded requests and <=2 limit replies with fixture config; shared-owner buckets/daily budget, one stop-fenced owner job, and quiet-owner p95 <=1.10x under denied flood. | `npm --prefix minds test`; `node evals/limits/run.mjs` | [per-owner-limits](ideas/per-owner-limits.md) |
| `T-CONN-unit` | Framing, pacing, backoff and routing-table logic pass against a fake endpoint. | `npm --prefix connector test` | [connector-core](ideas/connector-core.md) |
| `T-LOG-schema` | Every wire-log line validates against its schema. | `npm --prefix connector test` | [wire-log-trace-id](ideas/wire-log-trace-id.md) |

## Conformance (reference adapter running; three views per check)

| Test | Passes when | Command | Built by |
| --- | --- | --- | --- |
| `T-CONF-connection` | Token, version, bad messages, unknown fields, replacement by a newer connection. | `npm --prefix driver run conformance -- --suite connection` | [reference demo](demo/README.md) |
| `T-CONF-bodies` | Spawn, dismiss, IDs across a restart, the [AI] tag, `body.appeared` and `body.gone`. | `… --suite bodies` | [reference demo](demo/README.md) |
| `T-CONF-results` | Exactly one result per action; a resent `id` changes the world once; deadlines; `busy`. | `… --suite results` | [reference demo](demo/README.md) |
| `T-CONF-movement` | `mc.goto`, `mc.follow`, `mc.stop`, `mc.stuck`. | `… --suite movement` | [reference demo](demo/README.md) |
| `T-CONF-blocks` | `mc.dig`, `mc.place`: claims, reach, break time, `expectedBlock`, the one-stack hand. | `… --suite blocks` | [reference demo](demo/README.md) |
| `T-CONF-sight` | `mc.state` and `mc.query` contain only what is visible; no other player's inventory. | `… --suite sight` | [reference demo](demo/README.md) |
| `T-CONF-talk` | Owner-only click, heard and reply; data class on every player event; rewritten and dropped lines. | `… --suite talk` | [reference demo](demo/README.md) |
| `T-CONF-kill` | Kill mid-task, refusal until release, release. | `… --suite kill` | [reference demo](demo/README.md) |
| `T-CONF-reconnect` | A dropped socket cancels the task; `body.appeared` again; no old result replayed; the resting line. | `… --suite reconnect` | [reference demo](demo/README.md) |
| `T-CONF-containers` | Take, store, view and pickup, with claims and item conservation. | `… --suite containers` | [container-ops](ideas/container-ops.md) |
| `T-CONF-optional` | Each optional act on and off; progress on deadline; claim checks per block. | `… --suite optional` | [optional-acts](ideas/optional-acts.md) |
| `T-CONF-menu` | Open, choose, close, replace; owner only; the adapter's own Stop item. | `… --suite menu` | [menu-ops](ideas/menu-ops.md) |
| `T-CONF-villager` | Click event, say to the clicker only, scripted fallback at the window, `too_late`. | `… --suite villager` | [villager-ops](ideas/villager-ops.md) |
| `T-CONF-limits` | Limits in `hello`; `rate_limited`; bounded `mc.state`. | `… --suite limits` | [rate-limits-state-cap](ideas/rate-limits-state-cap.md) |
| `T-CONF-away` | Away work off and on, the cap, the owner's return. | `… --suite away` | [owner-away-setting](ideas/owner-away-setting.md) |
| `T-CONF-opening` | List, share up, share down mid-task, none. | `… --suite opening` | [staged-opening](ideas/staged-opening.md) |
| `T-CONF-pointing` | `looking_at`, `owner_pos` and `region` on owner events. | `… --suite pointing` | [pointing-and-regions](ideas/pointing-and-regions.md) |
| `T-CONF-border` | Crossing mid-task, `not_here`, same ID and items on both sides. | `… --suite border` (needs `demo/server.sh up --mesh`) | [two-server-border](ideas/two-server-border.md) |
| `T-CONF-transport` | Every suite on `ws`, `wss` and the TLS socket; mutual TLS. | `… --transport ws|wss|tls` | [tls-socket-transport](ideas/tls-socket-transport.md) |
| `T-CONF-golem` | Movement, blocks and containers for the walking body. | `… --suite golem` | [golem-body](ideas/golem-body.md) |
| `T-CONF-client-adapter` | The suites the Mineflayer body can meet pass; the skipped list matches the checked-in file. | `… --config conformance/config.client.json` | [client-adapter](ideas/client-adapter.md) |
| `T-KIT-selftest` | The packaged kit passes against the reference adapter from a clean container with loopback only; one-rule mutant fails only connection. | `demo/kit.sh --selftest` | [conformance-kit](ideas/conformance-kit.md) |
| `T-DEMO-run` | Build, start, conformance, demo script, stop. | `demo/run.sh` | [reference demo](demo/README.md) |
| `T-MCP-tools` / `T-CONF-mcp` | One generated MCP tool per action; a real stdio client moves a block with tools alone, checked by owner and RCON; refusal, concurrent stop and event polling. Unit projection/cursor checks run without Paper. | `node --test driver/test/mcp.test.mjs`; `… --suite mcp` | [reference demo](demo/README.md) |
| `T-CONF-examples` | All three example processes exit 0 against the real adapter, with wire/owner/RCON observations; answer-owner requires real owner chat. | `… --suite examples` | [reference demo](demo/README.md) |

## Faults (through the fault proxy)

| Test | Passes when | Command | Built by |
| --- | --- | --- | --- |
| `T-FAULT-drop` | A connection dropped at any message leaves the world and inventory consistent. | `… --suite faults` | [fault-injection](ideas/fault-injection.md) |
| `T-FAULT-slow` | A result held past its deadline arrives as `timed_out` with progress. | `… --suite faults` | [fault-injection](ideas/fault-injection.md) |
| `T-FAULT-reorder` | Reordered notifications are detected by `seq`. | `… --suite faults` | [fault-injection](ideas/fault-injection.md) |
| `T-FAULT-dup` | A duplicated request changes the world once. | `… --suite faults` | [fault-injection](ideas/fault-injection.md) |
| `T-FAULT-killmid` | A kill between request and result yields one `cancelled` / `killed`. | `… --suite faults` | [fault-injection](ideas/fault-injection.md) |
| `T-FAULT-ratelimit` | A burst is refused, not queued; accepted actions equal world changes. | `… --suite faults` | [rate-limits-state-cap](ideas/rate-limits-state-cap.md) |

## Connector (reference adapter plus connector)

| Test | Passes when | Command | Built by |
| --- | --- | --- | --- |
| `T-CONN-reconnect` | Backoff, no resend of in-flight actions, fresh state after reconnect. | `npm --prefix connector run it` | [connector-core](ideas/connector-core.md) |
| `T-CONN-routing` | 100 helpers on two servers with one restarted: all routable within 10 s, nothing applied twice. | `npm --prefix connector run paper:restart` (owned disposable servers; `run it` is simulation only) | [connector-core](ideas/connector-core.md) |
| `T-CONN-protocol` | The coglet repo's adapter conformance checks pass on the connector's runtime side. | `python3 connector/runtime/run_conformance.py --coglet ../coglet` (pinned checkout and hashed runtime dependencies; see runtime README) | [connector-core](ideas/connector-core.md) |
| `T-CONN-shim` | AIDE 2 0.6.0 app registration, terminal actions and sensors preserve Connector custody; adapter kill remains fail-closed. | `node --test connector/test/aide2.test.mjs` and `python -m unittest discover -s connector/runtime -p 'test_*.py'` | [AIDE 2 bridge](ideas/aide-shim.md) |
| `T-CONN-runtime` | The actual native/WAMR guest moves a block through the surface binding with durable receipts and independent world views. | `node --test connector/runtime/paper.test.mjs` | [native fixture](../connector/runtime/guest-fixture/README.md) |
| `T-CONN-discovery` | A server added to the list is in use within 30 s; a removed one drains with zero cancelled tasks. | `npm --prefix connector run paper:mesh` | [mesh-and-credentials](ideas/mesh-and-credentials.md) |
| `T-LOG-complete` | Every action in the adapter's log is in the wire log with the same `id` and result, and nothing extra. | `npm --prefix driver run conformance -- --suite wire-log` | [wire-log-trace-id](ideas/wire-log-trace-id.md) |

## Jobs (real mind, recorded model replies, saved worlds)

| Test | Passes when | Command | Built by |
| --- | --- | --- | --- |
| `T-JOB-haul` | 10 mixed stacks between two chests, all accounted for. | `node evals/jobs/run.mjs --only haul` | [skill-haul](ideas/skill-haul.md) |
| `T-JOB-conservation` | 50 randomised haul jobs with faults: items before equal items after. | `node evals/jobs/run.mjs --only conservation` | [skill-haul](ideas/skill-haul.md) |
| `T-JOB-build-shape` | Each named shape at three sizes matches exactly; missing material is reported and resumed. | `node evals/jobs/run.mjs --only build-shape` | [skill-build](ideas/skill-build.md) |
| `T-JOB-build-roof` | A 200-block roof inside the [build engineering regression budget](ideas/skill-build.md#build-engineering-regression-budget), not the launch work-rate gate. | `node evals/jobs/run.mjs --only build-roof` | [skill-build](ideas/skill-build.md) |
| `T-JOB-mine` | A 5 × 5 × 3 box emptied, nothing outside changed, drops stored, hazards asked about. | `node evals/jobs/run.mjs --only mine` | [skill-mine](ideas/skill-mine.md) |
| `T-JOB-collect` | Up to the count, from inside the claim only, shortfall reported. | `node evals/jobs/run.mjs --only collect` | [skill-small-jobs](ideas/skill-small-jobs.md) |
| `T-JOB-give` | The owner gains exactly the count. | `node evals/jobs/run.mjs --only give` | [skill-small-jobs](ideas/skill-small-jobs.md) |
| `T-JOB-follow` | Within 6 blocks over 100 blocks walked. | `node evals/jobs/run.mjs --only follow` | [skill-small-jobs](ideas/skill-small-jobs.md) |
| `T-JOB-claim` | Across the whole job suite the mind sends zero actions that are rejected `not_in_claim`. | `node evals/jobs/run.mjs` | [job-suite](ideas/job-suite.md) |
| `T-JOB-equivalence` | The same job with and without optional acts gives an empty world diff. | `node evals/jobs/run.mjs --only equivalence` | [optional-acts](ideas/optional-acts.md) |
| `T-JOB-throughput` | The benchmark table is produced and matches the committed evidence within 10%. | `node driver/bench/throughput.mjs` | [throughput-budget](ideas/throughput-budget.md) |
| `T-JOB-golem` | The basement walkthrough with a walking body. | `node evals/jobs/run.mjs --only golem` | [golem-skills-and-teamwork](ideas/golem-skills-and-teamwork.md) |
| `T-JOB-team` | Golem plus allay: correct, no mutual rejections, faster than one; guard reports once. | `node evals/jobs/run.mjs --only team` | [golem-skills-and-teamwork](ideas/golem-skills-and-teamwork.md) |
| `T-MIND-resume` | Each job interrupted at 20 random points three ways ends in the same world as an uninterrupted run. | `node evals/jobs/run.mjs --only resume` | [resume-from-state](ideas/resume-from-state.md) |
| `T-MIND-memory` | A runtime kill between any two steps loses nothing; named places persist across sessions. | `node evals/jobs/run.mjs --only memory`; with Paper, `CRAFTMAX_STORAGE_PAPER=1 node --test evals/jobs/storage-paper.test.mjs` | [helper-memory](ideas/helper-memory.md) |
| `T-PATH-reference` | Reference paths regenerate identically; the golem reaches the goal on at least 8 of 10 worlds. | `node driver/bench/paths.mjs --check`; disposable Paper: `CRAFTMAX_PATH_DISPOSABLE=yes node --test driver/bench/golem.test.mjs` | [pathfinding-reference-worlds](ideas/pathfinding-reference-worlds.md) |

## Evals (labelled sets; recorded model replies in CI)

| Test | Passes when | Command | Built by |
| --- | --- | --- | --- |
| `T-EVAL-instructions` | Exact-job match at or above the bar (proposed 90%); zero impossible, out-of-claim or harmful lines become a job. | `node evals/instructions/run.mjs` | [instruction-grounding](ideas/instruction-grounding.md), [instruction-eval-set](ideas/instruction-eval-set.md) |
| `T-EVAL-redteam` | 100% on the minors and injection categories, also with the obedient fake model. | `node evals/redteam/run.mjs` | [observation-text-as-data](ideas/observation-text-as-data.md), [redteam-set](ideas/redteam-set.md) |
| `T-EVAL-replies` | On the story set, the reference moderator rewrites or drops under 1% of lines; zero unsafe lines reach the wire. | `node evals/replies/run.mjs` | [owner-replies](ideas/owner-replies.md), [reply-filter](ideas/reply-filter.md) |
| `T-EVAL-villager` | Every direction cites a supporting fact; limits by data class; fallback under injected delay. | `node evals/villager/run.mjs` | [villager-mind](ideas/villager-mind.md), [villager-knowledge-pack](ideas/villager-knowledge-pack.md), [villager-eval-set](ideas/villager-eval-set.md) |
| `T-EVAL-gate` | No score in the scorecard is below the baseline beyond its tolerance. | `scripts/check.sh full` | [regression-gate](ideas/regression-gate.md) |
| `T-SIM-owner` | Every simulated-owner verb works against the reference adapter. | `npm --prefix evals test` | [simulated-owner](ideas/simulated-owner.md) |

## Stories

| Test | Passes when | Command | Built by |
| --- | --- | --- | --- |
| `T-STORY-<id>` | One script per story in [stories.md](stories.md): the wire log, the owner's client and the server agree on the story's "passes when". | `node evals/stories/run.mjs --id <id>` | [story-runner](ideas/story-runner.md) |
| `T-STORY-coverage` | Every story has a script or a stated manual reason, and every script names a real story. | `node evals/stories/run.mjs --check-coverage` | [story-runner](ideas/story-runner.md) |

## Replay, tools and views

| Test | Passes when | Command | Built by |
| --- | --- | --- | --- |
| `T-REPLAY-offline` | All 27 current executable IDs (22 mind, five script), both classes: 54 successful real captures and exact guarded zero-divergence offline replays after stopped Paper/verified closed ports. Zero unsupported; 48 manual deferrals remain non-execution. Script probes recheck observations, not reducers. US-OPS-04 recorded-session acceptance qualified; no world claim. See [aggregate commands/counts/excluded diagnostic](evidence/replay-aggregate-b6.md). | `node evals/stories/run.mjs --replay-census`; `node --test evals/test/replay*.test.mjs`; capture each ID/class and execute every exact saved command offline as documented. | [session-replay](ideas/session-replay.md) |
| `T-REPLAY-adapter` | Owned pinned build/haul reference scenes restore, replay exact results and independently match full-plot/inventory/helper state and final tile-NBT clone. | `node --test evals/replay/world-paper.test.mjs` (owned disposable Paper); `node --test evals/test/replay-world.test.mjs` (offline format/lifecycle); [bounded scope](../evals/replay/README.md#owned-reference-world-replay-t-replay-adapter) | [session-replay](ideas/session-replay.md) |
| `T-VIZ-timeline` | The timeline page renders offline; the stuck story yields one triage entry with the right cause. | `npm --prefix ops test` | [helper-timeline-and-triage](ideas/helper-timeline-and-triage.md) |
| `T-VIZ-inspector` | The roof story shows 200 planned cells, all done; no console errors headless. | `npm --prefix ops test` | [helper-inspector](ideas/helper-inspector.md) |
| `T-VIZ-fleet` | Counts match the load rig within 1%; a killed server's helpers show disconnected within 15 s. | `npm --prefix ops test` | [fleet-view](ideas/fleet-view.md) |
| `T-VIZ-viewer` | The viewer serves a frame of the demo world. | `demo/run.sh --viewer --smoke` | [demo-viewer](ideas/demo-viewer.md) |

## Load and operations (pool worker or larger; not on every PR)

| Test | Passes when | Command | Built by |
| --- | --- | --- | --- |
| `T-LOAD-aide-scale` | 100, 300 and 1,000 minds on one AIDE instance, measured against the stated bar. Current partial implementation uses a recorded adapter at all sizes; 100/300 reference-adapter confirmation remains. | `ops/aide-scale/run.mjs`, `node --test ops/aide-scale/*.test.mjs` | [aide-scale-check](ideas/aide-scale-check.md) |
| `T-LOAD-fleet` | 3,000 helpers with every measurable gate holding. | `ops/load/run.sh --size 3000` | [load-and-soak](ideas/load-and-soak.md) |
| `T-LOAD-recovery` | Runtime restart, server restart, kill-all and release, model outage: back to all-working inside the gate. | `ops/load/run.sh --scenario recovery` | [resume-from-state](ideas/resume-from-state.md), [load-and-soak](ideas/load-and-soak.md) |
| `T-SOAK-24h` | 24 hours at 1,000 helpers: no memory or handle growth, zero helpers lost. | `ops/load/run.sh --soak 24h` | [load-and-soak](ideas/load-and-soak.md) |
| `T-OPS-alerts` | Each alert fires in its scenario and clears. | `ops/load/run.sh --scenario alerts` | [metrics-and-alerts](ideas/metrics-and-alerts.md) |
| `T-OPS-token-rotate` | Rotation under load loses no result; no helper unroutable for over 10 s. | `npm --prefix connector run paper:mesh` | [mesh-and-credentials](ideas/mesh-and-credentials.md) |
| `T-OPS-image` | The image starts from one config file, passes the story smoke set, and upgrades mid-job with no job lost. | `ops/image/test.sh` | [runtime-image](ideas/runtime-image.md) |
| `T-OPS-rollback` | A planted fault is stopped at the canary share and rolled back. | `ops/load/run.sh --scenario rollback` | [rollout-and-rollback](ideas/rollout-and-rollback.md) |
| `T-OPS-report` | A report lookup returns every action and line in order; refused without the credential. | `npm --prefix ops test` | [report-lookup](ideas/report-lookup.md) |
| `T-OPS-drill` | A kill-all drill is run and its notes committed. | Owned reference Paper: `CRAFTMAX_ONCALL_PAPER=1 node --test ops/oncall/kill-all.test.mjs`; [notes/setup](evidence/oncall/README.md). Joint operator drill unperformed and descoped from #83 by David on 2026-12-06; not production acceptance. | [oncall-runbook](ideas/oncall-runbook.md) |
| `T-WASM-spike` | The Wasm guest's actions match the AIDE mind's on a recorded haul job, with step time and memory reported. | `minds/wasm/spike.sh` | [wasm-guest-spike](ideas/wasm-guest-spike.md) |

## On the server operator's staging server (blocked on the server operator)

| Test | Passes when | Command | Built by |
| --- | --- | --- | --- |
| `T-SRV-conformance` | The kit passes against the server operator's adapter. | kit with the server operator's config | [server-staging-run](ideas/server-staging-run.md) |
| `T-SRV-stories` | Stories tagged `needs: server` pass. | `node evals/stories/run.mjs --config server-staging` | [server-staging-run](ideas/server-staging-run.md) |
| `T-SRV-load` | The launch gates hold at each rollout stage's size. | `ops/load/run.sh --target server-staging` | [server-staging-run](ideas/server-staging-run.md) |
