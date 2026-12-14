---
status: idea
priority: medium
source: docs/ideas/obtain-diamond-progression-eval.md (slice 1 deferred work)
created: 2026-12-14
---

# Run the ObtainDiamond ladder on Paper: runner, baselines, probe-seeds, Crafter score

- **Subsystem:** evals (`evals/progression/`)
- **Depends on:** [obtain-diamond-progression-eval](obtain-diamond-progression-eval.md) slice 1 (`score.mjs`, `achievements.json`, `tune.mjs --check`), [job-suite](job-suite.md) host

## Problem / Motivation

Slice 1 ships the offline scorer and the tuning pin. Nothing yet plays an episode on
real Paper, so no episode result document, baseline comparison or seed split exists.

## Proposed Design

1. `run.mjs --baseline miner|scrounger --split practice|heldOut`: poll the RCON checks in
   `achievements.json` (`rungCommands`) each tick on the host from `evals/jobs/audited-world.mjs`,
   feed `{rung,tick,command,response}` rows to `scoreEpisode`, write
   `evals/out/progression/<seed>.json` with seed, source revision, body, `milestoneTick[11]`,
   deepest rung, deepest Y, `actionsDropped`, `repliesRepaired`, `fallbackTurns`, recorded model
   requests and wall time. Each unlocked rung keeps its `rcon` line.
2. `miner` (tuned priority ladder) and `scrounger` (naive) using only public acts. `tune.mjs`
   gains the sweep on the frozen seeds; `--check` re-runs it and compares the winner, and
   `--write` re-pins `baseline-tuning.json` (slice 1 pins the digest only).
3. `probe-seeds.mjs`: play `miner` over candidate seeds, record trees near spawn, reachable stone,
   iron and diamond within a bounded distance; reject failing seeds with the reason; split frozen
   seeds into practice and held-out (fills `seeds` in `baseline-tuning.json`).
4. `crafter-score.mjs`: refuse fewer than 10 episodes, else print `{score, episodes, rates}`;
   extend `achievements.json` with the survival achievements.

## Acceptance Criteria

- [ ] `node evals/progression/run.mjs --baseline miner --split practice` exits 0 and writes every result field; each unlocked rung carries its RCON line.
- [ ] On held-out seeds `miner` median score beats `scrounger` median; both numbers are in the evidence file.
- [ ] `node evals/progression/tune.mjs --check` re-runs the sweep and fails when the winner differs.
- [ ] `crafter-score.mjs` refuses fewer than 10 episodes.
- [ ] `probe-seeds.mjs` rejects a seed with no tree within the spawn radius and prints why.
