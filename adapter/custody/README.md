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
- Oversized array-method retry uses equivalent out-of-line bootstrap stores,
  not skipped barriers. Scratch-local reuse avoids quadratic verifier-frame
  memory growth. This does NOT yet solve all oversized Paper methods.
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

- Isolated module: 44 tests, zero failures/errors/skips. Includes a real child JVM
  using the shaded startup agent, bootstrap identity and unsupported-grant denial.
- Existing adapter `test jar`: 538 tests, zero failures/errors/skips.
- Independent generated-bytecode reviews reproduced the original admission,
  pre-super and static-owner defects. Checked-in regressions now pass. Additional
  review probes found application-handler ordering and late-binding races; both
  are fixed, with executable regressions retained. Hidden method-reference
  callback borrowing was also reproduced red before its correction.
- Actual pinned Paper build60 starts and enables CraftmaxAdapter under the agent.
  No VerifyError or plugin byte-resource lookup failure was observed in this
  run. Material's oversized `$values` array method now transforms via outlining.
  SEVEN other MethodTooLargeException failures remain (below). This startup is
  NOT custody qualification or a ProtectionFixture acceptance run.
- The disposable server was stopped and all three owned ports verified closed.
  No live deployment, signing or soak was performed.
- No PR is open and no merge has occurred. Doctor/full gates/exact-final-head cold
  review and CI remain required before the single PR is eligible to land.

## Unresolved oversized methods on actual build60

All failures stop custody authority; none is an approved coverage exclusion.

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

## Remaining Paper acceptance work

- Verify pinned build60 source/build equivalence; audit/classify every mandatory native
  writer and API attempt before no-op/equality shortcuts. Resolve the remaining
  oversized methods rather than silently claiming they were transformed.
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
