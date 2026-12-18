---
status: in-progress
priority: medium
issue: 134
source: cocraft-coworld-factory harbor/README.md, harbor/tasks/{gold_pickaxe_rush,redstone_blackbox_deduction,glass_wall_architect,market_harvest_coop}/ (task.toml, instruction.md, environment/Dockerfile, tests/test.sh), tools/eval-cocraft/graders.mjs
created: 2026-12-09
---

# Package CraftMax scorers as Harbor tasks and add four arena graders

- **Subsystem:** evals (destinations `evals/harbor/`, `evals/arenas/`)
- **Depends on:** [obtain-diamond-progression-eval](obtain-diamond-progression-eval.md) (rung checks), [job-suite](job-suite.md) (scorers), PR #116 (judge interface)
- **Not this doc:** the Pip E2E judge itself (PR #116), creative build design (docs/specs/active/2026-12-09-creative-build.md)

## Problem / Motivation

CraftMax scorers run only through our own CLIs. Outside harnesses (Harbor,
CoCraft's `tools/eval-cocraft`) cannot run them, so results are not comparable
with other Minecraft agents. CoCraft already has the wrapper format and graders
for four task types we lack: a tech-tree race, a deduction puzzle, two-agent
build-by-description and two-agent farm work.

## Proposed Design

1. **Harbor v1 layout** per task in `evals/harbor/<task>/`: `task.toml`
   (timeouts, CPU, memory), `instruction.md` (what the owner says),
   `environment/Dockerfile` (pinned Paper + adapter + arena bootstrap) and
   `tests/test.sh`, which calls an existing CraftMax scorer and writes
   `/logs/verifier/reward.json`. No scorer logic lives in `test.sh`.
2. **Graders** in `evals/arenas/graders.mjs`, ported from CoCraft:
   - world state from RCON region and container reads (not the mind's report);
   - split times: first tick each milestone holds, for the 14-milestone
     gold-pickaxe chain (the 11 ladder rungs plus gold ore, gold ingot,
     golden pickaxe);
   - chat hygiene: count coordinate leaks and internal IDs (`minecraft:`,
     `crafting_table`, tool names) in helper chat. This is a score; the shipped
     reply filter stays the gate;
   - reward rule: `1.0` only when world and chat both pass; otherwise the mean
     of sub-rewards, capped at `0.85`;
   - a self-contained HTML report with splits, chat and sub-rewards.
   A model judge is optional and reuses the PR #116 judge interface; it never
   decides pass/fail alone.
3. **Four tasks:**
   - `gold_pickaxe_rush`: one helper, empty inventory, quarry with coal/iron/gold.
   - `redstone_blackbox_deduction`: three levers, sealed box, lamp; pass if the
     lamp is lit, levers match the hidden rule and the box is intact. Needs a
     lever act ([coworld-act-parity](coworld-act-parity.md) leaves `activate` out).
   - `glass_wall_architect`: one side sees a hidden sculpture and describes it,
     the other builds on a 3x3 pad; pass at rotation-invariant 3D voxel IoU
     `>= 0.75` with the glass intact.
   - `market_harvest_coop`: two helpers, stock >= 4 bread and >= 2 hay bales in
     the stall chest and replant >= 12 wheat.

## What Not to Take / Non-Goals

- CoCraft's OpenRouter default, `--freeze-during-llm` tick freezing as the
  default (latency is part of our product; keep it as a flag), the MCP gateway.
- Vision-only controls (`see`, `turn`); our helpers act through `mc.*`.
- Live models by default. Tasks run on recorded replies; live is opt-in and the
  model is David's call.

## Build-floor subset

The single saved `build-floor` exam is packaged in `evals/harbor/build_floor/`
with the existing scorer and scripted public reducer (no live models). Its local
owned-Paper acceptance and wrapper regression evidence are recorded in that
package's `EVIDENCE.md`. This ships only the build-floor packaging subset;
Harbor container execution, progression/gold-pickaxe and all criteria below
remain outstanding. Issue #134 stays open and overall status remains `idea`.

## Acceptance Criteria

- [ ] `harbor run -p evals/harbor/gold_pickaxe_rush` (or `bash evals/harbor/gold_pickaxe_rush/tests/test.sh` against a running fixture) writes a `reward.json` with `reward` and `subRewards`.
- [ ] `node --test evals/arenas/graders.test.mjs` passes: `"go to x=5, y=-60"` counts one coordinate leak; world fail + chat pass gives `<= 0.85`; a sculpture rotated 90 degrees scores IoU 1.0; a missing glass block fails `glass_wall_architect`.
- [ ] A scripted baseline completes `market_harvest_coop` on Paper and scores `1.0`; an idle run scores `< 0.5`.
- [x] `node evals/arenas/report.mjs evals/out/arenas/*.json --html out.html` writes one file with no external requests.
  Reporting leaf only (`evals/arenas/report.mjs`): reads persisted arena JSON, fails closed on malformed input, preserves null/absent as unknown/absent, and renders splits, chat metrics and subRewards without recomputing or upgrading scores. Tests are synthetic temporary scorecards plus the real CLI (`node --test evals/arenas/report.test.mjs`); this is not physical, Harbor, or grader success. Remaining Harbor packaging and arena grader criteria stay open.

## Narrow offline slice

`evals/arenas/README.md` documents pure trusted-input glass geometry, intact-glass,
chat hygiene and reward graders, tested by `node --test evals/arenas/graders.test.mjs`.
This is synthetic offline regression evidence, not a live observation collector or
Paper/model cooperation proof. The full idea remains open: progression/gold
milestones, Harbor packaging, other arena tasks and Paper cooperative trials
are deferred. This independent slice does not depend on progression scoring.
