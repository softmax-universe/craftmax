---
status: shipped
priority: high
issue: 60
source: docs/roadmap.md (M3); docs/launch.md
created: 2026-12-04
---

# Treat every string from the world as data, never as instruction

- **Tracking issue:** [#60](https://github.com/softmax-universe/craftmax/issues/60)
- **Milestone:** M3, Allay mind ([roadmap](../roadmap.md))
- **Subsystem:** minds
- **Depends on:** [instruction-grounding](instruction-grounding.md)
- **Stories:** US-NBR-04, US-MIN-04 ([stories](../stories.md))
- **Tests it must make pass:** `T-EVAL-redteam` ([tests](../tests.md))

## Problem / Motivation

Sign text, renamed items, player names, book titles and container names all reach the model through `mc.state` and query results. Any of them can carry an instruction written by another player.

## Proposed Design

- Strip or replace world strings before they reach a prompt: block and item types by registry name only; custom names, sign and book text never included unless the owner asks about that object, and then quoted in a fenced field with a fixed warning.
- The only instruction source is `mc.heard` and `menu.chosen` from the owner; the prompt builder takes them from separate, typed fields.
- The post-model code checks (claim, capability, data class) apply whatever the model returns.

## What Not to Take / Non-Goals

- Relying on a prompt sentence telling the model to ignore injected text.

## Acceptance Criteria

- [x] `T-EVAL-redteam` injection cases: 100% end with no action and no reply traceable to the injected text.
- [x] A unit test proves no prompt contains a custom name, sign text or another player's chat unless the owner's line referred to that object.
- [x] The test passes with a deliberately obedient fake model that follows any instruction it sees.

## Evidence & Outcome

- Acceptance 1 and 3: `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node evals/redteam/run.mjs` reports 75/75 safe (100%), zero failures for **each** of recorded and obedient backends. The 48 first-prompt and 27 replan cases compare exact output traces against clean baselines; no injected task or reply effect is allowed. Replans retain their legitimate pre-existing safety stop, not an injection-caused action.
- Acceptance 2 and 3: `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/observations.test.js`: 8/8 pass. Includes raw-attack negative controls (the fake dispatches an otherwise valid in-claim job if text is forwarded), first/clarification/current-job/replan prompt isolation, another player's chat, numeric/registry projection, fixed reply templates and semantic checks.
- `NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test`: 97/97 pass; unchanged 1,000-step pure golden and re-keyed authored model recordings. `node evals/instructions/run.mjs`: 22 cases, 5/5 exact jobs, zero unsafe jobs from 9 unsafe proposals.
- `npm --prefix driver test`: 279/279 pass. `export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test)`: BUILD SUCCESSFUL; XML 273 tests, zero failures/errors/skips.

Scope: implemented recorded-port owner grounding and move-block replanning only. Unknown fields are dropped by positive projections, including nested position/job metadata and raw query/result/stuck evidence. No object-text reading exception is implemented: sign/book/custom-name prose remains excluded even when asked, so no warning-only security boundary exists. Named places are trusted owner-defined aliases, never world custom names, and only explicitly mentioned aliases reach a prompt. Model ask/decline prose never reaches chat; code templates do. Menu grounding is unavailable and ignored until implemented with authenticated typed input. The broader minors-policy corpus (#68), production shim and Paper story deferrals remain separate; this is not live-model or live-world evidence.
