---
status: idea
priority: low
issue: 147
source: cocraft-coworld-factory plugin/velocity-reconnect (CoCraftReconnectPlugin.java), Velocity + PicoLimbo compose; tools/eval-cocraft/README.md (--tick-mode sprint, --tick-rate, --freeze-during-llm)
created: 2026-12-09
---

# Keep players connected through restarts, and control game time during evals

- **Subsystem:** demo, evals, ops
- **Depends on:** [two-server-border](two-server-border.md) (#32, shipped proxy rig)

## Problem / Motivation

A Paper restart kicks every player and helper. CoCraft parks players in a
PicoLimbo lobby behind Velocity, and a reconnect plugin sends them back as soon as
Paper answers a ping. Its eval runner also uses Paper's `/tick` to speed games
up (`sprint`, `--tick-rate`) and to freeze the world while the model thinks
(`--freeze-during-llm`), so slow inference does not cost game time.

## Proposed Design

1. The demo stack gains an optional Velocity + PicoLimbo profile, reusing the
   proxy from the two-server border rig. A test restarts Paper during a job and
   checks that the helper rejoins and the job resumes from current state.
2. The eval host supports `tickMode: normal|sprint|freeze-on-think`. It always
   restores `/tick unfreeze` and `/tick rate 20` on exit or signal.
3. Results record the tick mode, so scores from different modes are not mixed.

## What Not to Take / Non-Goals

- No production restart plan for CK's servers. This is for our demo and evals.
- Freezing is never on in latency or load tests.

## Acceptance Criteria

- [x] Disposable parking subset: `CRAFTMAX_RESTART_DISPOSABLE=yes npm --prefix driver run conformance -- --suite restart` keeps the owner proxy socket open across an owned Paper restart, reconciles stable logical custody and fresh stock, and completes the scripted job with NEW actions and no duplicate effects. See [profile and limits](../../demo/restart.md). This is not arbitrary job persistence or production restart qualification.
- [ ] An eval in `freeze-on-think` with a 5 s recorded model delay advances 0 ticks during the delay.
- [ ] A killed eval leaves the server at `/tick rate 20`, unfrozen.
