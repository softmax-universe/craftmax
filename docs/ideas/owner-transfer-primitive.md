---
status: idea
priority: medium
issue: 180
source: optional-acts (#26); US-OWN-20; Repo Manager engineering ruling
created: 2026-12-05
---

# Freeze a required owner-transfer primitive before enabling give

## Problem / Motivation

US-OWN-20 and `T-JOB-give` require the owner's inventory to gain exactly the
count lost by the helper. The frozen required actions cannot express this:
`mc.store` targets coordinate-addressed containers, `mc.query` is read-only,
and there is no required owner-transfer or drop action. Chest delivery is not
owner delivery. Optional `mc.give` therefore cannot have an equivalent required
fallback today. This is the explicit give deferral from [#26](optional-acts.md),
not a claim that the owner-inventory story has passed.

## Proposed Design

Have the contract owner agree a separately frozen required owner-transfer
primitive with the server operator before implementation. Settle its name, arguments, owner-only
authorization, reach, inventory-full/partial semantics, item-component handling,
protection callbacks, receipt evidence and retry/idempotency behavior together.
Then implement it as the common protected commit path for optional `mc.give`
and its required-step fallback. Until then, preserve #53's `unsupported` result
with no mutation; do not advertise an executable give capability.

Reuse review: coworld-minecraft's `docs/OSS-SKILLS.md` and
`docs/CAPABILITIES.md` catalog gathering and container transfer but do not
supply the server operator's required owner-transfer contract or authority.

## What Not to Take / Non-Goals

- No changes to the frozen partner interface/integration docs in this idea PR.
- No expansion of `mc.store`, invented drop action, RCON fallback or chest-as-give.
- No operator server deliverable or production permission decisions in this fixture.

## Acceptance Criteria

- [ ] The server operator and the contract owner freeze a required owner-transfer primitive and its refusal/partial-progress semantics before implementation.
- [ ] US-OWN-20 / `T-JOB-give`: real owner inventory gains exactly the count the helper loses, preserving item components and total counts.
- [ ] Native give and the required fallback have equivalent observed owner/helper inventories after the primitive is frozen; before that, give returns unsupported without mutation.
- [ ] Foreign recipients, full inventory, out-of-reach, protection denial, deadline, Stop, disconnect and duplicate IDs cannot duplicate, lose or misdeliver items.
- [ ] Schemas/examples, server-agnostic protection tests and disposable-server wire/owner-client/RCON checks pass, with exact command outputs recorded.
