# Advisory hypothesis ledger (offline reference)

Import `HypothesisLedger` directly from `hypotheses.js`. Nothing imports it into
core, programs, Flightdeck or a default planner. This is the first bounded slice
of `docs/ideas/evobelief-falsifiable-world-model-ledger.md`, not completion of that
proposal: the mutable-world Paper acceptance fixture remains unimplemented.

Required invariants

- Explicit `enabled:true` plus trusted host `ownerId` (`p_*`) and `worldId` are
  required. The owner/world tuple selects a dedicated HelperMemory checkpoint.
  The host owns authentication and serializes all writers for that tuple.
- Every status is advisory only, including `verified`. No belief grants world,
  visibility, claim, safety, owner-delegation or action authority. No autonomous
  probes, inference calls or default planner changes are included.
- A hypothesis has bounded symbolic tokens for `id`, `precondition`, `action`,
  and `predicted_outcome`; these are host vocabulary, not raw text/chat. Extra
  input properties are projected away. Reader APIs require exact owner AND world;
  delegates/shared memberships never grant access. Checkpoints are host-private.
- `propose` creates a candidate. `observe` accepts typed `{id, episode,
  coordinate:{x,y,z}}` supplied by the trusted host. Promotion requires at least
  two supporting observations with different IDs, different episodes AND different
  integer coordinates. Same-episode or same-coordinate observations do not count.
  The library does not attest that caller-supplied observations happened in Paper.
- Any `observe(..., {counterexample:true})` retires the belief immediately, even
  from a previously supporting episode/coordinate. Retirement is terminal.
  `narrow(id, precondition)` is an explicit host operation on non-retired beliefs;
  it clears old support, becomes narrowed, and requires fresh independent support.
  Narrowing is not automatic inference, and this slice chooses retirement for
  counterexamples rather than inventing a narrower precondition.
- Retain at most 32 rows, 16 supporting observations per row and 96 KiB ledger
  JSON. Full support rejects new evidence without evicting dedupe identities.
  New hypotheses evict the oldest retired row first, otherwise the oldest row.
  Whole-row eviction forgets that ID and its evidence; this is a bounded advisory
  cache, not a permanent replay/authorization ledger. Narrowing also starts a new
  validation context. No safety or controller dedupe state is affected.
- Existing HelperMemory fsync/generation/atomic CURRENT publication is reused,
  with its local POSIX filesystem, private-root and single-writer assumptions.
  Corrupt committed state throws rather than resetting beliefs, including a
  missing ledger in an existing committed checkpoint. No new persistence protocol.

Suggested use

    const ledger = new HypothesisLedger(root, {
      enabled:true, ownerId:'p_owner', worldId:'server-world'
    });
    ledger.propose({id:'route', precondition:'loaded', action:'inspect',
      predicted_outcome:'clear'});
    ledger.observe('route', {id:'receipt-1', episode:'episode-1',
      coordinate:{x:1,y:64,z:2}});
    const advisory = ledger.read({readerId:'p_owner', worldId:'server-world'});

Verification (offline, not physical world acceptance)

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/hypotheses.test.js

Tests cover reopen, exact scope privacy, positive projection, independent support,
duplicate evidence, narrowing, counterexamples, retention and committed corruption.

The safety regression proposes and observes a bypass candidate alongside a verified
`host_token_required` belief. Injected safety-token, delegation and controller
properties are discarded; the verified row and external host state stay unchanged.
A test-local opaque host token and the shipped `instructionDispatchable` guard
provide positive and negative admission controls: every ledger status remains
advisory, and neither a belief nor its predicted outcome can supply the token or
replace revoked delegation / controller outbox admission. This is an offline host
fixture, not a new production safety-token API or planner integration.

The blocked-path fixture supplies authored host observations through `observe()`: a
counterexample retires the old route, and an explicitly host-proposed detour needs
two fresh independent observations. No replacement is inferred automatically.
This simulates a changed world rule offline; it is not Paper world mutation,
physical acceptance, autonomous probing or evidence that a route is safe.
