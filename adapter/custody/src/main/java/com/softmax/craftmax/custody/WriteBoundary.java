package com.softmax.craftmax.custody;

import java.util.*;
import com.softmax.craftmax.custody.CustodyLedger.*;

/**
 * Identity bindings for native storage, including old aliases. Content equality
 * is never consulted. Registration is NOT coverage qualification: the Paper
 * binder must identify every mandatory storage root before granting custody.
 */
final class WriteBoundary {
    private final CustodyLedger ledger;
    private final int maxObjects;
    private final IdentityHashMap<Object, Set<Resource>> bindings = new IdentityHashMap<>();
    private final IdentityHashMap<Object, Set<Resource>> fixedBindings = new IdentityHashMap<>();
    private final IdentityHashMap<Object, Integer> pending = new IdentityHashMap<>();
    private final Map<Resource, NativeGraph> graphs = new HashMap<>();
    private record FieldKey(Class<?> owner, String name, String descriptor) {
        static FieldKey of(java.lang.reflect.Field field) {
            return new FieldKey(field.getDeclaringClass(), field.getName(), field.getType().descriptorString());
        }
    }
    // An owning edge is NOT whole-object custody. LivingEntity tick/position
    // fields must remain writable while its equipment edge is watched. Retain
    // both edge keys and old child identities across replacement/release.
    private final IdentityHashMap<Object, Map<FieldKey, Set<Resource>>> fields = new IdentityHashMap<>();
    private final IdentityHashMap<Object, Map<FieldKey, Set<Resource>>> fixedFields = new IdentityHashMap<>();
    private int fieldCount;
    private long bindingVersion;
    private BlockAddressIndex blockAddresses;
    private JdkMapOwners fixedMapOwners;

    /** Stage fixed graph interpretation together with mutable closure. Used on
     * initial admission AND before/after publication; never publish one root
     * before all of that projection's reflection/layout/capacity checks pass. */
    private final class FixedStage {
        final IdentityHashMap<Object, Set<Resource>> storage = new IdentityHashMap<>();
        final IdentityHashMap<Object, Map<FieldKey, Set<Resource>>> edges = new IdentityHashMap<>();
        JdkMapOwners owners;
        long additional;
        void add(NativeGraph.Dependencies dependencies) {
            for (var root : dependencies.storage())
                storage.computeIfAbsent(root.root(), ignored -> new HashSet<>()).addAll(root.resources());
            for (var edge : dependencies.edges()) {
                requireFieldOwner(edge.owner(),edge.field());
                edges.computeIfAbsent(edge.owner(),ignored -> new HashMap<>())
                    .computeIfAbsent(FieldKey.of(edge.field()),ignored -> new HashSet<>()).addAll(edge.resources());
            }
        }
        void preflight(long additionalMutableFields) {
            long objects = storage.keySet().stream().filter(value -> !fixedBindings.containsKey(value)).count();
            if ((long)fixedBindings.size()+objects > maxObjects)
                throw new IllegalStateException("native fixed binding capacity exhausted");
            additional = additionalFields(fixedFields,edges);
            if ((long)fieldCount+additional+additionalMutableFields > maxObjects)
                throw new IllegalStateException("native field binding capacity exhausted");
            owners = fixedMapOwners;
            if (owners == null && storage.keySet().stream().anyMatch(value ->
                    value.getClass()==HashMap.class || value.getClass()==LinkedHashMap.class
                    || value.getClass()==java.util.concurrent.ConcurrentHashMap.class)) {
                try { owners = new JdkMapOwners(); }
                catch (ReflectiveOperationException e) { throw new IllegalArgumentException("unsupported fixed map alias layout",e); }
            }
        }
        void publish(boolean publication) {
            if (publication) {
                // This resolver may be installed for the FIRST time by this
                // projection. Earlier view/iterator writes then recorded only
                // their alias, not the map owner. Resolve all pending aliases
                // with the staged resolver BEFORE any fixed roots publish.
                if (owners != null) for (Object alias : pending.keySet()) {
                    Object owner = owners.owner(alias);
                    if (owner == null || !storage.containsKey(owner)) continue;
                    Set<Resource> newlyBound = new HashSet<>(storage.get(owner));
                    newlyBound.removeAll(fixedBindings.getOrDefault(owner,Set.of()));
                    if (!newlyBound.isEmpty()) ledger.bindingChanged(newlyBound);
                }
                for (var entry : storage.entrySet()) {
                    if (!pending.containsKey(entry.getKey())) continue;
                    Set<Resource> newlyBound = new HashSet<>(entry.getValue());
                    newlyBound.removeAll(fixedBindings.getOrDefault(entry.getKey(),Set.of()));
                    if (!newlyBound.isEmpty()) ledger.bindingChanged(newlyBound);
                }
                for (var entry : edges.entrySet()) {
                    if (!pending.containsKey(entry.getKey())) continue;
                    for (var edge : entry.getValue().entrySet()) {
                        Set<Resource> newlyBound = new HashSet<>(edge.getValue());
                        newlyBound.removeAll(fixedFields.getOrDefault(entry.getKey(),Map.of()).getOrDefault(edge.getKey(),Set.of()));
                        if (!newlyBound.isEmpty()) ledger.bindingChanged(newlyBound);
                    }
                }
            }
            fixedMapOwners = owners;
            for (var entry : storage.entrySet())
                fixedBindings.computeIfAbsent(entry.getKey(),ignored -> new HashSet<>()).addAll(entry.getValue());
            publishFields(fixedFields,edges);
            fieldCount += (int)additional;
            if (!storage.isEmpty() || !edges.isEmpty()) bindingVersion = Math.incrementExact(bindingVersion);
        }
    }

    /** Preflight every terminal closure and fixed ancestry edge, then publish
     * bindings + the lease under one ledger lock. No partial plan may survive
     * reader failure, capacity denial, unsupported admission or overlap denial. */
    CustodyLedger.Lease bindAndAcquire(String owner, BindingPlan plan) {
        Objects.requireNonNull(plan);
        return bindAndAcquire(owner, () -> plan);
    }

    CustodyLedger.Lease bindAndAcquire(String owner, java.util.function.Supplier<BindingPlan> reader) {
        Objects.requireNonNull(reader);
        synchronized (ledger) {
            long stamp = ledger.bindingStamp();
            long version = bindingVersion;
            BindingPlan plan = Objects.requireNonNull(reader.get(), "native binding plan");
            var stagedBindings = new IdentityHashMap<Object, Set<Resource>>();
            var dependencies = new FixedStage();
            var stagedFields = new IdentityHashMap<Object, Map<FieldKey, Set<Resource>>>();

            Map<Resource, NativeGraph> stagedGraphs = new HashMap<>();
            BlockAddressIndex stagedAddresses = stageAddresses(plan);
            List<BindingPlan.Edge> allEdges = new ArrayList<>(plan.edges());
            for (BindingPlan.Block block : plan.blocks())
                allEdges.addAll(stagedAddresses.stage(block.wrapper(), block.resources()));
            for (BindingPlan.Storage root : plan.storage())
                stageGraph(root.root(), root.resources(), root.graph(), stagedBindings, stagedGraphs, dependencies);
            for (BindingPlan.FixedStorage root : plan.fixedStorage())
                dependencies.storage.computeIfAbsent(root.root(), ignored -> new HashSet<>()).addAll(root.resources());
            for (BindingPlan.Edge edge : allEdges) {
                var field = edge.field();
                requireFieldOwner(edge.owner(), field);
                var target = edge.graph() == null ? dependencies.edges : stagedFields;
                target.computeIfAbsent(edge.owner(), ignored -> new HashMap<>())
                    .computeIfAbsent(FieldKey.of(field), ignored -> new HashSet<>()).addAll(edge.resources());
                if (edge.graph() != null) {
                    stagePolicy(edge.resources(), edge.graph(), stagedGraphs);
                    Object child;
                    try { child = field.getType().isPrimitive() ? null : field.get(edge.owner()); }
                    catch (IllegalAccessException e) { throw new IllegalArgumentException("native owner field inaccessible", e); }
                    if (child != null) stageGraph(child, edge.resources(), edge.graph(), stagedBindings, stagedGraphs, dependencies);
                }
            }
            preflight(new ArrayList<>(stagedBindings.keySet()));
            long additionalFields = additionalFields(fields, stagedFields);
            dependencies.preflight(additionalFields);
            ledger.requireBindingStamp(stamp);
            requireBindingVersion(version);
            return ledger.acquireBound(owner, plan.resources(), () -> {
                // Admission may initialize readers and reenter native code.
                ledger.requireBindingStamp(stamp);
                requireBindingVersion(version);
                try {
                    graphs.putAll(stagedGraphs);
                    blockAddresses = stagedAddresses;
                    for (var entry : stagedBindings.entrySet()) bind(entry.getKey(), entry.getValue(), true);
                    dependencies.publish(false);
                    publishFields(fields, stagedFields);
                    fieldCount += (int)additionalFields;
                    bindingVersion = Math.incrementExact(bindingVersion);
                } catch (RuntimeException | Error failure) {
                    // Unexpected allocation/arithmetic failure after publication
                    // begins cannot leave a partially bound epoch reusable.
                    ledger.stop("native binding publication failed");
                    throw failure;
                }
            });
        }
    }

    private BlockAddressIndex stageAddresses(BindingPlan plan) {
        if (plan.blocks().isEmpty()) return blockAddresses;
        if (blockAddresses != null) return new BlockAddressIndex(blockAddresses);
        try { return new BlockAddressIndex(plan.blocks().getFirst().wrapper().getClass(), maxObjects); }
        catch (ReflectiveOperationException | java.io.IOException | java.security.NoSuchAlgorithmException e) {
            throw new IllegalArgumentException("unsupported atomic block address binding", e);
        }
    }

    private void stagePolicy(Set<Resource> resources, NativeGraph graph, Map<Resource, NativeGraph> staged) {
        for (Resource resource : resources) {
            NativeGraph prior = staged.getOrDefault(resource, graphs.get(resource));
            if (prior != null && prior != graph) throw new IllegalStateException("resource graph policy changed");
            staged.put(resource, graph);
        }
    }
    private void stageGraph(Object root, Set<Resource> resources, NativeGraph graph,
                            IdentityHashMap<Object, Set<Resource>> staged, Map<Resource, NativeGraph> policies,
                            FixedStage dependencies) {
        stagePolicy(resources, graph, policies);
        NativeGraph.Projection projection = graph.project(root,resources);
        dependencies.add(projection.dependencies());
        for (Object value : projection.nodes())
            staged.computeIfAbsent(value, ignored -> new HashSet<>()).addAll(resources);
        preflight(new ArrayList<>(staged.keySet()));
    }
    private void requireBindingVersion(long expected) {
        if (bindingVersion != expected) throw new IllegalStateException("native bindings changed during preflight");
    }
    private static long additionalFields(IdentityHashMap<Object, Map<FieldKey, Set<Resource>>> current,
                                          IdentityHashMap<Object, Map<FieldKey, Set<Resource>>> staged) {
        long count = 0;
        for (var entry : staged.entrySet())
            for (FieldKey key : entry.getValue().keySet())
                if (!current.getOrDefault(entry.getKey(), Map.of()).containsKey(key)) count++;
        return count;
    }
    private static void publishFields(IdentityHashMap<Object, Map<FieldKey, Set<Resource>>> current,
                                      IdentityHashMap<Object, Map<FieldKey, Set<Resource>>> staged) {
        for (var entry : staged.entrySet()) {
            var target = current.computeIfAbsent(entry.getKey(), ignored -> new HashMap<>());
            for (var edge : entry.getValue().entrySet())
                target.computeIfAbsent(edge.getKey(), ignored -> new HashSet<>()).addAll(edge.getValue());
        }
    }

    /** Bind one exact owner edge and its current storage closure atomically.
     * Does not certify the owner's lifecycle, other fields, or writer coverage.
     * Null children and primitive ownership fields are valid; every attempted
     * store to the edge still revokes, even an identical/null replacement. */
    void bindField(Object owner, java.lang.reflect.Field field, Collection<Resource> resources, NativeGraph graph) {
        synchronized (ledger) {
            ledger.requireQuiescent();
            long stamp = ledger.bindingStamp(), version = bindingVersion;
            Objects.requireNonNull(owner); Objects.requireNonNull(field); Objects.requireNonNull(graph);
            requireFieldOwner(owner, field);
            Set<Resource> exact = Set.copyOf(resources);
            if (exact.isEmpty()) throw new IllegalArgumentException("field needs a resource");
            for (Resource resource : exact) {
                NativeGraph prior = graphs.get(resource);
                if (prior != null && prior != graph) throw new IllegalStateException("resource graph policy changed");
            }
            FieldKey key = FieldKey.of(field);
            Map<FieldKey, Set<Resource>> prior = fields.get(owner);
            boolean additional = prior == null || !prior.containsKey(key);
            if (additional && fieldCount >= maxObjects)
                throw new IllegalStateException("native field binding capacity exhausted");
            Object child;
            try { child = field.getType().isPrimitive() ? null : field.get(owner); }
            catch (IllegalAccessException e) { throw new IllegalArgumentException("native owner field inaccessible", e); }
            var dependencies = new FixedStage();
            NativeGraph.Projection projection = child == null ? null : graph.project(child,exact);
            List<Object> closure = projection == null ? List.of() : projection.nodes();
            if (projection != null) dependencies.add(projection.dependencies());
            preflight(closure);
            dependencies.preflight(additional ? 1 : 0);
            ledger.requireBindingStamp(stamp); requireBindingVersion(version);
            // Publish only after ALL reflection/layout/closure/capacity checks.
            for (Resource resource : exact) graphs.put(resource, graph);
            fields.computeIfAbsent(owner, ignored -> new HashMap<>())
                .computeIfAbsent(key, ignored -> new HashSet<>()).addAll(exact);
            if (additional) fieldCount++;
            dependencies.publish(false);
            bindingVersion = Math.incrementExact(bindingVersion);
            for (Object value : closure) bind(value, exact, true);
        }
    }

    private static void requireFieldOwner(Object owner, java.lang.reflect.Field field) {
        // A static coordinate is the exact declaring Class identity, never a
        // receiver, subclass, class name, or the implementation's Class.class.
        boolean matches = java.lang.reflect.Modifier.isStatic(field.getModifiers())
            ? owner == field.getDeclaringClass() : field.getDeclaringClass().isInstance(owner);
        if (!matches || !field.trySetAccessible())
            throw new IllegalArgumentException("unsupported native owner field");
    }

    CustodyLedger.Write beforeField(Object storage, Class<?> owner, String name, String descriptor,
                                    Object reference, String site) {
        synchronized (ledger) {
            if (fields.isEmpty() && fixedFields.isEmpty()) return before(storage, reference, site);
            FieldKey key = null;
            if (fields.containsKey(storage) || fixedFields.containsKey(storage))
                key = new FieldKey(BoundaryHooks.declaring(owner, name, descriptor), name, descriptor);
            return admit(Collections.singletonList(storage), reference, site, false, true, key);
        }
    }

    /** Address binding is an API-attempt projection only, NOT chunk/alias coverage. */
    void bindBlock(Object block, Collection<Resource> resources) {
        synchronized (ledger) {
            ledger.requireQuiescent();
            Set<Resource> exact = Set.copyOf(resources);
            if (exact.isEmpty()) throw new IllegalArgumentException("block needs a resource");
            try {
                if (blockAddresses == null) blockAddresses = new BlockAddressIndex(block.getClass(), maxObjects);
                var projection = blockAddresses.project(block);
                Object identity = blockAddresses.find(projection);
                preflight(List.of(block, projection.position(), identity == null ? new Object() : identity));
                identity = blockAddresses.register(projection);
                bind(block, exact, true); bind(projection.position(), exact, true); bind(identity, exact, true);
            } catch (ReflectiveOperationException | java.io.IOException | java.security.NoSuchAlgorithmException e) {
                throw new IllegalArgumentException("unsupported block address binding", e);
            }
        }
    }


    /** Initial closure admission is atomic with respect to all hooked writes.
     * Retained identities are never unbound by replacement or lease release. */
    void bindGraph(Object root, Collection<Resource> resources, NativeGraph graph) {
        synchronized (ledger) {
            ledger.requireQuiescent();
            Set<Resource> exact = Set.copyOf(resources);
            if (exact.isEmpty()) throw new IllegalArgumentException("graph needs a resource");
            for (Resource resource : exact) {
                NativeGraph prior = graphs.get(resource);
                if (prior != null && prior != graph) throw new IllegalStateException("resource graph policy changed");
            }
            long stamp = ledger.bindingStamp(), version = bindingVersion;
            NativeGraph.Projection projection = graph.project(root,exact);
            List<Object> closure = projection.nodes();
            var dependencies = new FixedStage(); dependencies.add(projection.dependencies());
            preflight(closure);
            dependencies.preflight(0);
            ledger.requireBindingStamp(stamp); requireBindingVersion(version);
            for (Resource resource : exact) graphs.put(resource, graph);
            dependencies.publish(false);
            for (Object value : closure) bind(value, exact, true);
        }
    }

    private void preflight(List<Object> closure) {
        long additional = closure.stream().filter(value -> !bindings.containsKey(value)).count();
        if ((long) bindings.size() + additional > maxObjects)
            throw new IllegalStateException("native identity binding capacity exhausted");
    }

    private void propagate(Object root, Set<Resource> resources) {
        for (Resource resource : resources) {
            NativeGraph graph = graphs.get(resource);
            if (graph == null) continue;
            NativeGraph.Projection projection = graph.project(root,Set.of(resource));
            List<Object> closure = projection.nodes();
            var dependencies = new FixedStage(); dependencies.add(projection.dependencies());
            preflight(closure);
            dependencies.preflight(0);
            // Check every descendant, not only the immediately published root.
            for (Object value : closure) if (pending.containsKey(value)
                && !bindings.getOrDefault(value, Set.of()).contains(resource))
                ledger.bindingChanged(Set.of(resource));
            dependencies.publish(true);
            for (Object value : closure) bind(value, Set.of(resource), true);
        }
    }

    WriteBoundary(CustodyLedger ledger, int maxObjects) {
        this.ledger = Objects.requireNonNull(ledger);
        if (maxObjects <= 0) throw new IllegalArgumentException("positive binding bound required");
        this.maxObjects = maxObjects;
    }

    void bind(Object storage, Collection<Resource> resources) {
        bind(storage, resources, false);
    }

    private void bind(Object storage, Collection<Resource> resources, boolean admittedAssignment) {
        synchronized (ledger) {
            Objects.requireNonNull(storage);
            Set<Resource> exact = Set.copyOf(resources);
            if (exact.isEmpty()) throw new IllegalArgumentException("storage needs a resource");
            if (!bindings.containsKey(storage) && bindings.size() >= maxObjects) {
                ledger.stop("native identity binding capacity exhausted");
                throw new IllegalStateException("native identity binding capacity exhausted");
            }
            if (!admittedAssignment) ledger.bindingChanged(exact);
            bindings.computeIfAbsent(storage, ignored -> new HashSet<>()).addAll(exact);
            bindingVersion = Math.incrementExact(bindingVersion);
        }
    }

    /** Called by injected bytecode before the original store/mutator. */
    CustodyLedger.Write before(Object storage, Object newReference, String site) {
        synchronized (ledger) {
            // Single immutable target avoids startup identity-set allocation.
            if (bindings.isEmpty() && fixedBindings.isEmpty() && fields.isEmpty() && fixedFields.isEmpty()) return admitResolved(Collections.singletonList(storage), Set.of(), newReference, site);
            return admit(Collections.singletonList(storage), newReference, site, false);
        }
    }

    CustodyLedger.Write targetedSemantic(Object[] targets, String site) {
        return admit(Arrays.asList(targets), null, site, true);
    }

    private CustodyLedger.Write admit(Collection<Object> targets, Object newReference, String site, boolean semantic) {
        return admit(targets, newReference, site, semantic, false, null);
    }

    private CustodyLedger.Write admit(Collection<Object> targets, Object newReference, String site,
                                      boolean semantic, boolean fieldAttempt, FieldKey field) {
        synchronized (ledger) {
            Set<Object> identities = Collections.newSetFromMap(new IdentityHashMap<>());
            Set<Resource> discovered = new HashSet<>();
            Set<Resource> fixedAttempts = new HashSet<>();
            Set<NativeGraph> policies = Collections.newSetFromMap(new IdentityHashMap<>());
            policies.addAll(graphs.values());
            try {
                for (Object storage : targets) {
                    if (storage == null) continue;
                    identities.add(storage);
                    discovered.addAll(bindings.getOrDefault(storage, Set.of()));
                    Set<Resource> fixedStorage = fixedBindings.getOrDefault(storage, Set.of());
                    ledger.bindingInvalidated(fixedStorage, site);
                    discovered.addAll(fixedStorage); fixedAttempts.addAll(fixedStorage);
                    Map<FieldKey, Set<Resource>> edges = fields.get(storage);
                    if (edges != null) {
                        if (fieldAttempt) discovered.addAll(edges.getOrDefault(field, Set.of()));
                        else for (Set<Resource> resources : edges.values()) discovered.addAll(resources);
                    }
                    Map<FieldKey, Set<Resource>> fixed = fixedFields.get(storage);
                    if (fixed != null) {
                        Set<Resource> invalidated = new HashSet<>();
                        if (fieldAttempt) invalidated.addAll(fixed.getOrDefault(field, Set.of()));
                        else for (Set<Resource> resources : fixed.values()) invalidated.addAll(resources);
                        // A semantic receiver identifies the resources that a
                        // native API attempt could affect. It is not evidence
                        // that every fixed owning field was assigned. Normal
                        // writer provenance handles this attempt; exact field
                        // stores and unclassified indirect mutations still
                        // invalidate ancestry unconditionally below/above.
                        if (!semantic) ledger.bindingInvalidated(invalidated, site);
                        discovered.addAll(invalidated);
                        if (!semantic) fixedAttempts.addAll(invalidated);
                    }
                    // Exact JDK view/iterator links, not foreign virtual getters.
                    if (fixedMapOwners != null) {
                        Object owner = fixedMapOwners.owner(storage);
                        if (owner != null) {
                            identities.add(owner);
                            discovered.addAll(bindings.getOrDefault(owner, Set.of()));
                            Set<Resource> invalidated = fixedBindings.getOrDefault(owner, Set.of());
                            ledger.bindingInvalidated(invalidated, site);
                            discovered.addAll(invalidated); fixedAttempts.addAll(invalidated);
                        }
                    }
                    for (NativeGraph graph : policies) {
                        Object owner = graph.owner(storage);
                        if (owner != null) {
                            identities.add(owner);
                            discovered.addAll(bindings.getOrDefault(owner, Set.of()));
                            Set<Resource> invalidated = fixedBindings.getOrDefault(owner, Set.of());
                            ledger.bindingInvalidated(invalidated, site);
                            discovered.addAll(invalidated); fixedAttempts.addAll(invalidated);
                        }
                    }
                    // CraftBlock wrappers are ephemeral. Resolve their exact
                    // native world/cell, not wrapper equality or snapshot values.
                    if (semantic && blockAddresses != null && blockAddresses.accepts(storage)) {
                        var projection = blockAddresses.project(storage);
                        identities.add(projection.position());
                        // No graph-bound synthetic token: completion must not
                        // walk a wrapper/position through the palette reader.
                        // Their exact fields are fixed by the atomic plan.
                        discovered.addAll(blockAddresses.resources(projection));
                        Object address = blockAddresses.find(projection);
                        if (address != null) {
                            identities.add(address);
                            discovered.addAll(bindings.getOrDefault(address, Set.of()));
                        }
                    }
                }
            } catch (RuntimeException | Error failure) {
                ledger.stop("native target resolution failed at " + site);
                throw failure;
            }
            return admitResolved(List.copyOf(identities), Set.copyOf(discovered), newReference, site, fixedAttempts);
        }
    }

    // Caller holds the ledger lock. Snapshot targets so application-owned arrays
    // passed to the public hook cannot alter completion's identity set.
    private CustodyLedger.Write admitResolved(List<Object> tracked, Set<Resource> exact, Object newReference, String site) {
        return admitResolved(tracked, exact, newReference, site, Set.of());
    }

    private CustodyLedger.Write admitResolved(List<Object> tracked, Set<Resource> exact, Object newReference, String site,
                                               Set<Resource> fixedAttempts) {
            // Publication cannot launder a write admitted before this alias
            // became bound, including a write on another server thread.
            if (newReference != null && pending.containsKey(newReference)) ledger.bindingChanged(exact);
            int additional = 0;
            for (Object value : tracked) if (!pending.containsKey(value)) additional++;
            if ((long)pending.size() + additional > maxObjects) {
                ledger.stop("native in-flight identity capacity exhausted");
                throw new IllegalStateException("native in-flight identity capacity exhausted");
            }
            CustodyLedger.Write write = ledger.beginWrite(exact, site);
            for (Object value : tracked) pending.merge(value, 1, Math::addExact);
            write.onCompletion(() -> {
                try {
                    // JDK collection mutations and bulk array copies may publish
                    // multiple prebuilt graphs without any instrumented field store.
                    // Rescan before the operation releases its admission barrier.
                    for (Object value : tracked) {
                        Set<Resource> current = Set.copyOf(bindings.getOrDefault(value, Set.of()));
                        if (!current.isEmpty()) propagate(value, current);
                    }
                    // Delegate/backing mutations must preserve the enclosing
                    // inventory's contextual slot/default invariants too. Use
                    // retained bound roots, not an admission-leaking reader cache.
                    for(var binding:bindings.entrySet()) for(Resource resource:exact) {
                        if(!binding.getValue().contains(resource)) continue;
                        NativeGraph graph=graphs.get(resource);
                        if(graph!=null) graph.validatePublication(binding.getKey());
                    }
                } catch (RuntimeException | Error failure) {
                    ledger.stop("native publication closure failed at " + site);
                    throw failure;
                } finally {
                    for (Object value : tracked) {
                        int remaining = pending.get(value) - 1;
                        if (remaining == 0) pending.remove(value); else pending.put(value, remaining);
                    }
                }
            });
            try {
                if (newReference != null && !exact.isEmpty()) {
                    Set<Resource> published = new HashSet<>(exact);
                    published.removeAll(fixedAttempts);
                    if (!published.isEmpty()) {
                        propagate(newReference, published);
                        bind(newReference, published, true);
                    }
                }
            } catch (RuntimeException | Error failure) {
                ledger.stop("native publication preflight failed at " + site);
                write.failed(); throw failure;
            }
            return write;
    }

    CustodyLedger.Write opaque(String site) {
        synchronized (ledger) {
            // A coarse scope cannot propagate references stored by its skipped
            // individual barriers. After native identities have been bound,
            // merely losing current leases is insufficient: a later acquire
            // might otherwise miss aliases published inside this scope. Until
            // a full graph requalification mechanism exists, stop the epoch.
            // Startup scopes before ANY bindings remain admission-fenced but do
            // not prevent a future initial graph qualification.
            if (!bindings.isEmpty() || !fixedBindings.isEmpty() || !fields.isEmpty() || !fixedFields.isEmpty()) ledger.stop("opaque method invalidated native alias coverage at " + site);
            CustodyLedger.Write write = ledger.beginOpaque(site);
            write.onCompletion(() -> {
                if (!bindings.isEmpty() || !fixedBindings.isEmpty() || !fields.isEmpty() || !fixedFields.isEmpty()) ledger.stop("native bindings overlapped opaque method at " + site);
            });
            return write;
        }
    }

    CustodyLedger.Write semantic(String site) { return ledger.beginSemantic(site); }

    void indeterminateGeneratedWrites(String site) {
        // Even if no resource has been bound yet, siblings can retain a newly
        // generated destination across a FUTURE admission. No epoch recovery
        // until those writers are known quiescent is qualified here.
        ledger.stop("generated-array exceptional writers not quiescent at " + site);
    }

    int boundObjects() { synchronized (ledger) { return bindings.size(); } }
}
