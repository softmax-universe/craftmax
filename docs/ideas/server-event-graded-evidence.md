---
status: idea
priority: medium
issue: 142
source: macromackie-minecraft-lab .contracts/007-minecraft-evidence; workspaces/minecraft/workshop/plugin/**/orbit/survival/*.java; workspaces/tools/dev/src/trial/{stone-grade,require-craft,same-position,count-stone-pickups,workshop-grade}.ts; scenarios/stone.json
created: 2026-12-09
---

# Grade from trusted server events tied to one actor, connection and policy revision

- **Subsystem:** evals, adapter (reference fixture)
- **Depends on:** [wire-log-trace-id](wire-log-trace-id.md), [session-replay](session-replay.md)

## Problem / Motivation

The CraftMax job scorers read the end state of the world. That can't tell
whether *this* helper did the work, or whether a policy swap in the middle of a
run changed who did it. macromackie grades a "stone trial" only from server
events that share the same actor, connection and policy revision: ≥11
cobblestone picked up from natural stone, plus a stone pickaxe and a furnace
crafted at a crafting table the player placed.

## Proposed Design

1. The reference adapter's audit log records `{actor, connection, policyRevision}`
   on pickup, craft and place events (the revision comes from the session
   hello).
2. Grader helpers (`requireCraft`, `samePosition`, `countPickups`) are ported to
   `evals/graders/`. A result counts only if every event in it has the same
   binding.
3. A policy swap partway through a session produces a new revision, and the
   report grades each revision separately.

## What Not to Take / Non-Goals

- The Orbit runtime and macromackie's workshop shell.
- This adds a check. It does not replace the world-state checks.

## Offline helper slice (not whole-idea completion)

`evals/graders/event-binding.mjs` implements `countPickups`, `requireCraft`,
`samePosition` and per-revision grades for trusted authored input only. See
[event input/evidence boundary](../../evals/graders/event-binding.README.md).
The canonical ActionLog and wire-log comparator were inspected: existing audit
`id`, `at`, `session`, `op`, `args`, `result` fields are reused, but native audit
has no actor/connection/policyRevision or pickup/table provenance producer yet.
The additional local fields/operations are an authored-fixture seam, not a native
recording, adapter/wire contract extension or physical acceptance claim.

`node --test evals/graders/event-binding.test.mjs` exercises natural-vs-give and
second-player exclusions, exact table placement provenance, policy partitions,
malformed bindings and duplicate IDs. No exporter/replay/BQ4 integration or live
inference is included. The native producer and owned Paper trial remain required;
the whole idea and the physical acceptance criteria below remain incomplete.

## Acceptance Criteria

- [ ] Stone trial test: cobblestone given by `/give` or by a second player does not count.
- [ ] A craft at a table that the world generated or another player placed fails `requireCraft`.
- [ ] A session with a policy swap reports two revisions, each with its own grade.
