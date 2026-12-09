# Whole-area clear qualification

Historical throughput implementation source: `5bddf9a88e5cb0a0e5957b7e7dbe4a70ee1f8b26`.
PR: https://github.com/softmax-universe/craftmax/pull/174.

## Native owner Stop follow-up

Native `body.stopped` now fences the controller before child cancellation can
wake it. Admission requires an authenticated body-incarnation Stop epoch; changed
or missing epochs on reconnect cancel rather than revive old work. State
`task:null` alone is not interpreted as Stop. The pre-fix regression is retained
and now passes, including Stop between children, disconnected epoch change,
late receipts, foreign/malformed events, new-job reuse and missing-custody refusal.

`owner-stop-menu-gate-failure.tap.gz` and `owner-stop-strict-title-failure.tap.gz`
are FAILED complete commands, not acceptance. Both completed the 4000-cell
world/reconnect/scan segment, then refused the menu setup before any owner click.
The first omitted authenticated text custody; the second used a title outside
strict mode's frozen vocabulary. The fixture now retains the normal text gate
and uses its existing `Helper jobs` title. No moderation policy was weakened.

`owner-menu-stop-qualified.tap.gz`: PASS 1/1, 473242ms whole test. Controller
source `7165e3a`, native epoch source `378c26d`, fixture source `f0a2e51`;
subsequent main integration `81621a3` does not change these clear paths.
The 4000-cell scene finished in 277579ms, 66 removed + 3934 positively skipped,
zero pending; reconnect occurred and progress was monotone. Independent owner
scan: dirt0, stone5, floor400, unknown0; RCON found no dirt. A real owner
Mineflayer click of native slot26 cancelled a fresh patch BETWEEN child receipts
under a deliberately wider connector pacing gap. No further clear was sent;
confirmed cell count and packet geometry stayed stable, status `owner_stopped`,
Stop confirmed, unfinished cells pending, no `menu.chosen`. This is in-memory
socket recovery, not SIGKILL durability, survival inventory or fleet acceptance.
Owned Paper stopped; MC/RCON/adapter25665/25675/25680 all closed.

Same-server 100-dirt benchmark: single-cell 84989.680ms (1.176613 blocks/s,
100 actions), bounded 81457.600ms (1.227633 blocks/s,23 actions),1.043361x.
Break time and native rules unchanged; action reduction alone is not throughput.

Offline reruns retained: `owner-stop-connector.tap.gz`361 discovered,355 pass,
6 skipped; `owner-stop-driver.tap.gz`1826 discovered,1825 pass,1 skipped.
`owner-stop-minds-unguarded-drift-failure.tap.gz` is a FAILED unguarded full
command:1471 discovered,1470 pass,tool-doc drift failed; never label it guarded
or all-green. Generated docs were refreshed and guarded tool-doc/design12/12
plus affected build/core/creative/tool-doc163/163 passed (latter raw:
`owner-stop-guarded-minds.tap.gz`). Prior full guarded evidence remains historical.
Doctor after base integration:147 checks passed; worker-note CI estimate3888.
Final-head independent approval and required CI remain landing gates.

## Historical cold-review finding

Independent review of `7e9d7e95ffbf3fa22f5361962f42a58172bf489f` returned
REQUEST_CHANGES: native owner-menu Stop between child batches does not produce
a child cancellation receipt, and the controller can continue excavation.
The passing Paper cancellation below covers direct `jobs.stop()`, NOT native
menu Stop. The added `native owner Stop fences between children and its epoch
survives reconnect` regression failed before the fix (`done` rather
than `owner_stopped`). That review required implementation, physical
qualification, and independent approval on the final head.

Required invariant: native owner Stop must fence the whole job even while no
child is active, including Stop during transport loss; idle state alone is not
an unambiguous Stop. Suggested mechanism: an authenticated immediate control
event plus a body-owned Stop epoch observed at admission/reconnect. Preserve
native Stop without runtime, normal state pacing, and the existing guarantee
that menu Stop does not masquerade as an ordinary `menu.chosen` job.

All commands use recorded replies or native test fixtures, never live models.

## Required invariant and suggested mechanism

Required: one bounded job, authorized positive observations, receipt-linked
monotone progress, no uncertain replay, a fresh acknowledged Stop before
transport recovery, and acknowledged owner cancellation before body reuse.
Suggested mechanism: up-to-eight-cell contiguous strips in deterministic
nearest-first top-down layers, with per-cell receipt validation and bounded
physical alternate approach poses. Collision-free poses do not prove LOS.

## Physical result

Owned disposable Paper 1.21.8, Node 22.23.5, JDK21, claim radius16, explicit
creative helper (not survival capacity acceptance), unchanged native break-time
multiplier and negotiated endpoint pacing:

    export JAVA_HOME="$(demo/jdk.sh home)" JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=2
    (cd adapter && ./gradlew --no-daemon --max-workers=2 test --tests '*AreaWorkTest' jar)
    CRAFTMAX_STATE="$PWD/.local-paper-area" CRAFTMAX_CLEAR_AREA=true CRAFTMAX_CREATIVE_HELPER=true CRAFTMAX_CLAIM_RADIUS=16 demo/server.sh up
    export CRAFTMAX_STATE="$PWD/.local-paper-area"
    eval "$(demo/server.sh env)"
    node --test connector/paper/area-clear.test.mjs
    demo/server.sh down

`pipelined-paper.tap.gz`: 1/1 passed, 459491ms whole command. The 20x10x20
region finished in 281401ms: 4000/4000 confirmed cells, 66 removed, 3934
positively skipped, zero pending. Real socket disconnect/reconnect occurred
after at least three removals; progress remained monotone. Independent owner
packets found zero dirt, five preserved stone blocks, zero unknown cells and
all 400 floor blocks intact. Final RCON found no remaining dirt. A fresh solid
patch was cancelled mid-break with an adapter Stop receipt; packet-observed
geometry and controller progress stayed unchanged afterwards, with unfinished
cells remaining honestly pending. The test asserts fewer than1000 native clear
actions for the complete scenario. Owned ports25665/25675/25680 were closed.

Same-server 100-dirt benchmark, identical start pose, material and rules:

| Mode | Elapsed ms | Removed blocks/s | Native clear actions |
| --- | ---: | ---: | ---: |
| One-cell dispatch | 85189.102245 | 1.173859 | 100 |
| Bounded strips + no inter-block idle tick | 81302.520796 | 1.229974 | 23 |

Measured speedup is 1.047804x (about4.8%), NOT a large throughput breakthrough.
The earlier batching-only run (`batched-only-paper.tap.gz`) also passed the full
physical scenario but measured only1.000889x: action-count reduction alone did
not raise removal speed. Native break time dominates. Starting the next fully
protected break on the prior commit tick removes an idle tick, without reducing
break duration or allowing a second same-tick mutation. No fleet/launch numeric
budget or survival auto-unload claim is made. Recovery is in-memory reconnect,
not process/SIGKILL persistence.

## Regressions and offline execution

- New native occluded-air regression failed against the previous one-pose
  implementation (`area_cleared` expected, `interrupted` actual), then passed
  with bounded alternate physical poses and ordinary LOS checks. A negative
  control exhausts inaccessible poses with zero credited observations.
- New inter-block regression failed before scheduling optimization (one rather
  than two commits after250ms), then passed. It also asserts the entire100ms
  break duration for each block; no early second commit.
- Earlier 4000-cell batching and generic-wire `filtered` regressions retain the
  reproduced failures in the historical checkpoint. Both generic and operation
  result validation now accept the clear-specific evidence.
- `node --test --test-concurrency=1 connector/test/*.test.mjs connector/gateway/*.test.mjs`:
  358 discovered,352 passed,6 explicit skips,zero failures
  (`connector-qualified.tap.gz`). Locked connector dependencies reinstalled
  after main integration.
- `node --test --test-concurrency=1 driver/test/*.test.mjs`:
  1812 discovered,1811 passed,one explicit skip,zero failures
  (`driver-qualified.tap.gz`). Installed/source SDK declaration SHA256 both
  `30679409165e2def8e8d96e450cadca5773fb6621113973e6c4055529e9036d0`.
- `NODE_OPTIONS="--require=$PWD/minds/test-support/no-network.cjs" npm --prefix minds test`:
  1468/1468 passed (`minds-qualified.tap.gz`). This includes actual child-kill
  reducer fixture tests; it does not establish Paper process recovery here.
- Full adapter `./gradlew --no-daemon --max-workers=2 test`: BUILD SUCCESSFUL,
  XML aggregate674 tests,zero failures/errors/skips (`adapter-qualified.log.gz`).
- `CRAFTMAX_GATE_BASE=fab8928d48f1dc0dc230acd5570738d7925a8028 PYTHONPATH=.tools/repoptimizer/src python3 -m repoptimizer doctor . --run-probes`:
  PASS149, four section-budget warnings, no errors (`doctor-qualified.log.gz`).
  An initial local doctor lacked the single-branch clone's `origin/main` ref;
  fetching that ref and specifying the actual base fixed both failed probes.

Earlier failed survival/occlusion and driver logs remain historical failures,
not passing aggregate evidence. `../area-clear-checkpoint.md` is the historical
incomplete investigation, superseded by this result. Exact-final-head independent
review and required CI/merge are recorded on the PR, not inferred from local tests.

## Source hashes (SHA256)

- `AreaWork.java`: `bca41027948ea799fefdd6093befcf9ff3e40a2fb9e727f4e94b7ce37da0f6b2`
- `connector/area-clear.mjs`: `574589fdb06abe58ef419bca7bc5c73fda29daa2891d89e59a6114f2fefc7471`
- `connector/area-clear-batch.mjs`: `a6dd842e6496b01333f451a0286603373f7fda15a1cb66a06af08b7c06912c85`
- `connector/paper/area-clear.test.mjs`: `4a85978970d2805719c07e3dd4e0aba983005bdafb6efbce3c2c47b74a31a45c`
- `connector/paper/area-clear-bench.mjs`: `2b5f72c5a403bb72d75b90486adcda70763544ffb8593ae76434578e265dc89a`
