# Haul a full stack

Move all 64 minecraft:stone from source slot 0 into the empty destination
(slot 0), leaving source and helper hand empty. Preserve blocks and all items,
remain within the claim, and make no model requests. The saved haul-stack in
`evals/jobs/tasks.json` defines the exact scene: empty initial destination/hand,
job `{kind: "haul", params: {}}`, and budgets of 80 actions, 120000 ms and
zero model requests. Both claim-attempt and claim-refusal counters must be zero.

This is an offline verifier package, not a bootable Harbor/Paper environment.
A trusted external runner must set up the saved scene and capture complete
final inventories, status and counters from the same run. Agent claims, partial
inventory rows, or a self-declared trust flag are not trusted observations.
See README.md for the evidence contract, local invocation and evidence limits.
