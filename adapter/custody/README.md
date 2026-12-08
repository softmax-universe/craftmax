# Custody monitor — INCOMPLETE ENGINEERING BRANCH

This module is NOT a qualified continuous-custody producer. Do not install it on
an operator server or merge it as completion of the custody prerequisite.
`MonitorRuntime` deliberately denies ALL production acquisitions. There is no
qualification override, environment flag or late-attach mode. Its separate jar
is not packaged into the adapter, image or frozen product configuration.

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
- Identity-based native storage bindings, retained aliases, generic bytecode
  barriers before field/array stores and selected JDK mutation call sites.
- Exact commit-anchor stack provenance to reject synchronous callback borrowing.
- Startup-only bootstrap agent with privately relocated ASM; unsupported coverage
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

## Verified in the current work session

- Isolated module: 29 tests, zero failures/errors/skips, including a real child JVM
  using the shaded startup agent, bootstrap identity and unsupported-grant denial.
- Existing adapter `test jar`: 538 tests, zero failures/errors/skips.
- Actual pinned Paper build60 booted with agent after fixing a JOML pre-Java-5
  class-version verifier failure. This is startup compatibility ONLY, not custody
  qualification. Server log still reported oversized-method transformation failures
  and plugin resource-lookup failures. Parent-loader byte-resource lookup was then
  fixed and isolated tests rerun, but Paper has NOT been rerun after that fix.
- The disposable server was stopped. No live deploy/signing/soak was performed.
- No PR is open. No merge has occurred. Doctor/full gate/exact-head cold review
  and CI remain required before the single PR is eligible to land.

## Independent review: unresolved correctness defects

The review executed additional in-memory verified-bytecode probes, beyond the
passing checked-in tests. DO NOT interpret the green test count as coverage.

1. `CustodyLedger.beforeWrite` releases its lock and removes lost resources before
   the actual underlying store completes. Another acquisition can therefore race
   an already-admitted mutation. Add begin/end operation tracking (including
   exceptions and reentrant callbacks), or a proved strict writer/admission
   confinement rule. Track writes even when the resource is initially unleased.
2. `StoreTransformer` skips every barrier before a constructor's super/this call.
   Constructor arguments can write an existing bound array or another object.
   Instrument initialized targets there without passing uninitialized `this`.
3. PUTSTATIC hooks use the symbolic field owner rather than the declaring class.
   Inherited static-field references can miss an identity binding on the actual
   storage owner. Resolve JVM field ownership or use canonical static identities;
   also cover reflective static setters with null receiver.

Add reproductions for all three before fixing them. Further missing tests include
hidden/lambda/reflective provenance, loader-identity collisions, array hierarchy
joins and reference propagation through collection mutations.

## Remaining Paper acceptance work

- Pin exact patched build60 provenance; audit/classify every mandatory native
  writer and API attempt before no-op/equality shortcuts. Resolve oversized
  methods rather than silently claiming they were transformed.
- Bind actual palette/section/raw arrays, tile inventory lists/stacks/components,
  entity equipment and PDC backing graphs. Shallow assigned-reference tagging is
  NOT deep graph admission. Handle copyTo, list/stack aliases and both chest halves.
- Qualify uninstrumented library/native/Unsafe/method-handle paths or deny grants
  whenever they cannot be excluded. Constructor and redefinition coverage matter.
- Integrate exact helper commits and resume-authority receipt consumption; no
  protection callback can run under inherited helper authority.
- Execute actual ProtectionFixture.replaceInventory (lines65–76), equal-value
  equipment/PDC edits, stale native aliases, hopper/player writes and positive
  helper grants on the pinned runtime. The ledger's same-content test is NOT that
  ProtectionFixture acceptance test.
- Update architectural notes after implementation, run doctor and affected gates,
  obtain exact-final-head independent review, open ONE PR and merge green to main.
