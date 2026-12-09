# Production readiness: REQUEST_CHANGES

Required invariant: continuous exclusive server-derived world/inventory custody,
including equal-content replacement and retained aliases, with original epoch,
lease/resource generation and acknowledged-sequence consumption by real helper
resume/commit. This is unchanged; no narrower completion is proposed here.

The integrated implementation does not meet that invariant. Do not mark PR #80
ready, merge it as the prerequisite, or release the dependent card on the basis of
partial-ledger native controls or modeled adapter tests.

## Concrete production gaps

- `MonitorRuntime` constructs its production ledger with an always-false admission
  predicate and reports `qualified=false`. This is intentional fail-closed
  behavior, not a feature flag to turn on after unit tests pass.
- `WriteBoundary.bindAndAcquire` atomically stages a supplied plan; it does not
  establish authoritative server/world/helper identities or completeness of that
  plan. No complete production binder installs `SessionBindings`.
- `PaperChunkRegistrationPlan` explicitly leaves server world registration,
  remaining lookup/cache alternatives and canonical metadata outside its partial
  ancestry projection. All admitted terminal container/equipment/PDC roots and
  both physical chest halves must be joined under the same admission.
- `PaperItemGraph` supports only selected component identities/types, rejects
  ordinary rich defaults and non-null Bukkit/entity backreferences, and scopes
  registry identities as external constants. It is not a complete normal-item
  profile. Original prototypes must not be stripped to obtain a grant.
- Real adapter native private commit anchors and complete writer policy have not
  been qualified against an assembled production binding. A TEST fixture's
  provenance anchor does not establish the adapter's call-path authority.
- Partial API hooks and application store instrumentation do not certify all
  native/JDK/indirect paths. Unknown coverage must refuse acquisition or revoke
  existing authority; qualification cannot be inferred from class pins alone.

## Registered candidate integration, not acceptance

The ordinary selected-region path now reaches `MonitorRuntime.beginInstruction`
through `HelperInventory`/`CustodyGuard`. `PaperCustodyBinder` authenticates the
registered enabled adapter, Body/inventory membership, server thread and exact
instruction-origin frame; membership is revalidated inside the atomic supplier.
It collects original equipment/PDC, selected loaded chunk/section alternatives,
block addresses and membership into a single candidate. Loaded chunks resolve
through the native full-chunk table; no loading CraftChunk getter is used.

`CustodyAdmission` supplies atomic whole-plan issuance and original-session
publication/cleanup, without ledger-to-session lock inversion. Weak native
identities neither retain failed-admission roots nor recycle IDs. Explicitly
unassociated selected events use `beginFirst`: a later instruction closes/retains
the old mapping and refuses a successor rather than giving delayed old actions
the new generation. Proper server-side instruction/action association remains
required before enabling successors.

This does not close the gaps above. The candidate composes original single-barrel
terminal item/component/PDC storage alongside chunk/membership roots, but refuses
chests, shulkers, loot alternatives and ordinary unsupported items. Complete
container metadata/interpretation remains unqualified. Its native writer
policy denies, and the production qualification predicate remains false.
Modeled tests of sealed production-mode issuance are not production Paper grants.
No new complete native positive result, final cold approval or merge is claimed.

## Next indivisible acceptance target

Build one complete bounded, useful ordinary world-plus-inventory profile through
trusted server-derived admission, sealed production issuance, original helper
session installation, actual resume, and grouped native commit. A bounded profile
may refuse unknown layouts, but may not silently omit mutable interpretation or
lifecycle edges. Conservative fixed dependency custody can avoid implementing
rendering semantics only when all relevant storage/aliases are actually covered.

Exercise that exact production path on disposable Paper with an ordinary stack:
positive original-receipt commit and unrelated-activity control; negative equal
world/inventory/equipment/PDC replacements (both ProtectionFixture cases), retained
aliases, authoritative root replacement, in-flight admission, stale/missing/foreign
receipts and helper-path callbacks. Verify loss before mutation and no refresh or
replay. Keep all existing tests green, obtain exact-head cold approval and required
CI, then merge this same PR. No extra prerequisite/review/soak cards, schema change,
deployment or signing is authorized.

Further isolated graph-reader proofs are not a substitute for this vertical slice.
The existing receipt consumer can be reused; replacing it is not the critical path.
