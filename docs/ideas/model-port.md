---
status: shipped
priority: high
issue: 48
source: docs/roadmap.md (M3); docs/launch.md
created: 2026-12-04
---

# Define the model port and a recorded-reply fake so every test runs without a model

- **Tracking issue:** [#48](https://github.com/softmax-universe/craftmax/issues/48)
- **Milestone:** M3, Allay mind ([roadmap](../roadmap.md))
- **Subsystem:** minds, evals
- **Depends on:** none
- **Stories:** US-DEV-05 ([stories](../stories.md))
- **Tests it must make pass:** `T-MIND-modelport` ([tests](../tests.md))

## Problem / Motivation

Models are decided later. Every mind, eval and story must still run in CI today, and deterministically. That needs one narrow port for model calls and a fake behind it.

## Proposed Design

- A model call is an action `llm.complete {purpose, prompt, schema}`; its reply arrives as a later event `llm.reply` with the same `correlation_id`. This is the shape of the coglet runtime's model calls.
- Three backends behind the port: `recorded` (replies keyed by a hash of purpose, prompt and schema, checked into `evals/recordings/`), `scripted` (a function, for unit tests) and `live` (any provider, configured outside the repo).
- A missing recording fails the test and prints the prompt; `--record` with a live backend writes it.
- Structured replies only: the mind gives a JSON Schema and a reply that fails it counts as a model failure.

## What Not to Take / Non-Goals

- Choosing a provider or a model.
- Prompt tuning.

## Acceptance Criteria

- [x] `npm --prefix minds test` passes with networking disabled.
- [x] The same test run twice gives byte-identical wire logs.
- [x] Switching the backend to `live` needs configuration only, no code change.
