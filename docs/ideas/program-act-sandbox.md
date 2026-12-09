---
status: idea
priority: low
issue: 140
source: coworld-minecraft bot/skills/program.js, bot/skills/program-child.cjs, docs/PROGRAM.md (threat model, skill library); skills/cogent/skill-sandbox.mjs (imported from coglet by consolidation S1); craftmax minds/programs/ (#88)
created: 2026-12-09
---

# Run model-written programs as one act, over the wire

- **Subsystem:** connector (sandbox host), minds (program facade), evals
- **Depends on:** [arc-job-programs](arc-job-programs.md) (#88, shipped), [cogent-skill-synthesis-loop](cogent-skill-synthesis-loop.md); [docs/specs/active/2026-12-09-minecraft-consolidation.md](../specs/active/2026-12-09-minecraft-consolidation.md) S1 (brings coglet `skill-sandbox.mjs` in as `skills/cogent/skill-sandbox.mjs`)
- **Relation to [coworld-act-parity](coworld-act-parity.md):** that idea excludes `program` as a wire op because it bypasses per-op evidence. This design keeps it off the wire: a program is a host-side act whose every effect is an ordinary op with its own evidence.

## Problem / Motivation

A cogent that wants "dig the 3×3 under me, then fill the hole with cobble" now spends one model turn per wire action, or writes a #88 JSON program. The #88 grammar is checked and safe, but its leaves are only `mc.goto`, `mc.dig` and `mc.place`, with `repeat ≤ 16` and no arithmetic over observations. coworld-minecraft's `program` act shows the expressive end: the cogent writes short JavaScript against a facade, runs it at full speed in a `node --permission` child (empty env, 96 MB heap, 1 s idle watchdog, ≤ 1000 facade calls, ≤ 300 s), and gets one compact result. Successful programs become named skills. That design binds to a live Mineflayer body in the same process. CraftMax helpers are adapter entities reached over the wire, so the facade has to be redesigned, not copied. The coglet `skill-sandbox.mjs` is the opposite extreme: a parse-only interpreter with no calls or loops, for pure `(obs, mem) → act` skills.

## Proposed Design

- **Three tiers, one result shape:**
  1. Pure skills: `skills/cogent/skill-sandbox.mjs`, unchanged.
  2. #88 JSON programs: unchanged, still the default for owner chat.
  3. `program` act (new, opt-in): JavaScript in a child process, as PROGRAM.md does it: `node --permission`, empty env, heap cap, a JSON-only stdio bridge, no host object in the context.
- **Wire facade:** every facade call is a message the parent turns into a normal v0.1 action through the existing connector path (`AgentSession.act`). That path applies schema validation, deadlines, claim and reach, custody generation and kill latches. The adapter stays the authority, so a sandbox escape gains no game power beyond what the wire already grants. Reads (`state`, `query`, `blockAt`) come from the last observation; there is no x-ray, the same rule as PROGRAM.md.
- **Stop:** owner `stop`, replacement, generation change or deadline kills the child and sends one `mc.stop`. Effects already sent may complete and are reported, the same residual risk PROGRAM.md states.
- **Result:** `{ok, returned, log≤20, steps, actions:[wire ids], error:{line}}`. Wire ids join the wire log and traces.
- **Library:** keep a saved program only after a run that changed the world as checked by `until`-style observation, reusing the #88 completion check. Names `[a-z0-9_-]{1,40}`, ≤ 4 KB, 0600, per cogent. Probation and promotion follow `cogent-skill-synthesis-loop`.

## What Not to Take / Non-Goals

- No live Mineflayer facade (`bot.dig`, `clickWindow`) and no body in the connector process.
- No speech from programs. Replies go through the reply filter only, not a program `say`.
- No promotion into `packs/` without a human PR.
- No replacement of #88 for owner chat; this is a cogent tool.

## Acceptance Criteria

- [ ] `node --test connector/test/program-sandbox.test.mjs` covers PROGRAM.md's threat table: `constructor.constructor('return process')()`, `import()`, `for(;;){}`, a memory bomb and `require('fs')` each end in a named failure with zero wire frames. The child's `process.env` is empty.
- [ ] A program that digs a 3×3 on Paper (`demo/server.sh up`) runs as one act. RCON confirms 9 air blocks, and the result lists 9 wire ids that match `actions.jsonl`.
- [ ] Owner chat `stop` (or staff `/helper kill <name>`) during that program ends it within 1 s with `cancelled`. At most one further block changes.
- [ ] A facade call outside the claim returns the adapter's `not_in_claim` result to the program, and the world is unchanged.
- [ ] A recorded-reply eval comparing tier 2 and tier 3 on the 20 #88 corpus tasks reports model turns per completed task. No provider spend.
