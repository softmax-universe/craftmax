# Exact reserve-PDC writer increment

Required invariant: continuous server-derived world, both container halves/chunks,
helper equipment/reserve PDC custody, original instruction/receipt consumption,
and pre-effect loss or denial for foreign/equal/retained-alias writes. This
increment does not establish that invariant or authorize production grants.

Implementation: `PaperInventoryWriter` attaches exact defining-class, method and
JVM-descriptor paths from the two pinned Paper PDC methods to the private
`HelperInventory.applyPrepared(Prepared)` anchor. Both semantic attempt barriers
and Map call-site barriers execute those exact paths. All intervening frames
must match; conversion callbacks, reflection and same-class trampolines cannot
inherit a permit. The PDC definition's pre-transform SHA256 is verified through
`NativeInputs`, never through inherited resource lookup. The registered binder
constructs this partial policy instead of its previous constant-false writer.
`MonitorRuntime`'s independent production gate remains false. Equipment and
world writers are not admitted by this partial profile.

Executed command (Java 21; environment paths are local assets, not evidence
identity):

    CUSTODY_PAPER_JAR=<owned-cache>/paper/versions/1.21.8/paper-1.21.8.jar \
      ./gradlew --no-daemon --max-workers=2 :custody:test \
      --tests '*PaperInventoryWriterTest' --tests '*ExactWriterProvenanceTest' --rerun-tasks

Result at the original increment: 23 tests passed, zero failures/skips (11 new native-body tests, 12 existing
exact-provenance controls). An earlier invocation without the opt-in jar skipped
the 11 native-body tests and is not counted as native evidence. The successful
invocation loads actual pinned Paper PDC method bodies and shipped dependency
jars, with production semantic and collection instrumentation. The small adapter
anchor is generated in a unit loader, not a live registered helper. The granting
ledger is explicitly TEST-only. This is neither full native server acceptance
nor production writer qualification.

The controls execute set/remove, equal-value set and absent remove, consume
original acknowledgements, and reject conversion callback writes, reflection,
private overloads, same-class detours, other defining loaders, unobserved adapter
or PDC definitions and altered native input. Missing boundary calls deny.

Remaining: real equipment/world private-anchor writer paths and footprints;
ordinary item prototype/default and world interpretation; both physical chest
halves/chunks and complete authoritative lifecycle/registration; original
instruction/action association; useful production grant -> original session ->
actual native commit/resume with all negative controls; fresh exact-source D1b
evidence after final source changes; independent exact-head cold approval,
required hosted CI and merge. No acceptance requirement or ProtectionFixture
identical-content control was removed.

## Recovered increment and additional footprint controls

Recovered source `7e36d24b54a786cd317b981b9f512c8278bc35f6` was exercised again
with pinned Paper build60 extracted by paperclip (`-Dpaperclip.patchonly=true`).
The five additional native-body controls cover stale and missing original
receipts, a different helper's PDC, a second resource on the same terminal map,
and reentrant admission during the actual native `set` conversion callback.
Exact stack provenance cannot expand a transaction's resource footprint or
borrow another lease. Explicit invalid opt-in jar/library paths now fail instead
of reporting skips; absence of any opt-in still skips deliberately.

The focused command above now reports 28 tests, zero failures/errors/skips.
Full `:test :custody:test --rerun-tasks` reports adapter 1021 tests (zero
failures/errors/skips), custody 495 tests (zero failures/errors, 31 unrelated
opt-in skips). The 31 skips are NOT claimed as native coverage. The first full
adapter attempt lacked Node dependencies and failed four connector-backed tests;
after documented `npm ci` in driver/connector/minds, the forced rerun passed.
The missing-receipt control initially expected IllegalArgumentException; it now
asserts the actual explicit null-receipt rejection (NullPointerException) and
unchanged native data, without changing production exception behavior.

### Pinned main-hand storage profile: bounded native evidence, not production admission

Actual shipped `javap -p -c -s` inspection establishes the following innermost-first
stack at both EntityEquipment.set's semantic fence and EnumMap.put call-site:

    EntityEquipment.set(EquipmentSlot, ItemStack): ItemStack
    LivingEntity.setItemSlot(EquipmentSlot, ItemStack, boolean): void
    CraftEntityEquipment.setEquipment(EquipmentSlot, Bukkit ItemStack, boolean): void
    CraftEntityEquipment.setItemInMainHand(Bukkit ItemStack, boolean): void
    CraftEntityEquipment.setItemInMainHand(Bukkit ItemStack): void
    HelperInventory.applyPrepared(Prepared): void

The optional three-argument `PaperInventoryWriter` now pins the actual observed
EntityEquipment, LivingEntity and CraftEntityEquipment inputs and admits only
that exact storage path plus the existing reserve PDC paths. The binder still
uses the default PDC-only profile: this is NOT whole-operation qualification.
`setEquipment` calls `CraftItemStack.asNMSCopy` before the native setter; its
PatchedDataComponentMap copy can mutate the source copy-on-write field.
`LivingEntity.setItemSlot` calls `onEquipItem` AFTER storing equipment, and this
can dispatch EQUIP/UNEQUIP game events, including Bukkit GenericGameEvent plugin
callbacks. `silent=true` does not suppress that entire event branch. Therefore
an inventory-only path grant does not establish the whole operation footprint.

`native-equipment-writer-paper.json` records actual pinned Paper execution of
an empty IronGolem inventory through the real adapter's private `applyPrepared`
anchor on a separate TEST ledger. The original receipt is consumed, its
acknowledged successor stays HELD, and stale/missing receipts refuse without
executing their mutation callbacks. The default PDC-only profile denies the
same equipment path. Equal foreign setters, retained original EnumMap.put and
an equal equipment owner-field assignment all lose custody before the write.
ProtectionFixture's left/right identical-content chest replacements remain
in the same capture. Full source hashes and verified owned-port cleanup are
retained; the evidence test checks the five exact equipment cases.

Reproduction (Java 21, driver dependencies and pinned Paper setup as documented):

    python3 adapter/custody/probe_events.py --native --prewarm --probe-seconds 120 --output "$PWD/adapter/custody/evidence/native-equipment-writer-paper.json"
    node --test evals/test/custody-equipment-writer-evidence.test.mjs

An initial fixture run passed the positive anchor but failed later admission
because its own entrySet iteration cached an unsupported EnumMap view. The
fixture now retains the exact map, MAINHAND key and stack without constructing
that view; graph admission was NOT broadened or waived. A subsequent successful
native execution could not write its artifact because the worker workspace
environment variable was unset. The retained artifact comes from a fresh full
execution using the explicit output path above, not a reconstructed result.

The existing pinned PDC writer unit command reports 16 tests, zero failures,
errors or skips with explicit native input paths in this recovery run. That
unit count does not include equipment native cases.

Required next invariant: qualify the complete registered adapter transaction,
including original session/task identity and pre/post-store effects, before
attaching equipment authorization to the candidate. This empty-hand fixture
neither exercises the registered binder nor admits ordinary nonempty stack
closure, world/container setters or production resume. Production coverage
remains independently OFF; no production acceptance, exact-source final demo
evidence or final cold approval is claimed here.
