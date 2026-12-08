# Custody monitor — INCOMPLETE ENGINEERING BRANCH

This module is NOT a qualified continuous-custody producer. Do not install it on
an operator server or merge it as completion of the custody prerequisite.
`MonitorRuntime` deliberately denies ALL production acquisitions. There is no
qualification override, environment flag or late-attach mode. Its separate jar
is not packaged into the adapter, image or frozen product configuration.

## Block-entity membership boundary (still NOT production qualification)

Required invariant: useful COMPLETE world/inventory custody, value-independent
foreign-write loss and exact live epoch/generation/sequence consumption by the
real helper resume consumer. Production admission remains OFF; these tests are
not a producer or permission to mark the draft ready.

Suggested mechanism: `PaperBlockEntityPlan` projects the actual chunk membership,
pending promotion and captured-tile override maps in the same atomic plan as
registered chunk/section ancestry. Selected pending/captured entries refuse even
when their value matches the live entity. Both chest halves must retain their
original identities, native positions, world and nonremoved lifecycle. Fixed
map/key/table/node storage is separate from moving entity values and terminal
inventory/item storage; no native map/getter/hash/equals callback runs in readers.

The actual pinned constructor uses fastutil Object2ObjectOpenHashMap for live
membership, HashMap for pending entries and LinkedHashMap for captured overrides.
The fastutil reader pins HashCommon and the inherited default-return storage,
checks whole arrays, linear-probe placement, size/mask/load factor/defaults and
null/duplicate/spare slots. Bootstrap maps validate buckets/chains and linked
order without recursively binding other block entities. Unsupported layouts deny.

A narrow independent review reproduced retained map-view/iterator writes which
left a fixed-only receipt valid. `JdkMapOwners` now projects exact bootstrap
view/decorator/iterator links, published transactionally with fixed bindings.
Checked entries and Java21 reversed/sequenced views are included; fixed-owner
writes cannot borrow terminal permits. A follow-up review found separate terminal
resources on the same resolved owner were omitted; a retained regression was
observed red, then fixed. Actual transformed mutation tests cover equal entry
stores, real removals, nested checked/synchronized decorators, sequenced methods
and a writer method reference captured before acquisition. These reviews are
narrow technical checks, NOT blind-first full-producer approval.

Verification of this slice: the corrected DoubleChest-side fixture now passes
on actual pinned Paper in `evidence/native-block-entity-paper.json`, including
both ProtectionFixture identical-content replacements and all 15 membership
controls. All 96 captured source/build/fixture hashes remain unchanged during
the run, and owned-port cleanup is verified. This remains a separate TEST ledger,
not production authority. The prior failed fixture output is retained in
`evidence/native-block-entity-fixture-failure.log`.

Hosted CI exposed three child-JVM tests assuming TMPDIR exists. The Gradle test
task now supplies an owned build/tmp/test fallback when the caller provides no
scratch root. Running the suite with TMPDIR explicitly unset passes; no test was
skipped or weakened to conceal the startup regressions. Pinned layout inputs
remain separately opt-in; ordinary no-input runs still report those skips.

Remaining: full server/world and lookup alternatives (including Imposter section
storage), helper registration/equipment/PDC lifecycle, terminal containers/items
and canonical metadata, remaining supported writer coverage, private exact helper
commits and the real resume consumer. Do not replace the production admission
predicate with a constant true or confuse this separate TEST ledger with a grant.
No frozen configVersion2/job schemaVersion1, deployment, signing or soak changes.

## Holder-completion lookup boundary (still NOT production qualification)

Required invariant: useful complete world/inventory custody, value-independent
foreign-write loss and exact live generation/sequence consumption by helper
resume authority. Production admission remains OFF. This projection is not a
complete binder and does not qualify the helper commits or resume consumer.

Suggested mechanism: `PaperHolderCompletionPlan` now joins the same transactional
registration plan as the full-chunk and holder registries. Pinned Paper's
`GenerationChunkHolder.getLatestChunk()` reads `lastChunkCompletion`, not
`currentChunk`; status lookup reads `chunkCompletions[ChunkStatus.getIndex()]`.
The projection validates every canonical status/index, complete array shape,
FULL/latest chunk identities and earlier-status ImposterProtoChunk delegates.
It fixes both arrays, their declaring static Class identities, completion
chunk/status fields, wrapper ownership/write-mode fields and holder lifecycle
edges. No moving chunk/world is recursively whole-bound. Equal writes to fixed
ancestry cannot borrow a helper's terminal-storage permit.

Tests independently name the mandatory field/root inventory and observe writes
after denied admission (ordinary bound-object counts do not count fixed
bindings). They cover malformed/missing completions, detached delegates,
canonical status/index disagreement, equivalent latest records, stale receipt
reacquisition, capacity and initially in-flight writers. The native runner adds
identical holder/array/index/wrapper writes plus actual latest, FULL and all
earlier-status getter controls, alongside the ProtectionFixture replacements.
This is a separate TEST ledger, never a production grant.

Executed verification: 240 pinned custody tests and 626 ordinary adapter tests,
zero failures/errors/skips. Fast gate: 135 metrics PASS (jobs/stories NOT RUN).
Doctor: 125 checks PASS, zero warnings; union-merged notes were condensed within
their existing budgets. `evidence/native-holder-completion-paper.json` records
all nine completion controls, prior ProtectionFixture replacements, 93 unchanged
source hashes and verified owned-port cleanup. A narrow independent review found
test-accounting/coverage holes addressed above; it is not full-producer approval.

Important scope limit: an ImposterProtoChunk is not universally read-through.
For example, `getSection()` can use its superclass storage when `allowWrites`
is false. The projected wrapped identity does not qualify that storage, native
world/server caches, block entities, ordinary item metadata, helper lifecycle,
private helper commits or real resume consumption. Those remain mandatory.

## Hidden-definition boundary (still NOT production qualification)

Required invariant is unchanged: useful complete world/inventory custody and
generation-fenced resume consumption. Production admission is still OFF; the
BlockWorld/HelperInventory private commits and real resume consumer are not wired.
Do not mark this draft ready or merge it as the prerequisite's completion.

The hidden-writer counterexample is now a checked-in regression rather than an
unretained scratch file. The Java 21 startup agent retransforms the exact native
byte-array operand in Lookup's ClassDefiner, before class initialization. It covers
both public hidden definitions, reflective/dynamic Lookup invocation, and runtime
LambdaMetafactory application writers retained before binding. Ordinary class
definitions still use Instrumentation. Caller arrays, lookup privileges, flags,
options and class data are preserved. Unsupported layout/module readability
refuses definition/startup, never falls back to raw bytes. Later boundary
retransformation permanently stops the epoch. Bootstrap/platform code remains a
separate coverage obligation, not an application-namespace exemption.

A narrow independent review reproduced an earlier-agent hidden writer retained
before installation. Startup now rejects preexisting application code (including
hidden code), except the exact already-running startup-agent class. A real
two-agent regression observes the retained hidden class and then refuses startup.

Instrumented non-native method-handle targets keep their own write barriers.
Actual supported adaptations performed by the bootstrap bridge retain target
provenance; field setters, constructors, native/bootstrap targets and unknown
combinators remain opaque. This is not a caller-selected helper permission.
Reader grants remain valid; identical stores in the target revoke synchronously.

Executed unit verification with pinned Paper/concurrentutil inputs: 230 custody
tests, zero failures/errors/skips. Ordinary adapter test/jar: 622 tests, zero
failures/errors/skips. No frozen config/job schemas, deployment, signing or soak.
Native proof `evidence/native-hidden-definition-paper.json` passes on unchanged
source: all 92 captured hashes match and all owned ports close. It retains the
actual ProtectionFixture equal replacements, native alias/owner/registry controls
and useful TEST helper commits. The first native attempt exposed Paper's hidden
MethodHandle event executor as an opaque callback; its failed log is preserved as
`evidence/native-hidden-unclassified-handle-failure.log`. Actual instrumented-method
adaptation provenance fixes that regression without blanket-exempting callbacks.
Neither these tests nor the granting TEST ledger enable production acquisition.

## Registry/holder ancestry checkpoint (still NOT completion)

Required invariant: useful continuous exclusive world/inventory custody, with
value-independent foreign-write loss and generation-fenced records consumable by
helper resume authority. Production admission remains hard-disabled. No partial
TEST-ledger grant below is a complete producer or permission to merge.

Suggested mechanism advanced:

- `PaperLongRegistryPlan` projects pinned concurrentutil table ownership, the
  entire bucket array and every reachable node's key/value/next/resize edges.
  It pins the actual `HashUtil` dependency, validates native bucket placement,
  and compares primitive keys plus native value identity without callbacks.
  Active resize, forwarding markers (including interior ones), duplicate keys,
  shared/cyclic chains, null values, unsupported capacity and bounds deny before
  publication. Values are not recursively whole-bound moving chunks/holders.
- `PaperChunkRegistrationPlan` checks exact world/cache/scheduler/manager and
  holder/vanilla-holder backlinks, coordinates, full status, current chunk and
  unload state. It validates both fullChunks and chunkHolders identities and
  publishes their fixed ancestry together with terminal section storage using
  the existing atomic plan-reader transaction. Fixed registration cannot borrow
  terminal helper permits. Whole-table structural writes conservatively revoke
  even for an unrelated registration; ordinary owner counters remain writable.
- Nineteen new tests cover those layouts, real unmodified concurrentutil lookup,
  seeded 1,000-key signed/hash/resize comparisons, retained aliases, same/null
  writes, in-flight initial writers, wrong roots, detach/unload and atomic deny.
  Custody suite: 213 tests, zero failures/errors/skips. Independent narrow review
  executed the original 17 tests plus additional probes; no concrete defect.
  This is not exact-final-head full-producer review.
- `evidence/native-registration-paper.json` records actual pinned Paper: prior
  ProtectionFixture identical-content and storage/owner controls plus eight new
  registration controls pass. Same currentChunk, unload/status, world cache,
  table reference and bucket entry revoke; real same-identity native map.put
  revokes at its internal VarHandle store. An unrelated dirty flag remains HELD.
  Its captured input hashes and owned-port cleanup are checked by the harness.

Final integration in this checkpoint incorporates upstream main `08aad7d` (give,
merchant and TLS changes preserved). Post-integration adapter test/jar: 622 tests,
zero failures/errors/skips; custody: 213. Fast gate: 135 metrics PASS with jobs
and stories NOT RUN. Doctor: 125 checks PASS, zero warnings; merged duplicate
notes were condensed within their original budgets. File-size ratchet: 1,112
sources PASS. Native proof was rerun after integration: all 90 captured source
hashes match and all three owned ports close. Pre-integration native output was
not reused as final-source proof. No full-producer approval is claimed.

Still required: full world/server registration and lookup alternatives (including
holder completion arrays), block-entity/container and helper lifecycle, ordinary
item/canonical metadata, remaining writer/definition coverage, private commits
and resume authority integration. The hidden-definition regression is addressed
in the section above; this does not qualify the complete production producer.
No deployment, signing, soak or frozen config/job changes.

## Transactional chunk/section checkpoint (still NOT completion)

Required invariant: useful COMPLETE native world/inventory/equipment/PDC custody,
including lifecycle/retained aliases and exact live epoch/generation/sequence
consumption by the actual helper resume-authority check. This remains unfinished.
The following are suggested mechanism building blocks, NOT production authority:

- `BindingPlan` separates mutable storage closures, fixed exact owner fields,
  and fixed storage identities (such as a section array). A fixed reference edge
  does not whole-object-bind its moving entity/chunk/section referent. Writes to
  fixed ancestry revoke even inside a terminal-storage helper permit; neither
  equal replacement nor a helper-selected writer check can bless a new owner.
- `WriteBoundary.bindAndAcquire` reads the server-owned plan under the ledger
  lock, preflights ALL roots, graph policies and capacities, then publishes
  bindings and the lease only after admission/overlap/generation checks. Reader,
  capacity, overlap and qualification failures publish none of the outer plan
  and consume no generation. Mutation stamps and binding versions reject stale
  preflight after completed reentrant writes/binding changes, not just in-flight
  writes. Unexpected failures after publication begins permanently stop the
  epoch; old storage/owning-edge identities remain retained after replacement.
- `PaperChunkSectionPlan` pins real chunk/access/section/position definitions,
  validates coordinates and a loaded native world, watches section-array and
  chunk lifecycle/coordinate/interpretation edges, and binds selected palettes
  plus authoritative section counts. `nonEmptyBlockCount` controls AIR shortcuts
  in real LevelChunk reads; it is NOT unrelated to a complete world binding.
  The older `unrelated-section-counts` control below remains palette-only.

Executed verification: 194 custody tests with pinned layout input; 600 adapter
tests plus jar, zero failures/errors/skips. The new 25 unit regressions cover
transaction failure/reentry, fixed ancestry/array authority, layout/coordinate
denials and authoritative counts. An independent narrow reviewer compiled in
scratch and ran 35 existing/selected checks plus five additional edge probes;
those five are retained as ordinary tests. No full-producer approval is claimed.
Fast gate: 135 metrics PASS (jobs/stories NOT RUN); doctor: 125 checks PASS with
three existing notes-section warnings.

`evidence/native-transactional-chunk-paper.json` is actual pinned Paper, not a
stripped layout: all prior ProtectionFixture identical-content replacements,
PDC/item/palette/owner/alias controls plus six transactional chunk controls pass.
Equal section-array reference/entry, loaded-lifecycle and authoritative count
writes revoke synchronously; unrelated dirty-flag writes retain custody; exact
helper count commit advances sequence and stale expected-receipt commit refuses
before mutation. All 88 captured inputs match; all three owned ports close.
This uses a separate TEST ledger. Production acquisitions remain OFF.

Still required on this SAME PR: full world/chunk registration and holder ancestry,
block-entity/container lifecycle (both chest halves), helper registration/handle/
equipment/PDC lifecycle, ordinary items/canonical metadata, remaining writer/
definition coverage, private helper commit anchors and authenticated resume
consumption. A loaded-looking detached chunk is not production custody. Neither
changing the admission predicate nor combining partial probes qualifies it.
No deployment, signing, soak or frozen config/job/wire schema changed. Final
exact-head cold review, CI and merge remain required before card closeout.

Concrete next registration boundary, inspected in pinned Paper bytecode:
`ServerLevel.chunkSource -> ServerChunkCache.fullChunks` uses Moonrise's
`ConcurrentLong2ReferenceChainedHashTable`, not merely vanilla ChunkMap. Its
`table[]` and TableEntry `key/value/next` storage need complete projection;
neither existing JDK nor fastutil readers handle this table. Also watch the
holder's `currentChunk/unloaded/currentFullChunkStatus` and its registration
ancestry. Do not recurse table values into whole moving chunks/entities. The
plan's fixed-storage/edge entries can protect explicit registration storage;
the server binder must enumerate its complete alias/resize closure first.

## Earlier admission/commit-preparation checkpoint (historical)

Required invariant: useful COMPLETE native world/inventory/equipment/PDC custody,
including lifecycle/retained aliases and exact live epoch/generation/sequence
consumption by the actual helper resume-authority check. This remains unfinished.
No production acquisition, resume transport, deployment, signing or soak is enabled.

Suggested mechanism advanced:

- Separate installed enforcement health from complete resource-set admission.
  `CustodyLedger` now takes a server-owned immutable-resource-set admission
  predicate, checked under the boundary lock before any generation publication.
  A refusal or reader failure does not poison healthy startup enforcement or
  consume generations. Actual liveness loss still permanently fences the epoch.
  Reentrant reader initialization cannot cross liveness/in-flight, overlap or
  capacity guards. Admission is NOT an existing-lease revocation switch: native
  lifecycle/coverage loss must still synchronously call stop/bindingChanged.
- `MonitorRuntime` permanently rejects ALL resource sets, independently of hook
  health. There is still no public qualification switch. Registration/transform
  failure clears enforcement health and stops the ledger. The real bootstrap
  child-JVM smoke exercises stores and repeated denied acquisition without
  confusing unsupported admission with enforcement loss.
- `HelperInventory.write` now composes preparation, native setters and viewer
  notification. Preparation copies every slot and serializes/copies reserve
  bytes before any native setter. The owner-bound single-use proposal retains
  original destination wrappers and is consumed before the first setter (also
  on failure/reentrancy). The setter phase performs no clone/serialization,
  wrapper lookup or packet sends. It is NOT yet a privileged custody anchor.
  Failed native setters can still have partial effects: never replay them.

Executed verification: 169 custody tests with pinned Paper layout input; 600
adapter tests plus jar, zero failures/errors/skips. Includes 14 admission and 17
inventory-phase regressions. Narrow independent reviews found no concrete defect;
the admission reviewer additionally injected a real transformation failure in a
scratch-agent JVM and observed permanent refusal. These are NOT full producer
approval. Fast gate: 135 metrics PASS (jobs/stories NOT RUN); doctor: 125 checks
PASS with three existing notes-section warnings.

`evidence/native-owner-admission-paper.json` is a final-source actual pinned Paper
pass: both ProtectionFixture identical replacements, prior PDC/item/palette and
alias/helper/unrelated controls, plus all eight owning-edge cases now execute.
The formerly failing reflective section store opens its field and revokes before
the store; helper replacement and unrelated entity/section updates remain valid;
old and published aliases both revoke. All 86 captured adapter/monitor/fixture/
launcher/build inputs match, and all three owned ports close. This supersedes
the earlier fixture-failure outcome below, not the hidden-definition negative.
It remains a separate TEST ledger and is NOT a production binding grant.

Still required on this SAME PR: complete full native ancestry/lifecycle and
ordinary-item/canonical-metadata binding, remaining writer/definition coverage,
private expected-receipt helper commit anchors, and real authenticated resume
consumption. BlockWorld/ContainerWorld callbacks still lack that authority; do
not enable production by changing the admission predicate to a true constant.
Final exact-head cold review, CI and merge remain required before card closeout.

## Owner-edge checkpoint (still NOT completion)

Required invariant: complete useful native world/inventory/equipment/PDC custody,
including live root lifecycle and exact epoch/generation/sequence consumption by
an actual helper resume-authority check. This remains unfinished. Production
acquisitions are OFF; no `adapter/src/main` consumer or grant was enabled.

Suggested mechanism advanced: `WriteBoundary.bindField` atomically watches an
exact owning instance field plus its current child closure without leasing every
field of the owner. A non-helper store to that field revokes before the original
instruction even if it publishes the same identity or null; unrelated tick and
position fields remain writable. Native direct/reflective fields resolve by
actual declaring class, name AND descriptor; VarHandles with unrevealed fields
conservatively affect all projected resources on their receiver. Primitive
reflection/adapted VarHandle boxes are not mistaken for reference publication.
Retained old aliases and newly published descendants stay fenced. Null/primitive
owner-edge-only bindings also stop the epoch on an unknown opaque operation.

Field metadata is read from observed transformer input (bounded independently),
not inherited resources or reflective enumeration of all declared field types.
This preserves valid inherited JVM field writes when unrelated optional plugin
field descriptors are absent. The normal provenance path includes `beforeField`;
callbacks still cannot borrow the exact helper anchor.

Executed unit checks: 155 custody tests with the pinned Paper layout fixture,
583 adapter tests plus jar, zero failures/errors/skips. The layouts strip native
initialization; they are not actual server qualification. Narrow independent
review found the boxed-primitive reflection and optional-field lookup defects;
both were reproduced and covered by fixes/regressions. An additional adapted
primitive VarHandle regression was observed red, then passed after its fix.

The expanded real-Paper fixture checks `CraftEntity.persistentDataContainer`
and `LevelChunkSection.states` owner edges, unrelated entity ticks/section count
updates, exact helper replacement and retained/published palette aliases. Native
results are recorded separately under `evidence/`; never infer a native pass
from successful unit tests. Two initial expanded attempts exhausted the ordinary
240-second startup deadline before probes ran; their raw logs are retained.
The launcher still defaults to 240 seconds, with a validated bounded 30..600
`CRAFTMAX_STARTUP_SECONDS` for instrumented tests. The custody probe uses 420
seconds and four processors, with a 480-second outer startup bound. These are
startup budgets, NOT continuity or soak windows; no live operator is involved.

This primitive does NOT watch chunk registration/unload, section-array ownership,
block-entity membership, helper registration/lifecycle, canonical interpretation
metadata or ordinary rich item defaults. Bind the complete ancestry before
acquisition; do not mistake one watched terminal edge for full-root custody.
The complete server binder, sealed private helper anchors, and authenticated
expected-receipt consumer remain required before ready/merge/card completion.

Final expanded native attempt reached the probe: all prior native controls and
the unrelated-section-counts control passed, then the fixture's reflective store
to final `LevelChunkSection.states` threw `IllegalAccessException`. The fixture
now explicitly opens that field; this last fixture-only fix is NOT yet rerun.
Raw failure is `evidence/native-owner-final-fixture-failure.log`; do not claim an
expanded owner-edge native pass from it. Separately, the executed negative in
`evidence/hidden-definition/` demonstrates a transformed caller can create a
hidden class whose identical raw store leaves a TEST receipt valid. This is an
additional concrete writer-definition gap to fence before production grants.

## Palette-storage / namespace checkpoint (still NOT completion)

Required invariant remains useful continuous world/inventory/equipment/PDC
custody with exact live epoch/generation/sequence validation by the real helper
resume consumer. This checkpoint does not fulfill it: production grants remain
OFF, `MonitorRuntime` remains unqualified, and `adapter/src/main` is unchanged.
Do not mark this PR ready, merge as completion, or release the dependent card.

Suggested mechanism advanced:

- `PaperPaletteGraph` follows pinned PalettedContainer Data, local bit storage,
  Linear/Single/Hash/Global palettes, Moonrise cached arrays and all three Crude
  index arrays plus its Data backreference. Full backing capacity, prebuilt
  publication descendants and retained replacement aliases are tracked under the
  existing ledger lock. Unknown layouts/values, inconsistent/null registries and
  graph/capacity overflows refuse admission. Defining-loader input hashes remain
  mandatory. Registry/configuration/strategy/canonical-state metadata is external
  to this LOCAL STORAGE slice, not qualified immutable world authority.
- Foreign classes cannot bypass the application census by choosing monitor, ASM,
  javax, jdk, sun or com.sun package names. Bootstrap/platform ownership is checked
  by actual loader identity. The genuine JDK reflection trampoline additionally
  uses its exact bootstrap-owned MethodUtil loader, not arbitrary URLClassLoader
  ownership or a plugin-selected class name. JDK/native indirect writer coverage
  is still a separate unfinished qualification requirement.

Executed verification:

- 144 custody tests, including the opt-in real pinned-jar FIELD-LAYOUT fixtures;
  583 existing adapter `test jar` tests: zero failures/errors/skips. Layout
  fixtures strip executable initialization and are explicitly NOT native proof.
- `evidence/native-palette-paper.json` records source-stable actual pinned Paper:
  real world palette identical raw-long denial; useful exact native palette
  helper commit and stale expected-receipt refusal; retained old and published
  replacement long-array denial. An actual NMS copy grows AFTER initial binding
  through ordinary setters into HashMapPalette; all new keys/values/byId arrays
  are discovered without rebinding and identical stores revoke synchronously.
  All prior ProtectionFixture identical-content, PDC/alias/item/helper and
  unrelated-owner controls also pass. Harness verifies source hashes and closes
  all three owned ports. This is a TEST ledger, not production admission.
- `native-item-storage-final.json` recovers the previous interrupted checkpoint's
  final native proof on its unchanged source. `native-palette-intermediate.json`
  preserves the earlier four-case palette run separately from the expanded run.
- The initial namespace change exposed the genuine JDK trampoline as a false
  opaque writer during an unrelated-cell control; its failed log is preserved in
  `native-namespace-trampoline-failure.log`. Exact loader classification fixed
  that regression; do not restore package-prefix exclusions. Narrow independent
  review replayed the initial nine new tests and checked extra publication/
  registry negatives; it was not final-head/full-producer review.
- Fast gate: 135 metrics PASS, jobs/stories NOT RUN. Doctor: 125 checks PASS with
  three existing notes-section warnings. Duplicate note entries were pruned to
  restore the worker-note total below its 4,000-token hard cap.

Remaining implementation is unchanged in kind: qualify the actual world/chunk/
section/block-entity lifecycle and equipment/wrapper/item defaults, protect or
refuse the remaining metadata/writer/definition paths, atomically admit only
complete resource bindings, retain private exact helper authority, and implement
actual adapter receipt emission/resume consumption. Full cold review, exact-head
CI and merge are still required on this SAME PR. No frozen config/job/wire
schemas, deployment, signing or soak changed.

## Item-storage and expected-receipt checkpoint

This remains the SAME draft PR and is NOT production qualification or card
completion. `MonitorRuntime` still denies all production acquisitions; no
`adapter/src/main` helper/resume integration has been added. Do not merge this
checkpoint as the prerequisite, enable the test ledger, or release the dependent
card. No frozen config/job/wire schemas, deployments, signing or soak change.

Required invariant: complete useful world/inventory/equipment/PDC continuous
custody and a real helper resume consumer of live epoch/resource/lease generation
and exact sequence. The bytecode agent and explicit native graphs remain a
suggested mechanism; a simpler mechanism proving that invariant is acceptable.

Suggested mechanism advanced:

- `PaperItemGraph` follows pinned native equipment `EnumMap.vals[]`, ItemStack,
  component prototype/patch, exact reference-map backing arrays/Optional values,
  and `custom_data` NBT/list/map/primitive-array storage. Canonical Item and
  component-type keys are scoped registry leaves, NOT global-registry custody.
- Reference maps are opt-in in `PinnedFastutilGraph`; existing PDC admission
  stays unchanged. Unknown component keys/values, rich vanilla prototypes,
  non-null entity/Bukkit backreferences and cached equipment/reference-map views
  are refused. This slice DOES NOT admit ordinary vanilla rich item defaults.
- Actual NMS construction revealed that empty patches use the fastutil EmptyMap,
  not an empty OpenHashMap. Its pinned ancestry/inherited default is checked.
  Component validation also runs when closure begins at a published map rather
  than its original parent; scalar NBT leaves must not launder unknown keys.
- The ledger has a strict expected-receipt helper-commit overload: comparison and
  native permit publication share the ledger lock. Null, wrong lease, prior
  sequence and in-flight observations cannot silently refresh themselves. The
  older non-CAS overload is retained for existing internal callers/tests and is
  NOT a production resume-consumer entrypoint.

Executed isolated tests: 132 tests, zero failures/errors/skips with the pinned
Paper fixture enabled; existing adapter `test jar`: 583, zero failures/errors/
skips. Item layout fixtures explicitly strip server execution; their original
input hashes/field-layout checks are NOT actual Paper producer qualification.
Run them using `CUSTODY_PAPER_JAR=/absolute/versions/1.21.8/paper-1.21.8.jar`.
Without that opt-in fixture, the item-layout test class is skipped, not qualified.

The native harness additionally exercises a REAL NMS stack with a deliberately
empty prototype, identical reflected count mutation, exact native `setCount`
helper commit, and stale-receipt refusal before the native callback can run.
This narrow fixture does not establish rich vanilla item admission or production
equipment/world custody. An expanded native run passed these two actual-item
cases and all existing ProtectionFixture/PDC/alias controls. A subsequent final
run hit a pre-operation assertion on an unchanged HELD receipt while another
unbound native write was in flight (its immediately following diagnostic was
valid=true); this is NOT a passing final-source run. The test-only assertion now
waits boundedly for quiescence while refusing any changed receipt/loss, without
refresh or reacquisition. Its final native retry is recorded separately. Evidence
is recorded separately from modeled layouts.

Remaining implementation: support useful vanilla component/default closures and
real wrapper/entity lifecycle ownership; finish region-local world/chunk/palette/
block-entity lifecycle binding; qualify or deny remaining writer and definition
paths; then atomically admit only qualified native resources, keep production
authority private to exact helper anchors, and wire the actual adapter resume
consumer. A standalone ledger API or matching revision strings are not that
consumer. No final independent producer review or merge eligibility is claimed.

## Required invariant

Every non-helper write to leased world cells, helper equipment/reserve PDC and
source/destination inventories must revoke custody synchronously before the
write (or be denied), including identical-content replacements and old mutable
aliases. New custody must not overlap a previously admitted in-flight write.
Resume-authority validation must bind the live enforcer, server epoch, immutable
lease/resource generations and exact observed write sequence. Snapshot equality,
Bukkit events and a helper-local cooperative lock are not that invariant.

## Suggested mechanism implemented so far

- Server-owned bounded generation ledger, atomic resource-set admission, opaque
  server-side write handles, immutable receipts, release/loss and epoch fencing.
- Identity-based native storage bindings, retained aliases, bytecode barriers
  around field/array stores and selected JDK mutation call sites.
- Global in-flight admission fencing, including initially unbound writes and the
  entire helper-commit wrapper. Completion runs on success AND exception before
  application catches; native failures poison helper custody even if swallowed.
- Late external binding invalidates affected held leases when writes are in
  flight. Assigned-reference propagation checks pending destination identities
  so an already-admitted unbound write cannot be laundered by helper publication.
- Constructor analysis distinguishes uninitialized `this` from initialized
  arguments/other objects: existing-target writes before super/this are hooked.
- Descriptor-aware JVM declaring-field resolution for inherited PUTSTATIC;
  reflective static setters resolve their Field's declaring class, not null.
- Exact commit-anchor stack provenance, including hidden/reflection frames, to
  reject synchronous callback and method-reference authority borrowing.
- Oversized array-method retry uses equivalent out-of-line bootstrap stores.
  If instruction expansion still exceeds 64KiB, the failing non-constructor
  method is enclosed in a conservative whole-body scope. All current leases
  are revoked before the first original instruction; admission/validation stay
  fenced through original catches/finally and final return/exception. No final
  stores are moved out of their JVM initializer. Constructors fail closed.
- Because a coarse scope cannot propagate each published alias, executing it
  after native identity binding (or binding DURING it) permanently stops that
  server epoch. A later acquire must never launder missed aliases. Startup
  scopes completed before any binding can precede initial graph qualification.
- Scratch-local reuse avoids quadratic verifier-frame memory growth.
- Startup-only bootstrap agent with privately relocated ASM. Unsupported coverage
  and transformer failures cannot create production custody authority.

These are building blocks, not proof that the invariant is satisfied. A pinned
server fork is also acceptable if it proves the invariant more simply.

## Run the isolated tests

From repository root, with Java 21:

```
export JAVA_HOME="$(demo/jdk.sh home)"
export JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=2
adapter/gradlew -p adapter/custody --no-daemon --max-workers=2 test
```

This independently built module does not change configVersion2, job schemaVersion1
or the public wire schemas. The ordinary adapter build remains unchanged.

## Executed verification

- Isolated module: 57 tests, zero failures/errors/skips. Includes a real child JVM
  using the shaded startup agent, bootstrap identity and unsupported-grant denial.
- Existing adapter `test jar`: 538 tests, zero failures/errors/skips.
- Independent generated-bytecode reviews reproduced the original admission,
  pre-super and static-owner defects. Checked-in regressions now pass. Additional
  review probes found application-handler ordering and late-binding races; both
  are fixed, with executable regressions retained. Hidden method-reference
  callback borrowing was also reproduced red before its correction.
- Actual pinned Paper build60 starts and enables CraftmaxAdapter under the agent
  with zero logged transformation failures or VerifyErrors. All SEVEN formerly
  oversized methods independently pass the pinned-input transform probe below.
  Whole-method fallback regression execution covers final initialization,
  category-two/all return values, nested/concurrent scopes, original finally,
  identical escaping throwable, overload retries and constructor rejection.
  This is NOT custody qualification or a ProtectionFixture acceptance run.
- Doctor: `PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes --quiz`
  passes 122 checks (including fast regression tier).
- No live deployment, signing or soak was performed. Only disposable loopback
  Paper is used; owned server must be stopped before the worker releases.
- This branch is not eligible to merge. A draft PR is only a progress container;
  full gates/exact-final-head production custody review and CI remain required
  before the single PR can land.

## Resolved oversized methods on actual build60

The fallback is conservative global revocation and in-flight exclusion, not an
approved coverage exclusion or precision/availability guarantee.

Pinned paperclip SHA256 is
`8de7c52c3b02403503d16fac58003f1efef7dd7a0256786843927fa92ee57f1e`.
Its patched `versions/1.21.8/paper-1.21.8.jar` SHA256 is
`c64fb7dbc95cd15aa0b7460a5b1e117eef5ee91c4e6fa7a8f1fe6487b6c31507`.
That jar's manifest reports build60, `Implementation-Version: 1.21.8-60-29c8822`
and `Git-Commit: 29c8822`; upstream lookup resolves that identifier to
`29c8822d90899c89d2689338e81a98f690bcba12`. This establishes the pinned build's
declared source association, not a reproducible-source/build equivalence proof.

- `org/bukkit/Sound.<clinit>()V`
- `net/minecraft/sounds/SoundEvents.<clinit>()V`
- `net/minecraft/world/level/block/Blocks.<clinit>()V`
- `org/bukkit/Material.<clinit>()V`
- `net/minecraft/world/item/Items.<clinit>()V`
- `net/minecraft/util/datafix/fixes/BlockStateData.bootstrap3_2()V`
- `ca/spottedleaf/dataconverter/minecraft/converters/helpers/HelperBlockFlatteningV1450.<clinit>()V`

Do not outline final-field stores into arbitrary synthetic setters: JVM final
assignment rules require the declaring class's original initializer. Do not
silently skip initializers or assume snapshots establish write continuity.

Bukkit API bytes live in a separate library, not the patched server jar. Its
pinned SHA256 is
`aab18363ca5a1aaadd4e2716ee0de50bc26f352901af962177d86484baff7478`.
Run the explicit real-bytecode probe (does not download or start Paper):

```
adapter/gradlew -p adapter/custody --no-daemon --max-workers=2 paperTransformProbe \
  -PpaperJar=/absolute/paper/versions/1.21.8/paper-1.21.8.jar \
  -PpaperLibraries=/absolute/paper/libraries
```

Both server/API hashes are checked before transforming exactly the seven
previously failing classes. The probe asserts the whole-method hook is actually
present on each previously oversized method, not merely a nonthrowing transform.
It is NOT a full writer census or graph/native acceptance gate.

## Indirect writers and recorded graph inputs — checkpoint

Required invariant is unchanged: useful complete world/inventory custody with
real generation-fenced helper resume consumption. This checkpoint does NOT
qualify production grants, satisfy the prerequisite, or authorize merging.
The binding requirement is implementation in this same PR, not a deployment,
signing, soak or human-decision gate.

Suggested mechanism advanced:

- Retained bootstrap collection/bulk writer method references are redirected to
  ordinary visible bridges before store transformation. This covers hidden
  lambda callers even when the reference predates the lease. Preserve bound
  receiver subtypes; a generic receiver in a static bridge breaks JVM lambda
  capture validation. Serializable writer references and unknown writer
  bootstraps fail transformation/stop the ledger rather than silently changing
  serialization semantics or accepting an unmonitored caller.
- Reflective JDK mutators resolve instance receivers or static bulk destination
  arguments. Reflected instrumented bodies keep their own barriers; native
  getters must not create spurious write evidence. Instance/array VarHandle
  writes resolve the actual coordinate; unknown MethodHandle/Unsafe and static
  VarHandle scopes remain conservative opaque fences. This is not an exhaustive
  native/JNI or class-definition proof.
- PDC/NBT and fastutil readers now require defining-loader input bytes actually
  recorded after successful transformation, with no inherited-resource fallback.
  The bounded input registry includes eligible application/server definitions.

Executed verification:

- 119 custody tests, 583 adapter tests: zero failures/errors/skips. Includes
  retained pre-lease references, inherited receiver capture, reflective map/fill/
  arraycopy, destination-isolated array/VarHandle writes, unknown-handle epoch
  loss and serializable writer rejection.
- Independent narrow review found reflected static sort/replaceAll shadowed by
  the instance-collection dispatch. A transformed-fixture test reproduced HELD
  inside the JDK comparator before the fix. The fixed test requires LOST before
  that callback for Collections and Arrays sorts, while another receipt survives.
  This review is not exact-final-head production approval.
- `native-indirect-paper.json` records actual pinned Paper execution, including
  the retained raw PDC map method-reference and reflected identical-map writes,
  in addition to both ProtectionFixture identical-content replacements and prior
  alias/helper/unrelated-owner cases. Source hashes are checked before/after
  execution and owned three-port shutdown is verified by the harness.

Still implement the whole-region world/chunk/palette/block-entity and equipment/
item/component binder, exact BlockWorld/HelperInventory commits and real resume
consumer. MonitorRuntime still has no qualified production supplier. Do not
replace that missing proof with a true constant or promote this partial TEST
ledger. The remaining work stays on this one draft PR; no CI polling is needed
until the producer exists.

## Destination-scoped native attempts — current checkpoint

Required invariant remains COMPLETE native world/inventory/equipment/PDC custody,
useful exact helper commits and live epoch/generation/sequence-fenced real resume
validation. Production acquisitions remain OFF. None of the partial evidence
below qualifies that invariant; do not mark the prerequisite complete or merge
this branch until the remaining native coverage and real helper consumer pass.
Keep the work on ONE PR, initially draft, with no deployment/signing/soak.

Suggested mechanism extended in this checkpoint:

- Pinned semantic entries now fence their native destination identities, rather
  than revoking every lease. Instance mutations target their receiver; PDC
  `copyTo` targets only its destination argument; static chest `swapContents`
  targets both argument identities. Descriptor argument indices are converted
  to JVM slots correctly across long/double arguments. Duplicate targets are
  identity-deduplicated, including before the first binding. Whole-method opaque
  fallback remains conservative and separate from these targeted attempts.
- `BlockAddressIndex` projects exact CraftBlock wrappers to bounded monitor-owned
  cell identities using native world identity and full signed x/y/z coordinates.
  Fresh wrappers for the same cell resolve to the same resource. No plugin/native
  virtual getter, equals or hashCode runs; unleased lookups allocate no retained
  address. Address records do not change when an old BlockPos alias is mutated.
  This is API-attempt projection, NOT chunk/palette/block-entity graph coverage.
- `NativeInputs` authenticates the block projector's pinned pre-transform inputs
  by defining-loader identity and exact input bytes recorded AFTER successful
  transformation. An inherited parent .class resource cannot authenticate a
  shadow definition. This is not final-loaded-byte proof against a later foreign
  transformer, and other partial graph readers still need the same provenance
  qualification. Production authority remains disabled throughout.
- Multi-target admission is atomic under the ledger lock and retains the global
  in-flight acquire/validation fence. Completion still scans CURRENT bindings of
  every pending target/approved owner; scoped semantics do not replace ordinary
  store/array/JDK publication hooks or retained-alias bindings. The targeted hook
  participates in exact anchor-stack provenance, not a transferable write token.

Executed verification on final native source:

- 113 custody tests, 538 adapter tests: zero failures/errors/skips. New tests
  cover scoped receiver loss before original body, untouched source/other lease,
  static two-target wide slots, duplicate startup targets at capacity one,
  helper sequence fencing, exception/catch unwind, mutable public-hook arguments,
  exact block address identity/bounds and a real shadow-definition/resource
  counterexample. Existing pending-owner publication/reacquisition tests pass.
- `probe_events.py --native --output .../native-targeted-paper.json` PASSED on
  actual pinned Paper build60 with source hashes captured before compilation,
  unchanged-input verification and owned three-port shutdown verification.
  Both ProtectionFixture identical-content chest replacements lose at actual
  CraftBlock.setType using fresh wrappers. Equipment/PDC identical replacements,
  remove and destination copyTo lose synchronously. The eight prior backing-array,
  ABA and retained iterator alias cases and exact PDC helper commit still pass.
  Four NEW positive controls retain the exact original receipt with zero writes:
  detached chest snapshots, another world cell, another equipment object, and
  another PDC plus copying FROM the leased source into an unleased destination.
- Independent narrow review reproduced startup duplicate-target capacity loss
  and inherited-resource shadow-definition acceptance; both now have passing
  regressions and fixes. That review was not final production qualification.
- The isolated module has its own lightweight `custody-tests` workflow because
  the ordinary adapter build does not execute its tests. It checks the exact PR
  head on Java 21 and uploads JUnit results; this is not a native qualification,
  deployment or soak workflow. Required existing gates are unchanged.
- `bash scripts/check.sh fast`: 135 metrics PASS; jobs/stories explicitly NOT RUN.
  Doctor: 124 checks PASS, three pre-existing notes-section budget warnings.
  Initial adapter execution failed three connector tests because this fresh
  checkout lacked driver/connector npm dependencies. After npm ci, the ENTIRE
  adapter test/jar command was rerun successfully, not only the failed tests.

Remaining implementation is still this SAME one-PR card: qualify region-local
world/chunk/palette/block-entity and equipment/item/component graphs; qualify or
deny all remaining JDK/view/reflection/VarHandle/Unsafe/native writer paths and
class definition/transformer provenance; wire real BlockWorld/HelperInventory
exact commit authority and the real resume-authority consumer. Then run final
cold review, exact-head CI and merge the ONE PR to main. Do not turn the granting
TEST ledger or API-only target bindings into production authority.

## Pinned backing storage and JDK aliases — previous checkpoint

Required invariant remains the complete leased world/inventory/equipment/PDC
write boundary, useful exact helper commits and generation/sequence-fenced resume
validation. Production grants remain OFF; these partial probes do not qualify
that invariant. No PR or merge yet.

Suggested mechanism extended in this checkpoint:

- `PinnedFastutilGraph` reads exact 8.5.15 map key/value backing arrays and the
  inherited mutable default return value. Both declaring class byte hashes are
  pinned. Array identities, spare slots, nested descendants and old rehash arrays
  remain watched. Arbitrary map implementations/subclasses are refused.
- `JdkStorageGraph` reads exact bootstrap HashMap table/node/tree-node and
  ArrayList backing-array storage without virtual collection callbacks. The
  startup agent opens only java.util to its own bootstrap module; layout mismatch
  denies graph construction. This is a layout check, NOT JDK writer coverage.
- Supported exact HashMap views/iterators and ArrayList iterators/sublist resolve
  their final native owner at write admission, even if the view did not exist at
  initial binding. Both alias and owner stay pending until completion. Completion
  scans their CURRENT resource bindings, so initially unbound iterator writes
  cannot launder new descendants through later helper publication/reacquisition.
  This is not an exhaustive view/iterator catalogue (e.g. sublist iterators and
  other collection implementations still need qualification).
- ProtectionFixture exposes a conformance-only callback immediately before its
  first destructive setType, AFTER detached snapshots. Both replacement tests
  now require the actual CraftBlock.setType loss reason, not incidental snapshot
  ChestBlockEntity.loadAdditional over-revocation.
- Probe grant acquisition/receipt/initial validation are atomic under the ledger
  lock. This avoids a false initial-grant assertion from unrelated in-flight
  admission between three separately locked reads; no failed lease is retried.
- Native evidence runner records source hashes BEFORE the build and refuses a
  changed input after execution. Earlier intermediate runs whose sources changed
  concurrently are not treated as final-source evidence.

Verification before the final expanded native run: 95 custody tests and 538
ordinary adapter tests pass, no failures/errors/skips. This includes actual
transformed JDK iterator.remove, no-op view.clear, helper ListIterator.set with
nested alias publication, and pending-unbound iterator owner publication through
reacquisition. Independent narrow reviews found no concrete defect in the new
fastutil reader or the pending-owner mechanism; only the first review executed
targeted tests, the later owner review was static. Neither is final production
qualification. Doctor could not run in this fresh workspace: repoptimizer is not
installed (`No module named repoptimizer`).

The preceding actual pinned-Paper run passed six semantic grant/loss operations,
exact PDC helper commit, retained byte-array ABA, nested identical int/long writes,
fastutil backing key/value array identical writes and removed old nested byte
alias. It attributed both chest replacements to actual setType. Its evidence is
`evidence/native-storage-paper.json`; it predates the view-owner extension.
Final expanded native command PASSED on the final source with source-stability
checks and owned-port cleanup verified. `evidence/native-storage-views-paper.json`
adds retained ListIterator identical set and raw PDC-map Iterator.remove, each
attributed to its exact instrumented JDK call site. All six semantic operations,
eight alias scenarios and exact PDC helper commit passed. The first expanded
attempt timed out during server startup (no acceptance operations executed).
Removing per-store identity-map/stream allocation before any graph binding
avoided that new startup overhead; the entire fresh-server command then passed,
not just the previously failed step. This was not a controlled performance
comparison. The timeout is not counted as passing evidence.
95 custody tests were rerun green after that optimization. All owned native
servers stopped; the final runner verified its three ports closed. No live
operator server was deployed.

Next implementation is still SAME one-PR card: qualify region-local world/chunk,
block-entity and equipment/item/component graphs; make semantic scopes target
actual resource ownership rather than all leases (detached snapshots currently
over-revoke); qualify remaining JDK/view/reflection/VarHandle/Unsafe/native writer
paths or deny unsupported coverage; wire real BlockWorld/HelperInventory exact
commit authority and resume consumer; run final gates/review, open ONE PR and
merge to main. No deployment/signing/soak or frozen-schema changes.

## Bounded PDC graph binding — previous checkpoint

Required invariant is still synchronous native write fencing across the complete
leased world/inventory/equipment/PDC scope, useful helper commits, no overlapping
admission and exact generation/sequence receipt validation. This branch remains
INCOMPLETE and production grants remain OFF. There is no PR or merge yet.

Suggested mechanism now implemented:

- `NativeGraph` performs bounded, cycle-safe identity closure. `bindGraph` requires
  quiescence, preflights the entire closure/capacity and publishes bindings under
  the ledger lock. Unknown nodes and policy replacement are refused.
- `PaperPdcGraph` reads explicit pinned PDC/NBT layouts and exact bootstrap
  HashMap/ArrayList representations, including nested compound/list tags and
  byte/int/long backing arrays. It does not invoke plugin node getters. The
  resource-byte hashes and field checks are input checks, NOT an exhaustive
  writer-coverage or classloader qualification certificate.
- Pre-publication closure binds assigned descendants; post-write closure covers
  supported collection and bulk-array publication. Old identities stay watched.
  Unknown publication or exhausted capacity stops the epoch, not merely a lease.
- Completion uses CURRENT resource bindings: an initially unbound pending map can
  become a published descendant before inserting a new graph. Invalidating only
  the first lease and rescanning entry-time resources would allow a later acquire
  to miss that graph. Independent review executed that counterexample; the fix
  has a two-thread regression through insertion, completion and reacquisition.
- The separate test agent binds an actual PDC graph; no granting probe classes or
  qualification flag are added to production jars. Exact helper writes may have
  multiple intercepted steps; tests require strictly advancing sequence and
  exact fresh-receipt validity instead of a hardcoded helper-write count of one.

Executed final-source verification: 78 isolated custody tests and 538 ordinary
adapter tests pass with zero failures/errors/skips. The adapter run first failed
three connector tests because fresh-checkout Node dependencies were absent;
locked driver/connector installs corrected that environmental failure before
rerunning the complete adapter suite.

Actual pinned Paper observed the six prior semantic loss cases, exact native
helper sequence advancement (sequence2), and synchronous retained-byte-array ABA
loss BEFORE restoration. However, the expanded nested-tag test FAILED CLOSED:
`CompoundTag` uses `it.unimi.dsi.fastutil.objects.Object2ObjectOpenHashMap`, which
the explicit reader currently refuses. This is an INCOMPLETE native acceptance
run, not a passing qualification. Raw log, observations and source hashes are in
`evidence/native-pdc-graph-partial.{json,log}`. The owned server was stopped and
all three loopback ports verified closed. An earlier byte-only acceptance reached
its PASS marker but the runner initially raced shutdown-port closure; it is not
relabeled as a fully passing command. The runner now has bounded port-drain
verification. Doctor was not rerun in this checkpoint.

Immediate next implementation: support the exact pinned fastutil storage layout
without opening arbitrary collection callbacks, then rerun the SAME nested PDC
acceptance. Preserve unknown-type denial and the pending-map publication test.

Remaining before production qualification: world/palette and chest ownership,
equipment/inventory stack/component closure, resource-local semantic targets
(the existing global hook still over-revokes detached snapshots), unsupported
JDK views/iterators, method-handle/Unsafe/native writer qualification, atomic
qualified acquire plus real adapter helper/resume integration. Do not treat this
PDC graph slice as completion or enable MonitorRuntime's hard-disabled gate.

## Historical partial native attempt fences

Required invariant remains the synchronous write/reacquisition/receipt fence above.
This remains INCOMPLETE; production grants are OFF, no PR/merge/deployment/signing.

Implemented mechanism: `PaperSemanticTransformer` verifies exact pre-transform
class hashes and exact method descriptors from pinned build60, then installs
method-entry attempt scopes on 10 native/API storage classes. Entry precedes
original instructions and equality/no-op returns; the scope encloses original
catches/finally and closes on return or exceptional unwind. It composes BEFORE
the existing store transformer, not instead of it. All held resources are
conservatively affected; this is not yet a region-aware native ownership binder.
Exact helper provenance can authorize semantic scopes and advances receipt sequence.

Reproduce actual bounded Paper probe:

```
python3 adapter/custody/probe_events.py --native --output "$TMPDIR/native-proof.json"
```

The runner builds a SEPARATE `craftmax-custody-native-probe.jar` test agent. Its
granting test ledger is NOT MonitorRuntime's ledger. Neither production monitor
jar contains the test support/agent. This probe cannot enable production grants.
The native probe composes the semantic scopes with the existing store barriers.
Evidence: `evidence/native-semantic-paper.json`; fresh owned loopback server was
stopped and all three ports checked closed.

Executed: six test grant-to-loss cases (actual ProtectionFixture both chest
halves, equal equipment/PDC replacement, PDC remove/copyTo), plus exact native
PDC helper commit retaining HELD, advancing sequence, rejecting the previous
receipt and validating the fresh one. IMPORTANT: both chest cases first lose in
snapshot `ChestBlockEntity.loadAdditional` BEFORE replacement. That is conservative
over-revocation, NOT isolated proof of the exact chest replacement writer hook.
The full source hashes and exact loss reasons are preserved in the evidence.

NEW executed coverage counterexample: a retained native `ByteArrayTag` backing
byte-array alias is mutated A->B->A. Serialized PDC contents end equal, test lease
remains HELD with sequence0 and a valid original receipt. Semantic entries plus
unbound store barriers do NOT fence that alias; snapshot+tick equality cannot
repair the loss of continuity. Do not remove the hard-disabled production gate.
Native root/alias binding, publication closure, owner precision/availability and
real adapter helper/resume integration remain necessary on THIS SAME card.

Latest verification: 65 isolated custody tests and 538 adapter tests pass with
zero failures/errors/skips. New tests cover no-op entry, pre-body invalidation,
in-flight acquisition/catches/unwind, helper sequence and other-lease revocation,
pinned input/method rejection, and production-jar test-support exclusion.
Independent narrow source review ran custody tests and found no blocking scope
or test-isolation defect. It flagged that loss assertions do not independently
attribute a composed loss to the intended operation; the chest over-revocation
above illustrates that limitation. No final production-qualification review is
claimed. Doctor was NOT rerun in this checkpoint; prior doctor result is historical.

Next implementation: qualify bounded native roots and retained mutable closure
(including PDC tag arrays), and isolate actual replacement writer attribution.
Keep admission closed until all required native writer/alias tests and useful
real helper grants pass; then integrate resume consumer, run full gates/review,
open the ONE PR, and close only after merge to main.

## Remaining Paper acceptance work

### Executed counterexample: event cancellation is not a native boundary

Run the bounded, opt-in negative probe from the repository root (Java 21):

```
python3 adapter/custody/probe_events.py --output "$TMPDIR/custody-event-evidence.json"
```

The runner creates fresh owned loopback Paper state, builds the separate
conformance fixture, verifies the exact patched-server SHA above, and stops
the server in `finally`, checking all three owned ports are closed. It does not
install the incomplete agent, alter product schemas, or deploy anything live.
The Java probe additionally requires the owned-root marker and empty cells;
its JVM property alone is insufficient. It is absent from the adapter jar and
disabled in ordinary conformance. Evidence: `evidence/event-only-paper.json`.

Actual build60 result: registered 421 concrete event classes / 363 distinct
handler lists from the Paper API jar. The positive synthetic
`InventoryMoveItemEvent` control was observed once and cancelled. During each
of these six direct API operations, no event reached those handlers:

- ACTUAL `ProtectionFixture.replaceInventory`, separately on both double-chest
  halves. Native container identities changed; block data and combined inventory
  contents remained identical.
- Identical-content equipment and PDC replacement. Native hand-stack and tag
  identities changed while serialized values stayed equal.
- PDC removal and `copyTo`; changed native contents were verified.

This is a controlled counterexample to the proposed event-only binder, NOT a
positive custody grant/deny test or an exhaustive native writer census. Scanning
the API jar does not claim coverage of arbitrary plugin-defined events. Deferred
notifications cannot prevent the already-completed writes or preserve continuous
custody across identical replacement. Putting a generation token around helper
setters does not intercept these foreign setters. A documented unknown-surface
fallback must deny the custody GRANT, not pretend it can cancel an API write
that never invokes a listener. `MonitorRuntime` therefore remains unqualified.

### Native implementation still required

- Audit/classify every mandatory native writer and API attempt before no-op/
  equality shortcuts. Existing source association is not reproducible-build proof;
  byte inputs are pinned by the explicit probe. The known oversize issue is solved,
  NOT the remaining custody coverage/binding problem.
- Bind actual palette/section/raw arrays, tile inventory lists/stacks/components,
  entity equipment and PDC backing graphs. Shallow assigned-reference tagging is
  NOT deep graph admission. Handle copyTo, collection-inserted aliases, native
  list/stack aliases and both chest halves. Binding is not yet integrated with
  a qualified atomic Paper resource-graph admission routine.
- Qualify uninstrumented library/native/Unsafe/method-handle paths or deny grants
  whenever they cannot be excluded. Constructor and redefinition coverage matter.
  Further tests must cover loader-identity collisions and array hierarchy joins.
- Integrate exact helper commits and resume-authority receipt consumption; no
  protection callback can run under inherited helper authority.
- Execute ACTUAL ProtectionFixture.replaceInventory (lines65–76), equal-value
  equipment/PDC edits, stale native aliases, hopper/player writes and positive
  helper grants on pinned Paper. The ledger's same-content test is modeled,
  NOT ProtectionFixture acceptance.
- Update design/architectural notes for the completed mechanism, run doctor and
  affected gates, obtain exact-final-head independent review, open ONE PR and
  merge green to main. Live deployment, if needed, is a separate follow-up.
