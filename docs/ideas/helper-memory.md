---
status: shipped
priority: medium
issue: 49
source: docs/roadmap.md (M3); docs/launch.md
created: 2026-12-04
---

# Give each helper plain-file memory keyed by helper ID

- **Tracking issue:** [#49](https://github.com/softmax-universe/craftmax/issues/49)
- **Milestone:** M3, Allay mind ([roadmap](../roadmap.md))
- **Subsystem:** minds
- **Depends on:** [mind-pure-step-loop](mind-pure-step-loop.md)
- **Stories:** US-OWN-22, US-OWN-18 ([stories](../stories.md))
- **Tests it must make pass:** `T-MIND-memory` ([tests](../tests.md))

## Problem / Motivation

A helper that forgets where its owner keeps building materials, or what job it was on, has to ask again after every restart. Memory also has to move with the helper to a Wasm coglet's `/data`.

## Proposed Design

- One directory per helper ID: `job.json` (the current job and cursor), `places.json` (named chests and spots the owner pointed at), `notes.json` (a small bounded list of owner preferences).
- Written atomically after each step by the host, never by the mind directly.
- Bounded: a size cap per file with oldest-first eviction for notes.
- Nothing about other players is stored.

## What Not to Take / Non-Goals

- A vector store or cross-helper memory.
- Storing chat transcripts.

## Acceptance Criteria

- [x] `T-MIND-memory`: kill the runtime between any two steps of a job and restart; the job finishes with the same world as an uninterrupted run.
- [x] After "that's my storage chest", a later "put it in storage" in a new session works without asking.
- [x] A helper's directory copies to a new host and the helper carries on.
## Evidence & Scope

`node evals/jobs/run.mjs --only memory` — 12 tests passed, 0 failed:
process SIGKILL after each of 6 step commits and each of 5 external effects,
plus all 13 checkpoint filesystem mutation/fsync boundaries; resumed fixture
world and exactly two block mutations match the uninterrupted run. Copying the
helper directory mid-job passes against the same deterministic adapter/world.
See [host memory](../../minds/memory/README.md) for limits and the durable
receipt-deduplication requirement. These are synthetic offline worlds, not a
live server-restart/reconciliation claim (#56).

Slice 2 builds on merged #112/#119/#123. With a disposable Paper server:
`eval "$(demo/server.sh env)"; CRAFTMAX_STORAGE_PAPER=1 node --test evals/jobs/storage-paper.test.mjs`
— 1 test passed, 0 failed/skipped: two distinct runtime processes consume real
owner `mc.heard` rays; the first remembers storage, the second transfers 3/3 stone
from the pointed source chest into that saved chest. Source and hand end empty,
questions=0; wire, owner container packets and RCON agree. The model port reads
exact-request authored recordings, never a live model. The bounded vocabulary is
“that's my <name> chest” and “put it in <name>”; this is not general chat inference
or the production shim. Instruction IDs and place updates commit atomically;
claim/capability revocations fence every next physical delivery and outbox replay.
The offline memory job gate now includes fourteen storage regressions (26/26 total), including generic-runtime default denial,
namespaced/slashed item-ID receipt preservation, owner-continuity binding and coordinate-value equality.
Existing move-block crash/migration evidence above remains unchanged.