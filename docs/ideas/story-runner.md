---
status: shipped
priority: high
issue: 65
source: docs/roadmap.md (M4); docs/launch.md
created: 2026-12-04
---

# Make every user story an executable script with three views

- **Tracking issue:** [#65](https://github.com/softmax-universe/craftmax/issues/65)
- **Milestone:** M4, Evals and the gate ([roadmap](../roadmap.md))
- **Subsystem:** evals
- **Depends on:** [simulated-owner](simulated-owner.md)
- **Stories:** US-DEV-07 ([stories](../stories.md))
- **Tests it must make pass:** `T-STORY-*` ([tests](../tests.md))

## Problem / Motivation

`docs/stories.md` lists what players, the server operator and operators should be able to do. A story that isn't run is a hope. Each one needs a script that fails when the story stops being true.

## Proposed Design

- `stories/<id>.yaml`, one per story in stories.md: fixture world, simulated-owner steps, and assertions on the wire log, the owner's client and the server (RCON).
- `node evals/stories/run.mjs [--id US-OWN-03] [--mind real|script]` prints pass or fail per story with the transcript.
- A coverage check: every story ID in stories.md has a script or an explicit `manual:` reason, and every script names a story that exists.
- Stories that need the server operator (staging, their moderation) are tagged `needs: server` and skipped locally with that reason.

## What Not to Take / Non-Goals

- Screenshot or video comparison.

## Acceptance Criteria

- [x] `node evals/stories/run.mjs --check-coverage` exits 0.
- [x] The story table in stories.md gains a status column generated from the last run on main.
- [x] A deliberately broken rule in the reference adapter (claims off) fails the neighbour stories and nothing unrelated.
## Evidence & Current Scope

`node evals/stories/run.mjs --check-coverage` prints `{ "coverage": "passed", "stories": 75, "executable": 6, "manual": 69, "server": 3 }`. Every deferred story names its owning idea; no unit/fake test is promoted to a three-view pass.

Current command for the version-mismatch story: `eval "$(demo/server.sh env)"; node evals/stories/run.mjs --id US-SRV-07`. Before the ID rename, the equivalent story recorded four passing assertions: owner online before/after, actual hello unsupported_version with close 4002 and zero schema violations, and StoryOwner present in the independent RCON player list. That historical result is not execution evidence for the renamed ID; `US-SRV-07` remains `not run` in the committed status snapshot until a current-catalog main run is imported.

Historical pre-rename verification: `npm --prefix evals test`: 46 tests, 45 pass, 0 fail, 1 real-player gate skipped. `npm --prefix driver test`: 162 pass. `(cd adapter && ./gradlew --no-daemon test)`: BUILD SUCCESSFUL, 187 tests, 0 failures/errors/skips. Real owner regression suite: 10/10. See [runner documentation](../../evals/stories/README.md).

`node evals/stories/status.mjs` imported actual main demo run 47339432873 at `a9a1f31bda61bcf9602aeae132365c38727b76b2`: 75 table rows, 1 executed/pass. The newly executable neighbour story is honestly `not run` in that older main snapshot; 73 deferrals (3 need the server operator) remain non-passes. Five status regressions cover provenance rejection, three-view validation, summary consistency and idempotent rendering.

`node evals/stories/claims-mutation.mjs` builds the real Paper adapter and a disposable source copy with exactly the block claim gate removed. Full catalog baseline: 75 stories, 2 passed, 0 failed, 73 skipped. Claims off: 1 passed, 1 failed (`US-NBR-01` only), 73 skipped. Restored original jar on a fresh world: 2 passed, 0 failed, 73 skipped. Both `mc.dig` and `mc.place` report `done` only on the mutant; the independent client and RCON show the changed neighbour block and hand, so all six assertions fail. The unrelated version-refusal story stays green. This proves the reference adapter's implemented block protection, not future container rules or a production mind's clean-run policy. The harness never edits the checkout's adapter or adds a bypass setting.

Coverage explicitly allows manual reasons; this ships the runner, not all 75 product features. `--mind real` explicitly refuses until integration with the recorded-reply port is implemented; script mode never chooses a provider/model. All model-driven future stories must use that port's recorded replies.
