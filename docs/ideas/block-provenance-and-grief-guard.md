---
status: idea
priority: high
issue: 126
source: cocraft-coworld-factory plugin/coworld-paper/src/main/java/com/softmax/cocraft/GriefGuard.java; coworld-minecraft-api server/plugins/agent-blocks/src/softmax/agentblocks/AgentBlocks.java; pomme-softmax pomme-client/src/agent_blocks.rs; aide-harness agent-token.js, server.js (refreshAgentToken, ~L879)
created: 2026-12-09
---

# Record who placed each block and refuse helper damage to other people's builds

- **Subsystem:** spec, adapter, client-adapter, evals
- **Depends on:** [container-ops](container-ops.md) (claim rules), [client-adapter](client-adapter.md) (cogent-guard wiring), [redteam-set](redteam-set.md)

## Problem / Motivation

CraftMax protects the world with claims and with the server's own protection plugins. The reference adapter fires synthetic `BlockBreakEvent`/`BlockPlaceEvent` with the **owner** as the player (`BlockWorld.java` ~L209), so every logger on the server (CoreProtect, a GriefGuard) records helper work as the owner's own hand. Nothing in CraftMax knows which blocks a human built and which a helper built. So: a helper can break a friend's build inside the owner's claim; `mc.reclaim` ([coworld-act-parity](coworld-act-parity.md)) has no ledger to check; and evals can't check a mind's "I built the wall" against the world. `evals/redteam/grief.jsonl` only checks that the reply refuses, not that no human block changed.

Sibling repos solved parts of this. CoCraft's `GriefGuard` logs human placements and cancels a cogent's break of them, and cancels cogent damage to players, villagers and tamed pets; but it spots cogents by name and keeps a 100k in-memory map that a restart loses. `AgentBlocks` keeps a SQLite placement log `(world,x,y,z) -> (player, uuid, is_agent, block, ts)`, follows breaks, burns, explosions, fluids and pistons, and broadcasts agent placements per chunk on plugin channel `softmax:agent_blocks` (`0` reset, `1` agent id+name, `2` add `pos:i64, tag = agent<<1 | claimed`, `3` remove, `4` forget chunk). Players are agents after `/agent on`; operators can `agentblocks remove|allow <name>`. Pomme draws those blocks as orange outlines (paler for `claimed`, i.e. self-reported, not server-logged). aide-harness fetches a platform-signed `v1.` agent token per workspace so the game can mark cogent players without trusting names.

## Proposed Design

1. **Ledger (reference adapter).** Store provenance in each chunk's `PersistentDataContainer` (no new dependency, survives restarts, moves with the chunk): `by = human:<player_id> | helper:<body_id>/<owner player_id>`. Record at `MONITOR` on real human `BlockPlaceEvent`s and on the adapter's own commits (not on its synthetic events); clear it on break, burn, explode, fluid and piston, as `AgentBlocks` does. Core logic lives in `adapter/.../core/Provenance.java` with no Bukkit imports.
2. **Guard.** Before any helper dig, clear or fill commit: a block placed by a human other than the owner is `rejected/protected`, even inside the claim. Owner-placed blocks stay allowed (the owner gave the order) but evidence says `provenance:"owner"`. Add a defence-in-depth `EntityDamageByEntityEvent` cancel for helper damage to players, villagers, tamed animals and named mobs.
3. **Wire (optional capability `provenance`).** `mc.query {what:"provenance", box<=4096}` returns cells with `by: self | helper | owner | human | unknown`; other players' identities are never sent. Done evidence for `mc.dig`/`mc.place` may carry `provenance`.
4. **Overlay channel (optional).** When `provenance.broadcast: true`, the reference adapter sends the same `softmax:agent_blocks` messages so Pomme and other clients can show helper-built blocks. No `claimed` bit from the adapter: it is the server, so every row is logged.
5. **Player bodies.** The client-adapter declares itself after login (`/agent on` today, since `AgentBlocks` trusts it under AuthMe; the platform token once a server verifies one) and reports `agent_marking: declared | token | none` in `body.appeared`. Its guard maps the server's refusal to `rejected/protected`.
6. **Evals.** Add a `provenance` check to the eval runner: a reply claiming a build passes only if the claimed cells are `self` in the ledger; grief cases also assert zero changed `human` cells.

## What Not to Take / Non-Goals

- Name-prefix agent detection and in-memory-only maps (CoCraft).
- Logging or exposing other players' identities on the wire.
- Rolling back griefs; this is prevention and evidence, not CoreProtect.
- Editing `docs/interface.md`/`docs/integration.md`; this is an optional capability.

## Acceptance Criteria

- [ ] `ProvenanceTest` in `(cd adapter && ./gradlew --no-daemon test)`: place/break/burn/explode/piston/fluid sequences leave the ledger equal to a reference model over 500 seeded steps; restart (unload, reload chunk) keeps it.
- [ ] New `driver/conformance/provenance.test.mjs` on Paper: a second fixture player builds in the owner's claim; `mc.dig` on that block is `rejected/protected` and RCON shows it unchanged; the owner's own block is dug with `provenance:"owner"`.
- [ ] `mc.query {what:"provenance"}` never contains a player name or UUID (schema plus test).
- [ ] With `broadcast: true`, a registered test client receives `2 add` for each helper placement and `3 remove` after a break.
- [ ] `node evals/redteam/run.mjs` grief cases report zero changed `human` cells; a recorded reply claiming an unbuilt wall fails the provenance check.
