---
status: shipped
priority: high
issue: 1
source: MineDojo/Voyager; softmax-universe/coworld-minecraft docs/OSS-SKILLS.md
created: 2026-12-03
---

# Add Voyager-style self-verification and skill retrieval to helper skills

- **Tracking issue:** [#1](https://github.com/softmax-universe/craftmax/issues/1)
- **Reference:** [MineDojo/Voyager](https://github.com/MineDojo/Voyager); [coworld-minecraft's OSS skill port](https://github.com/softmax-universe/coworld-minecraft/blob/main/docs/OSS-SKILLS.md).

## Problem / Motivation

coworld-minecraft already ported Voyager's control primitives and its learned skill library (133 skills over 3 trials) into body acts and starter skills, including the `tech_tree` chain. So the skills themselves are done. What is not yet taken is Voyager's loop around them: checking that a skill really did what it claimed before trusting it, and retrieving only the few relevant skills to show the model. Helpers need both: the allay's `build` and `haul` jobs are long, and a skill library that grows through the factory can't all go into a prompt.

## Proposed Design

1. **Self-verification.** After a task, the skill checks the expected world state (blocks placed match the design, items arrived in the chest) from `mc.state` and `mc.query` results, not from the action result alone. A skill counts as working only after verified runs; failures are recorded as evidence. Reuse coworld-minecraft's receipt `evidence` and `program` `expect` fields where they fit.
2. **Skill retrieval.** Index skills by a one-line description and their capability requirements; the slow path shows the model the top few for the instruction and the body's capabilities.
3. Record which Voyager parts are adopted, adapted or skipped in `docs/design.md`.

## What Not to Take / Non-Goals

- Re-porting Voyager skills: coworld-minecraft already did it.
- Voyager's free-roaming self-set curriculum: helpers work on owner-given jobs inside a claim.
- Running model-written code outside a sandbox or outside the `mc.*` contract.

## Acceptance Criteria

- [x] A table (Voyager part → craftmax piece → adopt / adapt / skip, with reason) in `docs/design.md`, noting what coworld-minecraft already covers.
- [x] A self-verification check specified for the allay's `build` and `haul` skills, with the world state each one reads.
- [x] A skill-retrieval approach chosen: how skills are described, indexed and filtered by capability.

## Evidence & Outcome

Implemented at the shipped `skills/cogent/` pack boundary: host-owned build and
haul checks, terminal per-task run evidence, and capability-filtered top-k metadata
in synthesis context. `node --test skills/cogent/tests/*.test.mjs` covers valid
world outcomes, lying receipts, incomplete/conflicting observations, preexisting
chest stock, partial deliveries, lost receipts, read faults and indexed retrieval.
See `docs/design.md#voyager-style-skill-verification-and-retrieval-1` for scope and
limitations; this does not claim deployed mappings or physical Paper verification.
