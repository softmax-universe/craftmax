---
status: idea
priority: high
issue: 296
source: "#56 reference-fixture closeout; PR255 and PR264 host contracts"
created: 2026-12-06
---

# Deliver authoritative production exclusive custody for observed-job recovery

- **Tracking issue:** [#296](https://github.com/softmax-universe/craftmax/issues/296)
- **Subsystem:** minds, connector
- **Depends on:** [resume-from-state](resume-from-state.md); product-host engineering owned by [reply-filter](reply-filter.md) (#71)

## Problem / Motivation

#56 proves recovery on the reference-adapter fixture host + recorded-reply port,
not production custody. Its callback host deliberately remains product-unreachable.
The wire supplies no claim/custody revision feed; permissive fixture authorization
and matching inventory totals cannot establish continuous exclusive ownership.

## Proposed Design

Required invariant: server-owned authority excludes external player, hopper, plugin
and other helper writes to the original goal cells, helper inventory and distinct
source/destination inventories continuously across route loss and process/server
restart. Stable inventory identity must detect replacement and aliases (including
shared chest halves); ownership/access changes invalidate the immutable original
admission, even if observed totals are unchanged. Missing, stale or revoked
authority fails closed before every send; a new instruction is required after
invalidation, never silent rebinding of the old goal.

Identify the authoritative producer and integration contract before implementation.
Keep runtime state outside the server process. A private durable host must combine
this authority with authenticated route epochs, old-dispatcher fencing and the
existing mandatory owner-bound text gate. Filesystem locks and Connector route
fences do not exclude game-world writers. Reuse #71 host engineering, rather than
building a parallel host here. `coworld-minecraft`'s OSS-SKILLS/CAPABILITIES catalogs
were checked: body protection/actions are not a cross-disconnect custody producer.

## What Not to Take / Non-Goals

No partner-contract edit or operator commitment is authorized. No permissive
callback, forged revision, census relaxation, production rollout, model/provider
choice, load-soak revival or numeric launch/recovery threshold is implied. Walking
haul/build and give (#180) are not enabled by this idea.

## Acceptance Criteria

- [ ] Identify the server-owned producer, resource identity/alias rules, revocation
  semantics and restart continuity; separately authorize any contract change.
- [ ] Add recorded-reply host tests that interrupt at mutation boundaries while
  real external writers attempt changes; permission loss/replacement/aliases and
  same-total swaps must invalidate admission with no subsequent job effects.
- [ ] Qualify the actual host with authenticated reconnect and SIGKILL/server
  restart, independent world/container/hand conservation, stale-route denial and
  mandatory text-gate tests; record commands, counts and source hashes.
- [ ] Preserve product-unreachable recovery until the producer and complete host
  pass qualification; fail closed on missing or stale authority. No scale proof.
