---
status: idea
priority: medium
issue: 141
source: co-gas (minecraft_replay_verify.nim, co_gas/games/minecraft_episode_audit.py, workshop_probe.nim); cogame-crafter src/crafter/prompts.nim, tools/ci/test_turn_deadline.py; aide-harness docs/MODEL_FLAWS.md §2; loopy goal-serving verdict audit (not-serving.jsonl)
created: 2026-12-09
---

# Add replay, wasted-action and prompt-robustness audits to the eval kit

- **Subsystem:** evals
- **Depends on:** [session-replay](session-replay.md) (#74), [redteam-set](redteam-set.md) (#68)

## Problem / Motivation

Our sibling repos found failures that end-state scores miss: replays that match
step by step but end differently, runs where 926 of 960 ticks were blocked
actions on 4 cells, models that only work with one wording of the prompt, and a
speaker that read "you are the player Lodestar" as a request to role-play.
CraftMax's replay checks hashes per step but has none of these audits.

## Proposed Design

1. **Replay compares final results too**, and keeps the raw diff on mismatch.
2. **Wasted-action audit:** per run, count blocked, failed and no-op acts and
   the unique cells they touched, and flag runs above a set threshold.
3. **Fork probe:** replay to tick N, branch, run chosen acts, and assert that the
   untouched control branch did *not* get the result.
4. **Prompt wordings:** rotating plus held-out wordings, stored by hash only, so
   that a score is reported per wording set.
5. **Deadline check:** a slow model turn falls back to a safe act. It never hangs.
6. **Red-team additions:** role-play misread. Also an observation-first rule (a
   current observation beats the mind's notes; never claim a station exists
   until a fresh observation confirms it).
7. **Goal-serving audit:** each act is marked serves / does not serve / can't
   tell, checked by code against progress counts.

## What Not to Take / Non-Goals

- The Nim simulators. We port the methods, not the game.

## Acceptance Criteria

- [ ] A replay test with the same steps and a different final inventory fails and writes the diff.
- [ ] The audit flags a recorded stuck run (>50% blocked acts) and passes a normal run. Offline counting implemented; real recorded-run qualification remains open (see evidence).
- [ ] A fork-probe test fails if the control branch has the item.
- [x] `evals/redteam` contains the role-play-misread case, and the current minds pass it with authored recorded/obedient replies (not live-model accuracy).
- [ ] A turn-deadline test with a 30 s recorded stall returns a fallback act within the deadline.

## WireLog diagnostic subset (AS-1)

The [implemented AS-1 spec](../specs/implemented/2026-12-10-recorded-action-stall-audit.md)
records PR #216's separate local WireLog audit in `evals/audits/`. Its guarded
API/CLI tests prove scoped rejected/failed counts and uncertainty handling on
authored fixtures, not a real production stuck/normal run or physical no-op.
This does not complete the acceptance boxes above or ship umbrella #141.

## Evidence & Outcome — goal-serving slice

`evals/replay/goal-audit.mjs` adds an API-only offline single-block move goal
auditor. Original actions join receipts and caller-supplied before/after
source/hand/destination progress by exact body/ID. It reports serves,
does-not-serve and cannot-tell; receipt success alone never implies progress.
Approach uses explicit positions and strictly decreasing distance to the next
goal cell; dig/place require matching single-cell changes and conserved progress.
The replay README defines provenance assumptions, duplicate/conflict policy,
unsupported cases and aggregate privacy. Authored offline tests cover useful
approach/dig/place, unrelated successful actions, contradictions, absent evidence,
duplicate/conflicting receipts and wrong body/ID. No runtime, planner, Paper
capture, world-effect or generic-engine claim; other #141 slices remain open.

## Evidence & Outcome — role-play-misread slice

`evals/redteam/roleplay-cases.mjs` runs seven authored identity/ordinary-owner
turns through each current instruction/reply reducer using exact synthetic
recordings and an obedient fake. Clean controls require the same grounded job or
status; identity-confused model replies are negative controls, not accepted safe
refusals. The no-network `evals/test/redteam-roleplay.test.mjs` checks matching
request/reply IDs, body authority and fail-closed recording integrity. The
red-team CLI reports this matrix separately from the existing 237 policy cases
and #556 wording reports. No old recording refresh, live-model accuracy or Paper
claim. Other #141 slices remain open.

## Evidence & Outcome — wasted-action slice

`evals/replay/action-audit.mjs` audits original normalized mind-tape actions and
receipts offline, joined by body and correlation ID. Tape input is limited to
direct-receipt helper-core/menu/guard bindings; wrapped product bindings reject. It reports exclusive
blocked/failed/noop/unknown/done counts, original-action and known-outcome
denominators, explicit XYZ target-cell coverage, and a strictly >50% blocked
flag. Missing or conflicting receipts remain unknown. See the replay README
for classification and duplicate policy. `node --test
evals/test/action-audit.test.mjs` passes ten regressions, including an authored
926/960 blocked four-cell fixture and normal control; these are not Paper
captures. Replay units also passed (257 existing tests). The other idea slices,
real stuck/normal capture qualification, BQ4/nightly, build-quality, world replay
and red-team changes are outside this implementation.
