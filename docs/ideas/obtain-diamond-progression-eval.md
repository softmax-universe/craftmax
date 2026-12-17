---
status: in-progress
priority: high
issue: 137
source: cogame-minecraft src/minecraft/{milestones,baselines}.nim, tools/{tune_baselines,probe_seeds}.nim, tools/ci/baseline_tuning.json; cogame-crafter tools/crafter_score.py, docs/ACHIEVEMENTS.md; coworld-builder runs/2026-08-29-minecraft/design.md (playability post-pass); co-gas new-coworld-leagues/minecraft-{workshop-anchor,observed-route,verified-workshop}/README.md
created: 2026-12-09
---

# Score survival progression on real Paper with the ObtainDiamond ladder

- **Subsystem:** evals (destination `evals/progression/`)
- **Depends on:** [job-suite](job-suite.md) (#66, host and plots), [wayfolk-craft-chain-and-smelting](wayfolk-craft-chain-and-smelting.md) (shipped planner), crafting/smelting acts (PR #119, #118)
- **Not this doc:** fixed build/mine/haul exams (job-suite), NL scenario judging (PR #116 Pip E2E), helper-vs-idle harm (counterfactual-helper-evals)

## Problem / Motivation

The job suite checks short jobs on saved worlds. Nothing measures whether a
body can go from an empty inventory to a diamond on a normal world, how far it
gets, and how fast. Without that number we cannot compare a model mind with a
scripted one. co-gas found the answer can be "the script wins": the tuned
scripted `miner` ladder averaged 1,151,357.5 over two hosted episodes and reached
diamond, while every LLM prompt tried regressed (observed-route and
verified-workshop fell from 511,039 to about 255,500 on the productive seed).

## Proposed Design

1. **Eleven rungs:** log, planks, crafting_table, wooden_pickaxe, cobblestone,
   stone_pickaxe, iron_ore, furnace, iron_ingot, iron_pickaxe, diamond. Each rung
   unlocks once, at the first tick its RCON check is true
   (`execute if items entity <body> container.* minecraft:<item>` or a block
   check), never from the mind's own report. Reuse the RCON reading pattern in
   `evals/jobs/audited-world.mjs`.
2. **Score:** `1000 * sum(2^i for unlocked rung i) + max(0, maxTicks - deepestTick)`.
   One rung higher always beats every mix of lower rungs; the tick term only
   breaks ties (same as cogame-minecraft `episodeScore`).
3. **Fixed results document** per episode: seed, source revision, body,
   `milestoneTick[11]`, deepest rung, deepest Y reached, `actionsDropped`,
   `repliesRepaired`, `fallbackTurns`, recorded model requests, wall time.
4. **Two scripted baselines** using only public acts: a tuned `miner` priority
   ladder and a naive `scrounger`. Parameters live in
   `evals/progression/baseline-tuning.json`; `tune.mjs --check` re-runs the sweep on
   the frozen seeds and fails if the winner differs. This runs nightly or on
   request, not in the fast gate.
5. **Seeds:** `probe-seeds.mjs` plays `miner` over candidate seeds and records,
   per seed, trees near spawn, stone reachable, iron and diamond within a bounded
   distance. Seeds that fail are rejected with the reason, not edited. Frozen
   seeds are split into practice and held-out.
6. **Crafter score** over at least 10 episodes:
   `S = exp(mean_i ln(1 + 100 p_i)) - 1`, where `p_i` is the success rate of
   achievement `i`. Achievements are the 11 rungs plus survival ones the shipped
   client-adapter skills can do: eat (`survival-eat`), sleep through a night
   (`survival-sleep`), kill a zombie and a skeleton (`survival-attack`), plant a
   sapling or crop (`survival-till-sow`, forestry), trade with a villager
   (`survival-trade`), place a torch. The list is frozen in
   `achievements.json`; each unlocks once with its tick.

## What Not to Take / Non-Goals

- The Nim simulator, its fog grid or its world post-pass; we run real Paper.
- Ranking by the Crafter score; the ladder score ranks, S is a report.
- Picking models. Model minds run on recorded replies by default; `--live` is
  opt-in and David chooses the model.
- Rewriting rungs to suit a mind that cannot reach them: a missing act is
  reported as the blocker for that rung.

## Acceptance Criteria

- [ ] `node evals/progression/run.mjs --baseline miner --split practice` exits 0 and writes `evals/out/progression/<seed>.json` with every field in item 3; each unlocked rung carries the RCON line that proved it.
- [ ] `node --test evals/progression/score.test.mjs` passes, including: a rung reported by the mind but absent from RCON scores 0; for every pair of rung sets, the higher deepest rung wins; equal sets rank by earlier deepest tick.
- [ ] `node evals/progression/tune.mjs --check` exits non-zero after one value in `baseline-tuning.json` is changed by hand.
- [ ] On the held-out seeds, `miner` median score is higher than `scrounger` median; both numbers are in the evidence file.
- [ ] `node evals/progression/crafter-score.mjs evals/out/progression/` refuses fewer than 10 episodes and prints `{score, episodes, rates}` otherwise.
- [ ] `probe-seeds.mjs` rejects a seed with no tree within the spawn radius and prints why.

## Slice status

- Slice 1 (offline): `score.mjs`, `achievements.json`, `baseline-tuning.json` + `tune.mjs --check/--write` (digest pin), `score.test.mjs`. Covers criteria 2 and 3 (the pin; the sweep re-run is deferred).
- Deferred to [obtain-diamond-progression-runner](obtain-diamond-progression-runner.md): `run.mjs`, baselines, `probe-seeds.mjs`, `crafter-score.mjs`, held-out comparison (criteria 1, 4, 5, 6).
