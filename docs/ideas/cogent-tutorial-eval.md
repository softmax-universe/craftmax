---
status: shipped
priority: medium
issue: 129
source: coworld-minecraft-api evals/ (run.mjs, tasks.mjs, rcon.mjs, invite.mjs, recording.mjs, uploads.mjs, README.md); pomme-softmax pomme-softmax/src/invite.rs, bin/softmax-invite.rs
created: 2026-12-09
---

# Run the cogent tutorial eval against CraftMax

- **Subsystem:** evals (destination `evals/cogent-tutorial/`)
- **Depends on:** [owner-cogent-link](owner-cogent-link.md); [minecraft-consolidation spec](../specs/active/2026-12-09-minecraft-consolidation.md) (gateway in `connector/gateway`)

## Problem / Motivation

coworld-minecraft-api has a working eval image: a private Paper server, a
scripted "Pilot" player who invites a cogent with a headless `softmax-invite`,
and four RCON-checked tasks (join, walk to the gold block, gather logs, craft a
table). The results go to the platform as `results.json`. CraftMax has no eval
that covers the whole path from an owner's invite to finished work.

## Proposed Design

1. Port the runner to `evals/cogent-tutorial/`, on the reference fixture.
   Layout: flat world, a gold block and three oaks, noon, no mobs.
2. Port the headless invite (Rust `invite.rs`, including `stay` mode) as a JS
   tool on the AIDE 2 connector, with the pomme loopback stand-in for offline
   runs.
3. Each task is checked by RCON: the body is present, within 2 blocks of the
   marker, holds ≥N logs, and a crafting table exists. Never by what the cogent says.
4. Keep the results contract (`results.json` plus the recording) and the
   secret filter on uploads.

## What Not to Take / Non-Goals

- The platform's Kubernetes Job wiring. Only the image contract.
- Live models by default: it runs on recorded replies, and live runs are opt-in.

## Acceptance Criteria

- [x] `node evals/cogent-tutorial/run.mjs --offline` passes all 4 tasks with a recorded cogent.
- [x] A cogent that only *says* it crafted a table fails the craft task.
- [x] A test plants a token in a log line and checks that the uploaded artifacts don't contain it.

## Evidence & Outcome

The offline-only port is in `evals/cogent-tutorial/` with a disposable Paper
fixture, recorded normal-player actions, fresh RCON checks, a loopback invite/stay
stand-in, versioned recording and filtered PUT uploads. The production AIDE 2
owner-link dependency is not implemented by this eval. See its README for the
artifact contract, negative control and limits. Local Paper passed all four
tasks; unit tests cover speech-only failure and a planted-token HTTP upload.
CI runs both positive and speech-only Paper controls without models.
