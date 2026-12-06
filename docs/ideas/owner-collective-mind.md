---
status: shipped
priority: medium
issue: 90
source: danielsig/ArcDirector (Collectives, withOwnMind)
created: 2026-12-04
---

# One owner mind for golem and allay teams; a crowd mind for villagers

- **Tracking issue:** [#90](https://github.com/softmax-universe/craftmax/issues/90)
- **Reference:** [danielsig/ArcDirector](https://github.com/danielsig/ArcDirector) at [`fb97490`](https://github.com/danielsig/ArcDirector/tree/fb974903bc79e055389d2f460044204aef4cbd6a): [Collectives](https://github.com/danielsig/ArcDirector/blob/master/arc-director/README.md#collectives) (`command`, groups, program files, `withOwnMind`), [Prompt prefix](https://github.com/danielsig/ArcDirector/blob/master/arc-director/README.md#prompt-prefix). Every idea we took is listed in the [catalog](arcdirector-catalog.md).

- **Related work items:** [golem-skills-and-teamwork](golem-skills-and-teamwork.md) ([#63](https://github.com/softmax-universe/craftmax/issues/63)) splits a shared job into regions owned by one helper each, and this is the alternative where one mind assigns them. Also [villager-mind](villager-mind.md) ([#61](https://github.com/softmax-universe/craftmax/issues/61)) and [helper-memory](helper-memory.md) ([#49](https://github.com/softmax-universe/craftmax/issues/49)).

## Problem / Motivation

[design.md](../design.md) runs one coglet per body and says golems and allays "coordinate through messages routed by the hub". That has two costs:

- **Teamwork.** Two minds have to agree on who digs and who builds the high parts, with a message round between them.
- **Model calls.** Each body makes its own slow-path calls, so an owner with a golem and an allay pays twice per instruction.

Villagers call a model on every click. A town of villagers that each keep their own memory and state is costly when most of them only stand in the market.

ArcDirector solves both cases with **collectives**: one mind runs many bodies.

## Proposed Design

1. **An owner mind.** One slow-path mind per owner plans for all of that owner's helpers. Its job programs (see [arc-job-programs.md](arc-job-programs.md)) use `command(who, program)`, which assigns a program to a body and returns at once. `who` is a body or a tag (`units.filter("Golems")`). Each body's fast loop runs its own program with its own skills. A body that can't run an act (an allay can't dig) is marked in the roster the mind sees.
2. **Running programs as files.** The mind's prompt shows each body's current program as a file, the way a coding agent reads one. For example `programs/Bolt.arc (running 40s)`, with the current step marked `// ← now, 3s`. ArcDirector reports that small models stopped re-commanding squads that were working once they could see the programs this way.
3. **Bodies stay coglets.** The fast loop, the server operator's rules and per-body custody (`mc.body_<id>`) don't change. Only the slow path is shared. The owner mind is its own coglet, which sends programs over hub messages.
4. **Villagers: a crowd mind with handoff.** One mind runs a town's ordinary villagers (market, paths, chores). When a player clicks one, that villager gets its own mind (`withOwnMind`), with its persona, knowledge pack and the per-click model call of [villager-mind](villager-mind.md). After a quiet period it hands back to the crowd mind. Villager-mind stays **stateless per player**: nothing about the clicker is kept, at handback or anywhere else, so ArcDirector's carry-over of what was learned is *not* taken.

## What Not to Take / Non-Goals

- Formations (`spread`, `circle`, `hold_line`) and RTS commanders.
- Merging bodies into one coglet. Custody and kill switches stay per body.
- Changing launch: the allay ships alone first, and this starts at design step 7 (teams).

## Acceptance Criteria

- [x] A design note in `docs/design.md` for the owner mind. It covers messages, custody and what happens when an owner has one helper (that is a collective of one).
- [x] A scripted test on the reference adapter: one instruction ("dig the basement and wall it") leads to one model call, with the golem digging and the allay placing the high blocks.
- [x] Measured: model calls per instruction for one shared mind versus two minds on the same job suite.
- [x] Villager handoff test: a clicked villager answers within villager-mind's deadline, and after handback no record of the clicker exists in any mind or file.

## First slice — design and offline crowd handoff (Part of #90)

Built on merged #63 (#272, `50a5dcfc`) and #61 (#162, `3a088140`), not
unimplemented assumptions. `docs/design.md` now defines owner messages, body
custody, stop/uncertainty barriers and the collective-of-one case. It explicitly
marks the owner executor as pending.

`NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/crowd-mind.test.js`:
14 tests, 14 pass, 0 fail/cancel/skip. Existing exact-request recording gives the
clicked villager its approved answer at virtual 2000 ms (<2500 ms deadline);
quiet handback at 5000 ms deletes ALL individual memories. Complete post-handback
state and roster are written to a fresh private directory and every file checked
for player/click/class/quest markers: none retained. Two-body, stale-generation,
hung-backend, overload, deadline and session-close negatives pass. Cold review
also found inherited player validation retaining identity in realm-global
`RegExp.input`. Validation now uses the same ASCII/length grammar without regex
match statics; a hung-port handback regression fails on the prior validator and
passes after the fix. The census updates only that validator entry in addition
to the two new crowd modules; imports and send sites remain unchanged.

This is the specified handoff test at the pure/host seam, not a Paper town
movement or production persistence claim. The runtime writes no files; active
click routing must never be persisted/logged by its host. The server's required
private action audit is not mind storage and is not erased. See
[host and privacy scope](../../minds/villager/crowd.README.md).

At first-slice closeout the combined job and call comparison remained open. The
second slice below closes those boxes; ordinary town movement and production
coglet hosting remain outside the reference handoff seam.

## Second slice — combined owner job and measured comparison (Closes #90)

Runtime source `07c064ec3ea6d5d1d9391b31daf30fe448c5cc9a` builds on the landed
#273 crowd seam and #272/#162 parents. All four acceptance boxes now hold for
the documented reference scope, not production/distributed coglet deployment.

- Design: `docs/design.md`, Owner collective slow path, covers hub envelopes,
  per-body custody/stop/uncertainty and collective-of-one; the implementation
  scope is [owner-team.README.md](../../minds/core/owner-team.README.md).
- `node evals/jobs/run.mjs --only owner-team`: **5/5 pass, 0 fail/cancel/skip**,
  **607918.700031 ms**, owned loopback Paper stopped afterward. One actual
  addressed "Pip, dig the basement and wall it." receipt produces **one actual
  recorded backend request** in each shared run. Golem: **138 unique real digs,
  138 dirt delivered**. Allay: **6/18 real placements** for the two wall widths,
  including **y83**. This is a surface/high wall over the chamber, not underground
  lining. Each run checks the independent **3328-cell** server world, owner
  excavation/wall/container views, all cargo/source/staging/delivery slots, no
  drops, exact unique terminal audit and deterministic actual-event replay.
- SAME two-scene suite, alternating shared/independent order, identical world,
  typed programs/materials and scheduler. Shared: **2 calls / 2 instructions =
  1.0**; two independent one-body minds: **4 / 2 = 2.0**. Both modes finish with
  identical **489/537** physical actions, **0 refusals**, matching final worlds
  and inventories. Counters wrap actual immutable recorded-port dispatches,
  not an assumed multiplier. [Machine evidence](../evidence/owner-team.json).
  Authored fixture replies are not live-model reasoning/latency/cost evidence.
- `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/owner-team.test.js`:
  **10/10 pass**, including collective-of-one, foreign/partial/injected plans,
  stale epoch/body/receipt/action mutation, stop/offline/loss/context fencing,
  independent barriers, member failure and no model replan. Three audit parsing
  regressions and actual CLI selector tests also pass.
- The first-slice clicked-villager proof above is retained; full no-network
  minds **1035/1035** and villager oracle/actual **166/166** rerun green, including
  **30 recorded clicks, p95 logical2000 ms, 0 fallback, 23 hostile-minor rejects,
  30 late completions silent**. No inherited recordings or privacy gates changed.

Final offline gates: driver **1054/1054**; Java **27 suites,468 tests,0 failures/
errors/skips**, BUILD SUCCESSFUL2m15s; evals **257 pass,1 explicit skip,0 fail**;
AST census **23/23**; fast regression **135 metrics PASS**; doctor/probes/quiz
**98 PASS**; checksum-verified actionlint and `git diff --check` pass. New heavy
Paper gate is a separate main/scheduled conformance shard, not PR smoke.

Retained development failures: the new first-scene audit baseline counted an
empty file as one row (488 observed vs489 real terminals); explicit zero-row
parsing fixes it with three regressions. The initial dismissal hook ran after
socket close; registering before fixture teardown fixes it. Full clean CLI then
passed5/5. An unchanged owner-limits timing test once measured1.127>1.10 during
concurrent work; a complete unchanged no-network serial suite passed1035/1035.
Census changes add one pure module and one fixture audit parser; only the CLI
fixture's AST/call hashes change in an existing entry. Product imports/send sites
and all protected partner docs remain unchanged. No provider/model was selected.
