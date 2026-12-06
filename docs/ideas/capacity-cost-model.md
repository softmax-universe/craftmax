---
status: idea
priority: medium
issue: 81
source: docs/roadmap.md (M6); docs/launch.md
created: 2026-12-04
---

# Write the capacity and cost model from measured numbers

- **Tracking issue:** [#81](https://github.com/softmax-universe/craftmax/issues/81)
- **Milestone:** M6, Safety, debugging, views and operations ([roadmap](../roadmap.md))
- **Subsystem:** ops, core_design
- **Depends on:** [aide-scale-check](aide-scale-check.md), [load-and-soak](load-and-soak.md)
- **Stories:** US-OPS-07 ([stories](../stories.md))
- **Tests it must make pass:** none ([tests](../tests.md))

## Problem / Motivation

Cost per helper-hour and helpers per instance decide whether launch is affordable and how many machines either side needs. Today both are guesses.

## Proposed Design

- A small model (a script and a page): inputs are measured helpers per instance, steps and model requests per helper-hour by activity, cache hit rate for villagers, and price placeholders for compute and model calls.
- Outputs: instances and spend at 1,000, 3,000 and 10,000 helpers; cost per helper-hour and per active owner per day.
- Model prices are parameters; no model is assumed.

## What Not to Take / Non-Goals

- Commercial terms or who pays; deferred.

## Acceptance Criteria

- [ ] `python3 ops/capacity.py` prints the table from the committed measurements.
- [ ] launch.md's cost gate has a proposed number derived from it.
- [ ] The sizing guidance for an operator-hosted runtime is one paragraph in the image's install doc.
