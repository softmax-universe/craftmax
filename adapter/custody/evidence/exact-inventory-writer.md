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

Result: 23 tests passed, zero failures/skips (11 new native-body tests, 12 existing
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
