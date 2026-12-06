---
status: shipped
priority: medium
issue: 57
source: docs/roadmap.md (M3); docs/launch.md
created: 2026-12-04
---

# Work while the owner is away when the setting allows, and report on return

- **Tracking issue:** [#57](https://github.com/softmax-universe/craftmax/issues/57)
- **Milestone:** M3, Allay mind ([roadmap](../roadmap.md))
- **Subsystem:** minds
- **Depends on:** [resume-from-state](resume-from-state.md), [owner-away-setting](owner-away-setting.md)
- **Stories:** US-OWN-16, US-OWN-17 ([stories](../stories.md))
- **Tests it must make pass:** `T-STORY-US-OWN-17` ([tests](../tests.md))

## Problem / Motivation

With away work on, the helper finishes its job with nobody to talk to. It must not call the model for chat, must stop cleanly at the server operator's cap, and must tell the owner what happened when they return.

## Proposed Design

- When `owner.online` is false: off → the job is parked in memory; on → the job continues with replies suppressed and stuck cases parked instead of escalated to chat.
- On return (`owner.online` true): one summary reply (done, how far, or what stopped it).
- `away_cap` and `owner_away` rejections park the job without counting as failures.

## What Not to Take / Non-Goals

- Starting new jobs while the owner is away.

## First slice — pure reference build policy

`minds/away/` adds an opt-in pure build policy using the landed observed-state
reconciler. Offline tests cover zero off-mode emissions, eight unique on-mode
placements with no text/model, a three-cell cap, one return-summary intent,
stuck parking and fresh age/claim admission. This is not a durable host, physical
Paper or owner-visible five-second story proof. No acceptance box was inferred
from simulation. The physical closeout below supersedes that slice. Other typed families and product
text/route/custody composition remain unwired. See the
[required invariant and host contract](../../minds/away/README.md).

Command: `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/away.test.js`.

## Acceptance Criteria

- [x] With away work off, zero actions are sent between the owner leaving and returning.
- [x] With it on, a build finishes, zero `mc.reply` and zero chat-purpose model calls are sent while away, and one summary arrives within 5 s of the return.
- [x] Hitting the cap parks the job and the summary says how far it got.

## Evidence and scope

`AwayBuildRuntime` atomically persists the build policy and outbox, discards old
work/queued text at logout, independently sends stuck Stop and return summary,
never replays uncertainty after process death, and admits continuation only via
fresh age/claim/epoch and the landed stop/reinspection barrier. Fixed summaries
pass the shared-owner `OwnerTextGate` and actual reference moderator unchanged.

With the owned loopback TEST cap20 (not a production policy decision),
`CRAFTMAX_AWAY_PAPER=1 node --test evals/jobs/away-paper.test.mjs` passes all three
off/on/cap cases. Off sends0 actions during observed absence; on completes2/2
cells with17 offline actions; cap parks at2/8 after20 admissions and a refused
attempt. All have0 offline replies/model calls, one owner-visible exact summary,
independent wire/player/RCON agreement and12 conserved items. `US-OWN-17` is now
executable via `node evals/stories/run.mjs --id US-OWN-17`, also with
`--data-class adult`; each run checks all three views and the <=5s return window.
See [retained command outputs and source hashes](../evidence/away-mode/README.md).

This completes the stated build acceptance on the reference-adapter fixture host,
matching #56's explicit reference scope. It does not ship a production runtime,
manufacture exclusive world custody (#296), connect the product text/route host
(#71), start new offline jobs, or enable other typed families. The callback seam
remains product-unreachable. No live model/provider or operator production cap is
chosen; typed builds need no model calls at all.
