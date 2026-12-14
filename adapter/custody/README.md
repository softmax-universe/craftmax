# Custody monitor — incomplete production admission

Do not deploy this module or merge it as completion of the custody prerequisite.
`MonitorRuntime` still refuses production acquisition. There is no qualification
switch, environment override or late-attach mode. A test ledger or a green test
suite is not evidence that the production producer grants complete custody.

## Required invariant

Every non-helper write to leased world cells, helper equipment/reserve PDC and
source/destination inventories must synchronously revoke custody before the write
(or be denied), including equal-content replacements and retained mutable aliases.
Admission must exclude writes already in flight. Resume must consume the original
server epoch, lease/resource generations and exact acknowledged write sequence.
A snapshot, Bukkit event listener or cooperative helper-local lock is insufficient.
Unknown layouts/writers must refuse admission, not silently narrow the region.

The card owns the producer and adapter-side receipt consumer on the same PR. No
configVersion2, job schemaVersion1 or public wire-schema change is authorized.
No deployment, signing, live rollout or timer/soak window is part of this change.
The original unfinished production acceptance remains unfinished.

## Suggested mechanisms implemented

- `CustodyLedger`: bounded generation tables, server epochs, immutable resource
  sets, synchronous loss, in-flight exclusion, atomic expected-receipt commits.
  Even a successful no-op commit consumes its prior sequence; failed commits lose
  custody. A receipt is evidence, never the private lease/write capability.
  Production issuance is sealed against public `ledger().acquire`: only the
  package-private atomic boundary binder can issue a lease, and the production
  qualification predicate still refuses every request. Sealing is not admission.
- `StoreTransformer`, `BoundaryHooks`, `IndirectWriters`, `HiddenDefinitions`:
  application-loader field/array stores, collection/bulk/reflective attempts,
  dynamic handles and hidden definitions. Unknown opaque methods conservatively
  lose/stop the epoch. Namespace text is not loader identity or writer authority.
  Oversized methods use bounded opaque fencing rather than silently losing hooks.
- `PaperSemanticTransformer` and `PaperSemanticCatalogue`: a pinned PARTIAL
  catalogue of native API attempts before equal-value shortcuts, with destination
  resolution (including ephemeral CraftBlock wrappers). It is not a full census.
- `NativeGraph`, `JdkStorageGraph`, `JdkMapOwners`, `PinnedFastutilGraph`: bounded
  storage closure, retained aliases, owner views/iterators/decorators and mutation
  completion. New references are admitted before publication; old aliases remain
  bound. Transactional staging prevents a refused plan leaving partial bindings.
- `PaperPdcGraph`, `PaperItemGraph`, `PaperPaletteGraph`: exact pinned storage
  readers. Item support is deliberately narrow: rich ordinary vanilla component
  prototypes and non-null Bukkit/entity backreferences are NOT admitted. The
  native item fixture strips its prototype explicitly; never do that in production.
- `PaperChunkSectionPlan`, `PaperChunkRegistrationPlan`,
  `PaperHolderCompletionPlan`, `PaperBlockEntityPlan`: selected native sections,
  counts, loaded/holder lifecycle, full/holder registries, completion alternatives
  and live/pending/captured block-entity membership. Fixed ancestry and selected
  mutable terminals are separate. These fragments must join ONE complete atomic
  server-derived binding, including both physical halves of a double chest.
- `PaperLongRegistryPlan`, `PaperFastutilRegistryPlan`: bounded exact native map
  structure, lookup/probe placement, buckets/chains, capacity/default/null/spare
  slots. Fixed map aliases are not allowed to borrow terminal helper permits.
- Atomic `BindingPlan.Block` projections publish API address identity and native
  terminal storage together. Failed capacity, overlap, layout or in-flight
  admission cannot reserve an address or add resources to an existing address.
  `PaperHolderCompletionPlan.readWithSections` composes wrapped and physical
  inherited Imposter section arrays in the same binding transaction. Both values
  of `allowWrites` return the wrapped section through actual Paper getters: the
  superclass branch still dispatches virtually through `getSections`. Do not
  confuse delegated readers with physical inherited-field alias identity.
- `WriterProvenance`: exact class/method/descriptor anchors and native frame
  identities; a thread-local permit alone cannot authorize plugin callbacks.
- Exact static-field projections use the defining `Class` identity plus declaring
  field name/descriptor, not whole-class custody. Atomic plans can join a fixed
  static interpretation edge with independently admitted referents. Ordinary and
  reflected equal assignments revoke it even under helper authority; inherited
  symbolic owners resolve to the declaring class, while shadow fields and other
  defining loaders remain separate. Static handles without an exact coordinate
  retain the existing opaque refusal. This is not a normal-item binder.
- `PaperLanguagePlan` composes the exact pinned default `Language$1` capture,
  active static field and bootstrap Java21 `MapN` object/table as fixed
  dependencies for all consuming resources. It checks every capacity slot,
  key/value types, count, actual native lookup placement and duplicate keys under
  explicit slot/probe bounds. Unknown language/map implementations refuse the
  entire plan without map callbacks. Read it INSIDE the complete binder's single
  atomic supplier, not before admission. It now composes `JdkStringPlan` in that
  same transaction: exact Java21 String identities, full byte-array aliases,
  coder and hash caches, plus compact-string/UTF16 runtime interpretation fields
  are fixed for every consuming resource. Raw bounded bytes/coder/cache validation
  precedes native hash lookup; malformed empty UTF16 and forged hash caches refuse.
  Normal bootstrap hash-cache population is harmless; external equal cache,
  field or byte stores revoke, including helper attempts. This is NOT rendered
  text/cache/visual-order qualification or ordinary item admission. Production
  grants remain OFF. Other native graph readers' scalar-String conventions have
  not been upgraded automatically by this language composition; the PDC/item
  custom-data projection below explicitly composes its own String dependencies.

### Empty enchantments checkpoint (partial TEST capture)

`PaperEmptyEnchantmentsPlan` adds bounded original empty AVL storage and retained
comparator/cached-entry aliases to `PaperItemGraph`. It does not admit item-name,
nonempty enchantments, rendering or production grants. The focused command is
`python3 adapter/custody/probe_events.py --native --skip-rarity --prewarm --probe-seconds 90 --output <report>`.
`evidence/native-empty-enchantments-paper.json` records a successful partial run:
34 accessible field/path attempts plus two retained-alias/reader controls. The
fixture catches `InaccessibleObjectException` only for the bootstrap hidden
Comparator capture; its one omitted field is logged and checked separately, not
counted as a passed write. `omittedProofs` explicitly includes that capture (and
rarity for this focused command). Unexpected access failures or census changes
still fail. No `java.base` production opening was added. This is NOT complete
native enchantment qualification; production/equipment/world denial is unchanged.

### Focused custody test operations

- Custody layout tests require all opt-in inputs from the same owned pinned Paper installation: `CUSTODY_PAPER_JAR` (remapped versions jar), `CUSTODY_PAPER_LIBRARIES`, `CUSTODY_CONCURRENTUTIL_JAR`, `CUSTODY_FASTUTIL_JAR`. Aggregate XML skips; an unset input can make a green Gradle run skip qualification. Native rarity evidence is partial TEST-ledger only; ordinary rich stack and production writer admission remain closed.
- Custody: `adapter/custody/README.md`; grants OFF. For focused adapter filters use `:test`, not unqualified `test` (which also applies filters to the custody subproject). Native equipment transaction proof must install via atomic `CustodyAdmission` and discover through the real registry; injecting `HelperInventory.custody` bypasses the consumer integration under test.
- Custody: `minds/memory/custody.README.md`. Status/stock bypass accept/drain; synchronous stock only (query also emits state). Reconnect/resume request fresh state. Controls fence epochs/outbox before stop; recheck after reentrant authorization.

### Original cold item-name checkpoint (partial TEST capture)

`PaperItemNamePlan` retains the original cold, argument-free vanilla translatable
component, empty siblings/style/decomposition/cache storage, translation-key
String aliases, default language and font interpretation. It does not render or
clear caches, replace the prototype, or qualify hidden sentinel behavior.
`PaperItemGraph` composes this cold profile's fixed storage AND static/instance
edges from the same admission/publication closure. Its optional name reader is
initialized only when a name is reached; warm/fallback/sibling-rich names still
refuse. `PaperItemNameGraphTest` covers linked language/font/String attempts,
independently held consumers, pending stores, atomic refusal and replacement
publication retaining removed aliases and consuming the original receipt. These
are pinned-input layout tests (including a generated hidden sentinel), NOT native
lambda/rendering qualification. Ordinary stack admission, non-null Bukkit/entity
backlinks and production writer coverage remain unfinished. Production grants
and equipment/world denial remain unchanged.

`evidence/native-item-name-paper.json` is a real pinned-Paper capture using
`python3 adapter/custody/probe_events.py --native --prewarm --probe-seconds 90 --output <report>`.
It records 52 name observations (50 accessible instance-field equal-write/helper
attempts and two original-reader/retention controls), 156 rarity observations and
36 enchantment observations. One inaccessible Comparator capture remains explicitly
omitted, not passed. Name static/dependency mutation controls are not established
by this fixture. Reporter success now requires the exact name census;
`python3 -m unittest discover -s adapter/custody -p 'test_probe_events.py' -v`
checks missing, duplicate, malformed, extra and wrong-state observations offline.
All reports retain their actual consumed source hashes, never hash-only refreshes.

### Original ordinary-stack refusal diagnosis (NOT qualification)

`python3 adapter/custody/probe_events.py --native --ordinary-item --prewarm --probe-seconds 90 --output <report>`
constructs a real native STONE stack and attempts its complete original graph,
without stripping or replacing its component prototype, patch or backlinks.
The diagnostic never acquires a lease and cannot grant production custody.
`evidence/native-ordinary-item-refusal-paper.json` records the actual first refusal:
`unknown component key or null value: BREAK_SOUND`. The original component census
also includes unsupported `LORE`; the first failure depends on backing-slot order.
The retained native holder is `net.minecraft.core.Holder$Reference`, not a
SoundEvent leaf. Supporting only the value while dropping owner, tags, key or
other interpretation edges would silently narrow the closure and is forbidden.
The next repair must handle the original holder and its complete bounded
interpretation or keep refusing; it must not delete BREAK_SOUND or whitelist it.
This diagnostic verifies original identities and backing entries are unchanged,
records consumed source/server hashes, and verifies all owned ports close.
`PROJECTED_NOT_QUALIFIED`, if ever reached, is still not a grant/commit/resume test.
Production grants and equipment/world denial remain unchanged.

The recovered `PaperSoundEventPlan` projects ONLY the reached SoundEvent value,
its original Optional/range and ResourceLocation/String interpretation. It is
NOT wired into `PaperItemGraph`: the original BREAK_SOUND Holder owner/key/tags
closure remains unsupported and refused. `PaperSoundEventPlanTest` exercises
empty/present/malformed ranges, fixed consumers and transformed equal/helper
writes with stale receipts using pinned-byte layout fixtures, NOT native grants.
The ordinary diagnostic snapshots direct holder/immediate-child fields before
its eight read/refusal controls; `retainedHolderFields=true` is not a recursive
owner/key/tags claim. No enumeration of the complete registry is acceptance.
`evidence/native-ordinary-sound-value-paper.json` records the actual eight
read/refusal controls, retained immediate fields, unchanged BREAK_SOUND refusal,
productionGrants=false and verified cleanup. It does not record write grants.

PR80 GitGuardian exact source-hash findings and offline provenance regression:
[`evidence/pr80-security-provenance.md`](evidence/pr80-security-provenance.md).
Verified noncredential provenance does not clear the remote failed security check.

### Original rarity interpretation (partial qualification)

`PaperRarityPlan` joins pinned vanilla rarity/color instance fields, inherited
Enum name/ordinal storage, boxed RGB identity and original String/backing-array
storage as fixed dependencies of the same item projection. Equal foreign writes
revoke; helper permits cannot borrow authority over these interpretation roots.
Unknown/null values, incompatible layouts and bounded closure overflow refuse.
This does not admit normal nonempty stacks: item-name/enchantment components and
non-null Bukkit/entity backreferences still fail closed. Production grants stay OFF.

Evidence: `evidence/native-rarity-paper.json`, generated by
`python3 adapter/custody/probe_events.py --native --prewarm --probe-seconds 90 --output <file>`.
Pinned Paper executed 156 rarity observations (four original reader controls and
152 equal-write/helper-denial cases), retaining the original aliases and receipts.
The capture checks exact consumed source hashes and closed owned ports. Focused
`PaperItemGraphTest` with `CUSTODY_PAPER_JAR` set: 13 tests, no failures or skips.
These are partial TEST-ledger results, not production/native-resume qualification.

### Fixed interpretation discovered by a mutable graph

`NativeGraph.project` couples bounded terminal closure with fixed dependencies
derived from that SAME closure. `WriteBoundary` stages both on atomic admission,
direct graph/owner-field binding and before/after native publication. Readers
must explicitly supply dependencies; calling `closure` alone is not complete
interpretation custody. A composite reader must delegate this policy as well as
its child/owner readers. Dependencies may contain only fixed edges/storage with
the exact consuming resource set, never another mutable graph policy.

`PaperPdcGraph` now follows the pinned `StringTag.value` reference instead of
treating the tag as a scalar. All reached String values AND map keys compose
`JdkStringPlan`: object/cache/coder fields, full retained backing arrays and
runtime interpretation edges are fixed even under helper authority. The item
reader delegates this policy for supported custom-data graphs. New map keys,
StringTag replacements, bulk publication and collection completion must compose
the same interpretation before the write scope finishes; removed old String
and byte aliases stay bound. Null StringTag data and malformed/capacity-exceeded
interpretation refuse, without partial admission bindings. This does not qualify
PDC registration, full native key lookup structure or rich normal item defaults.

Graph-dependency tests use transformed Java writer sites, plus explicit pending
hook interleavings for previously unbound backing/static/map-view attempts.
When a fixed map's owner resolver is first installed during publication, it must
resolve EVERY already-pending view/iterator with the staged resolver before any
fixed roots publish. Tests prove loss before completion for each view and for
two independently held consumers; direct-root pending checks alone miss this.
Pinned item/PDC layout tests compose real input-field descriptors but strip
server initialization; they are not native grant qualification. The native PDC
String fixture uses the real StringTag/key identities, equal retained field/byte
attempts, exact-helper denial, legitimate native String publication consuming its
original receipt, stale denial and removed/new backing aliases. Like the other
fixtures it uses a partial TEST ledger, not MonitorRuntime's production ledger.

The UUID registration projection fixes the original Java21 ConcurrentHashMap
object as well as its raw table/node/key interpretation. `JdkMapOwners` resolves
exact bootstrap CollectionView, BaseIterator and detached MapEntry backlinks;
entries are NOT table Nodes. Retained views/iterators/entries and equal map puts
must invalidate every consuming resource, even under a helper permit. The fixed
resolver is staged for this map family during admission and first publication,
including aliases whose operations were already pending before installation.
Transformed real-library controls exercise these paths and retain the original
receipt; they do not qualify all native bootstrap writers or production custody.

### Original empty attribute and tooltip defaults

`PaperEmptyComponentPlan` projects the pinned `ItemAttributeModifiers.modifiers`
and `TooltipDisplay` objects without replacing their ordinary defaults. Exact
Java21 empty nonnullable `ListN` storage includes its original object and full
zero-length backing array. Exact fastutil `ReferenceSortedSets.EmptySet` has a
pinned, verified stateless superclass chain; null/unknown/nonempty sets refuse.
The containing component objects (including the tooltip flag) are fixed as well.
No caller collection method runs during projection. Empty attribute readers
cannot reach attribute Entry/Holder/format callbacks; this is not a profile for
nonempty attributes, enchantment comparators, lore or rendered text.

`PaperItemGraph` supports these two component keys and joins their fixed storage
with existing PDC String dependencies from the SAME item closure, including
replacement publication. Old aliases remain bound; helper permits cannot mutate
the interpretation. Tests cover original identities, malformed/nullable/nonempty
layouts, bounds, atomic refusal, two independent consumers, publication/original
receipt consumption, stale denial, removed aliases and mixed custom-data Strings.
The native partial-ledger fixture retains the real ordinary stack prototype and
these defaults, rather than stripping them, while projecting ONLY these selected
defaults. It checks harmless readers, equal and denied record-field attempts,
zero-length bulk destinations and a library-denied empty-set removal. This does
NOT admit the full ordinary stack graph or grant production custody.

### Resource-location item models

`PaperResourceLocationPlan` retains the pinned original ResourceLocation and both
namespace/path references as fixed storage, composing `JdkStringPlan` for raw
String representation, caches, full backing arrays and static interpretation in
the same atomic projection. It supports bounded nonempty canonical ASCII names
and paths; unknown definitions/loaders, malformed Strings, invalid characters and
exceeded aggregate work bounds refuse. It never calls plugin accessors.

`PaperItemGraph` now composes `ITEM_MODEL` dependencies on admission and every
publication, including newly published model IDs and removed retained aliases.
Equal foreign AND exact-helper field/byte attempts revoke all independent
consumers. Model publication consumes only its original acknowledged receipt;
stale receipt reuse refuses. Unsupported publication stops the failed epoch.
This closes one ordinary component profile, NOT the full ordinary item, item
registry, authoritative server/helper binder or production admission.

The disposable native fixture retains real original stone/dirt/cobblestone/oak
planks stacks, prototypes and model identities and projects ONLY selected model
interpretation on a separate TEST ledger. Neither bootstrap test helpers nor its
granting ledger ship in the production monitor jar.

## Registered adapter admission entry (still refusing)

`MonitorRuntime` now retains its actual boundary and constructs a
`PaperCustodyBinder`/`CustodyAdmission` service. The ordinary adapter calls this
entry before consuming a selected region in owner speech or menu selection.
The facade accepts only an inventory identity, never caller-chosen native roots,
resource names, qualification callbacks or writer predicates. The candidate
collector checks the enabled registered plugin, actual Body/inventory membership,
server thread, exact selected-instruction entry frames and original helper/world
backlinks; it repeats membership validation inside the atomic plan supplier.
It reads the original equipment and serialized reserve PDC, registered loaded
chunks, selected section alternatives, block addresses and block-entity membership
in one candidate plan. Loaded chunks come directly from the native primitive-key
full-chunk registry, not a loading/status-taking CraftChunk getter. Bounded weak
identity keys do not retain failed-admission entities/worlds, and IDs never recycle.
Graph policies remain stable across attempts instead of changing with each reader.

This is integration progress, NOT a complete producer. Complete continuous
server/helper registration and interpretation remain unqualified. The candidate
now composes exact single-barrel terminal storage as described below; chests,
shulkers, loot alternatives and ordinary unsupported item defaults still refuse,
the native writer policy denies, and the production ledger's independent
qualification predicate remains false. No complete native grant is claimed.

`CustodyAdmission` closes a prior instruction without removing its mapping, stages
one whole native plan, then installs only the original still-valid observation.
Failure releases an unpublished candidate; registry changes, reentry, unsupported
coverage, in-flight writes and stale plans cannot publish partial authority.
Registry comparison under the boundary lock never performs session cleanup; closing
sessions never holds that lock in the opposite order to commits.

The current selected-event entry uses `beginFirst`, not automatic successor
admission. Incoming acts do not yet carry a server-associated instruction generation:
a delayed old action must not capture a successor session merely because it arrived
later. A second instruction therefore closes/retains the old mapping and refuses a
successor. Complete instruction-to-action association is required before enabling
that transition; no frozen-schema change or unqualified reconnect refresh is made.
Modeled tests use a sealed production-mode ledger with synthetic storage; they do
not enable `MonitorRuntime` or qualify native grant acceptance.

Already-admitted adapter tasks now capture one `CustodyTransaction` through
`HelperTaskCustody` before submission callbacks or the first tick. The runner
retains that exact task authority for every tick and retained host `active`
callback. World/container/inventory steps share the original transaction and
advance it only through their own successful acknowledged commits. Completion,
cancellation and submission failure retire it before external result callbacks;
busy requests cannot replace it, and Stop remains available after custody loss.
An intervening grant, successor or external helper sequence cannot be adopted
by work that was already submitted. This is task-lifetime hardening, NOT delayed
wire-arrival association or production qualification: `beginFirst`, the denying
native writer policy and the independent production refusal remain unchanged.

## Native helper identity lookup projection

`JdkUuidRegistryPlan` validates the original bootstrap Java21 ConcurrentHashMap
UUID table without map/key/value callbacks. It checks every bucket/Node chain,
raw UUID hash/spread/placement, distinct keys, exact selected value and bounded
capacity. Resize, tree, forwarding/reservation and unknown layouts refuse.
Original full tables, node interpretation fields and UUID bits remain fixed,
including removed aliases; helper permits cannot borrow registration authority.

`PaperEntityRegistrationPlan` composes both Moonrise ID and UUID lookup tables,
original helper wrapper/native/world backlinks, validity/removal/section status,
and actual FullChunkStatus/Visibility ordinal/flag interpretation. It supports
only the pinned original Allay and IronGolem identities. All equipment/PDC/selected
world resources depend on this plan in the same production candidate supplier.
Unknown/malformed/missing lookup alternatives refuse the entire candidate.

This projects storage for two lookup alternatives, not complete admission.
ConcurrentHashMap view/iterator/MapEntry aliases are now projected (see
`evidence/uuid-alias-verification.md`). Server/plugin/world registration,
spatial/enumeration lookup, normal item/palette interpretation, complete container
composition, instruction association and native writer qualification remain open.
The production predicate and native writer policy still refuse. Modeled layout
controls and partial TEST-ledger native fixtures are not production grants.

## Original container-list building block

`PaperContainerGraph`, composed into the SAME `PaperItemGraph`, retains original
pinned NonNullList storage, its default ItemStack and full fixed/dynamic backing
capacity. It follows exact bootstrap iterator/sublist/reverse/decorator aliases,
including a SECOND Arrays.asList wrapper over the same retained array. Unknown,
null-active-slot, wrong-element-type and over-capacity layouts refuse without
calling collection/plugin accessors. This does not replace native inventories or
strip item prototypes; ordinary unsupported stack components still refuse.

Bootstrap ArrayList capacity replacement and Collection.toArray(T[]) destinations
now have pre-write barriers and completion rescans, including reflection and
method-reference bridges. Generator-toArray coverage is conservatively opaque:
its callback can supply existing leased storage. Contextual original NonNullList
invariants are revalidated on completion through retained boundary bindings, not
an admission-leaking reader cache. Removed original aliases stay fenced.

See `evidence/container-list-scope.md` for exact controls, mutant outcomes and
native capture limits, and `evidence/generated-array-scope.md` for the executed
destination-safe toArray fix and original EMPTY-list native proof. Production
admission and complete double-chest/helper
composition remain UNQUALIFIED; this list fragment must not enable grants.

### Single-barrel terminal composition

`PaperContainerTerminalPlan` joins the original barrel items and block-entity
components under the SAME stable item policy as helper equipment, with original
block-entity PDC under a separate graph/resource. Those terminal resources are
distinct from the chunk palette resource: one resource must not silently acquire
two incompatible graph policies. Fixed loot-table/seed and stack-limit edges
cannot borrow helper authority. The registered candidate collects these terminals
with live/pending/captured membership, selected sections and entity registration
in ONE supplier, and helper registration depends on all terminal resources too.

Only the exact pinned single-barrel class is supported by this composer. Either
chest half, shulkers, loot alternatives, null/unknown storage, unsupported items
and exceeded bounds refuse the entire candidate. No list, default stack or
prototype is replaced. This is a production-candidate integration increment,
NOT a complete terminal/metadata profile or production qualification; complete
world/helper registration, ordinary item interpretation, both chest halves and
actual adapter writer qualification remain open. The production ledger and
candidate writer policy remain independently refusing.

Executed controls, exact native capture and remaining acceptance are recorded in
`evidence/barrel-terminal-scope.md`; its TEST-ledger result is not a grant.

## Exact receipt consumer

`CustodySession` retains one original lease, complete resource set and acknowledged
receipt. Only a successful expected-receipt helper commit advances that observation.
It never refreshes from `ledger.receipt()` to bless an intervening writer. Missing,
stale, foreign-epoch, released, lost, reentrant or wrong-thread observations refuse
resume. A failed/partially applied native mutation cannot be retried as a new commit.

`SessionBindings` is an identity registry with package-private installation. The
read-only `MonitorRuntime.session(helper)` lookup cannot create or replace a lease.
It does NOT yet have a qualified production binder calling its install operation.

The trusted binder can explicitly advance a helper to a NEW instruction only
after closing its old session and acquiring a complete fresh binding on the same
server thread. `SessionBindings.advanceInstruction` compares the exact previous
mapping, helper/ledger/thread identities and a strictly newer live lease generation.
It never removes the terminal old mapping during admission or on failure; there
is no unleased legacy-write gap. An old session, receipt or prepared operation
cannot be refreshed. The real production binder still does not call this method.

The real `HelperInventory.prepare/commitNative` path captures the original session
and its expected receipt, consumes each proposal once, and applies setters through
`CustodySession.commit` when a session exists. Preparation/serialization and packet
publication stay outside the permit. The private `applyPrepared` method is the
native anchor the complete binder must qualify. Installing custody during
preparation cannot cause a fallback to legacy mutation. A closed/lost session is
retained until that explicit new-instruction transition. Guard wrapper identity
is stable within a session; a changed mapping invalidates ALL old transactions
and prepared proposals, while only newly captured operations can use the new
session. A missing mapping never drops a discovered guard into legacy mode.
`CustodyGuard` links reflectively so the
ordinary plugin does not package or emulate the monitor. With no session, ordinary
non-resume operations remain unchanged, but `resumeCustody` always refuses.

Consumer unit tests use an explicitly TEST-only ledger and modeled setter hooks.
They exercise the actual HelperInventory, BlockWorld and ContainerWorld
implementations, not native qualification. `CustodyTransaction` captures one
operation observation before callbacks (including till interactions and terrain
preparation), then advances it only through its own successful native commits.
Placement preview, restoration and final setters are fenced separately; a lost
receipt cannot restore over an equal foreign replacement. Final world/container
and equipment/PDC setters share one commit, never nested permits. Serialization
and all protection/packet callbacks stay outside it, with fresh safety checks
after preparation. Leased container operations retain their original native
inventory; only ordinary unleased legacy mode re-resolves equal replacements.
Main's creative/owner-optional block path retains the same original transaction:
preview/restoration remain separately fenced when protection runs, creative final
placement/dig uses a world-only commit without equipment writes, and the ordinary
path keeps grouped world/inventory setters. Modeled tests cover original-receipt
creative dig, missing-owner opt-in and foreign callback refusal; they are not
native writer qualification. Creative torch keeps the original survival transaction.

Semantic native receiver hooks discover the resources behind fixed ancestry but
do not claim every fixed field was assigned. Actual fixed-field stores and
unclassified indirect mutations still lose custody even inside a helper permit.
Foreign semantic attempts still lose before equal-value shortcuts. This fixes a
composition bug; it is not native writer qualification.

The native probe additionally checks original `CustodySession.resume` grant/loss
against real foreign API attempts, including both ProtectionFixture replacements.
That probe still has its separate TEST ledger and partial binder, not production
admission. Connector product recovery remains unconditionally closed.

The native lifecycle fixture additionally executes the actual session transition
on a real Paper helper identity and partial PDC roots: held original, closed-gap
denial, fresh generation, old commit refusal, exact native PDC commit consuming
its receipt, then equal foreign PDC loss. It samples this bounded TEST-only
lifecycle under ledger quiescence; it is not ordinary production concurrency,
complete native admission, or actual adapter world/inventory commit qualification.

The native equipment transaction fixture now uses `CustodyAdmission.beginFirst`
with the same original equipment/PDC graph and `PaperInventoryWriter` on its
partial TEST ledger. The real `SessionBindings` registry publishes the original
session and `CustodyGuard.current` discovers it; no private guard is injected.
The real adapter task consumes two fresh preparations, rejects consumed and
independently prepared stale proposals, denies a missing receipt and rejects
prepared work after task retirement. Closing admission retains a terminal mapping.
This empty-hand storage proof is NOT registered-Body authentication, ordinary
nonempty-stack/world qualification or a production grant. Exact execution:
`evidence/native-equipment-transaction-paper.json`.

## Remaining production work — not optional prerequisites

1. Complete trusted server/world/helper registration, identity and lifecycle and
   authoritative lookup/cache alternatives. Imposter physical inherited-section
   storage is now included in the partial registered-chunk projection, not a
   complete server-derived grant. Derive resource sets from trusted server identities,
   never caller-selected resource names or root objects.
2. Compose all terminal container/equipment/PDC/item roots and interpretation
   metadata into one atomic complete binding. Admit normal supported vanilla
   stacks without stripping their prototypes. Cover both chest halves/chunks and
   retained aliases. Unknown layouts must refuse the entire grant.
3. Connect sealed production issuance to that complete binder. Public ledger
   acquisition is already refused, including previously qualified resource sets.
   Install/advance the original session only after complete admission and qualify
   its exact native writer policy. The implemented new-instruction transition
   does not create or qualify that admission.
4. Qualify the assembled world/container transaction's private native anchors
   and writer policy against complete admitted roots. The adapter receipt
   consumption is implemented, but modeled stores and partial-native controls
   do not prove that production's native setters can complete with held custody.
5. Qualify the complete writer/runtime composition and execute production-ledger
   positive and negative tests through real adapter resume/commit, including
   identical replacements, aliases, stale/missing receipts and unrelated activity.
6. Run full gates and exact-final-head independent review, keep the same PR draft
   until complete, then merge to main. Green narrow tests do not waive acceptance.

### Normal item interpretation dependencies

The pinned ordinary construction-block prototype has ten components: max stack
size, lore, enchantments, repair cost, attribute modifiers, rarity, break sound,
tooltip display, item name and item model. A useful complete binder must retain
these real defaults, not replace the prototype with `DataComponentMap.EMPTY`.
Besides their small scalar values, the native empty defaults include a Guava
transforming lore view, an AVL enchantment map with comparator slots and a sound
`Holder.Reference`. Those remain unsupported. The empty attribute ListN and
reference-sorted tooltip set now have the fixed projection above, not complete
item admission. Empty content alone never makes interpretation storage immutable.

The initial name also has mutable component/style/translation-cache edges.
`Language.instance` is a mutable static interpretation dependency. Its default
Java21 `MapN` capture, full table and bounded String interpretation storage can
now be projected together by `PaperLanguagePlan`. The String profile covers
Latin1, UTF16, empty/zero-hash text, shared arrays, cached/uncached hashes and
compact-strings-disabled runtimes. It refuses null/invalid/noncanonical coders,
inconsistent caches and exceeded count/byte-work bounds without partial bindings.
The Java module opens only to the bootstrap monitor, not plugins. The actual
native fixture lends reflective aliases from TEST-only support; production jars
contain no such lender. This does NOT make a rendered cache supported. Opaque callbacks, holder
registry owners and comparator graphs cannot be silently treated as leaves.
Those complete bounded profiles and their atomic composition remain unimplemented.
The native language fixture retains the real original default table, checks
native lookup and unrelated writes, then equal capture/map-field/occupied/spare
stores, including helper attempts on both fixed roots. It never replaces or
strips the table. Historical static-only evidence watches ONLY the active edge;
the new table proof remains a separate TEST ledger, not production admission.
The extended native String proof retains original key/value/UTF16 storage and
executes harmless readers/unrelated activity plus equal value/coder/hash/zero-flag
and retained-byte stores, both foreign and exact-helper attempts. Unit controls
also prove BOTH independently held consumer leases lose (not just one combined
lease), atomic refusal/nonpublication, stale-generation denial, and bulk aliases.

## Run isolated checks (Java 21)

From repository root:

```
export JAVA_HOME="$(demo/jdk.sh home)"
export JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=2
adapter/gradlew -p adapter/custody --no-daemon --max-workers=2 test
adapter/gradlew -p adapter --no-daemon --max-workers=2 :test :custody:test
python3 adapter/custody/probe_observation.py
```

The last command tests the TEST-only native probe's reporter without Paper:
an unrelated in-flight write delays sampling of the same original receipt,
whereas loss and stale sequences report invalid immediately. Persistent
contention remains invalid at a bounded deadline. No receipt is refreshed or
reacquired. This prevents a reporting race between `requireHeld()` and a separate
log call from being mistaken for foreign custody loss; it changes no production
validation rules. The explicit post-helper receipt validator uses the same
bounded, non-refreshing observation rule. Eight maintained controls cover both
the logger and explicit validation: transient unrelated contention, real loss,
stale sequences and persistent-contention deadline. This corrects a native
baseline item-helper assertion that sampled a completed commit during an
unrelated in-flight write; no production exclusion/validation was weakened.
Five additional causal controls exercise TEST-only language-helper scheduling:
wait for quiescence only BEFORE entry with the original receipt, then compare
and commit under one ledger lock. Transient activity executes the setter once;
loss, stale sequence and deadline execute nothing; a failed setter is never
retried. This fixes a native String-control pre-entry contention refusal without
changing production commit admission or retrying any mutation. The maintained
command runs thirteen controls total.

The ordinary adapter test build includes the custody subproject ONLY as a test
runtime dependency. Neither custody nor ASM is shaded into the adapter artifact.
Pinned native-layout tests require `CUSTODY_PAPER_JAR`,
`CUSTODY_CONCURRENTUTIL_JAR` and `CUSTODY_FASTUTIL_JAR`; without inputs they report
explicit skips. Hosted runners receive an owned scratch fallback if TMPDIR is unset.

For actual disposable Paper (never an operator world):

```
python3 adapter/custody/probe_events.py --output "$TMPDIR/event-only.json"
python3 adapter/custody/probe_events.py --native --output "$TMPDIR/native.json"
```

The runner builds fixtures, creates fresh loopback state with an owned-root marker,
pins patched Paper SHA256 c64fb7dbc95cd15aa0b7460a5b1e117eef5ee91c4e6fa7a8f1fe6487b6c31507,
checks input hashes, and stops the server/checks its three ports in `finally`.
Do not change captured Java/fixture/build sources while it runs. The event-only
counterexample observes no cancellable event during direct native replacements,
despite its successful synthetic cancellation control. Native evidence in
`evidence/` records partial backing/alias/section/holder/membership controls and
explicitly sets `productionGrants=false`. Historical proof files describe their
captured sources, not whichever source version happens to be checked out now.
