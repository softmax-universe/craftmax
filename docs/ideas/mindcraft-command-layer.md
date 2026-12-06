---
status: idea
priority: medium
issue: 2
source: kolbytn/mindcraft; softmax-universe/coworld-minecraft bot/sdk/schema.js and docs/OSS-SKILLS.md
created: 2026-12-03
---

# Define the allay skill API from coworld-minecraft's acts (Mindcraft already mapped)

- **Tracking issue:** [#2](https://github.com/softmax-universe/craftmax/issues/2)
- **Reference:** [kolbytn/mindcraft](https://github.com/kolbytn/mindcraft); [coworld-minecraft's OSS skill port](https://github.com/softmax-universe/coworld-minecraft/blob/main/docs/OSS-SKILLS.md) and `bot/sdk/schema.js`.

## Problem / Motivation

The design says skills are written against a Mineflayer-style API that compiles to `mc.*` tasks. coworld-minecraft already mapped every Mindcraft `skills.js` and `world.js` function to its body acts and ported Mindcraft's modes as body reflexes, and its `game-pack/howto.md` teaches those acts and the `program` facade to a model. So the starting API exists. What's missing is the subset a server-side allay can support, and the server-only adaptations it needs (3D flight via `mc.goto`, one-stack inventory, and moderated owner-only `mc.reply` instead of public `say`).

## Proposed Design

1. Take coworld-minecraft's act list and the `program` facade as the base vocabulary.
2. Mark each act as allay-supported, golem-only, client-only (raw controls, GUI clicks, public `say`) or unsupported (combat), checked against the allay's capabilities.
3. Map server-side movement, container, and owner speech rules (`mc.goto` flight, `mc.take`/`mc.store` hauling, moderated owner-only `mc.reply`) with the same argument and result conventions as `docs/interface.md`; `reply` is the sole server-only, owner-chat non-act exception.
4. Note how Mindcraft handles several agents and coordination between them, for golem–allay teamwork later.

## What Not to Take / Non-Goals

- Re-mapping Mindcraft from scratch: coworld-minecraft did it.
- Mindcraft's agent glue: prompts, `!commands`, `/give`, `/tp`, creative-mode paths.
- Unmoderated public chat with players (helpers speak only to their owner via adapter-moderated `mc.reply`, bounded by `minor`/`adult` data class), and combat.

## Acceptance Criteria

- [ ] A table of coworld-minecraft acts → `mc.*` operation and allay support (or "unsupported" with reason).
- [ ] A proposed allay skill API (names, arguments, results) in `docs/design.md`, consistent with `schema.js` conventions.
