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
    private int fieldCount;
    private BlockAddressIndex blockAddresses;

    /** Bind one exact owner edge and its current storage closure atomically.
     * Does not certify the owner's lifecycle, other fields, or writer coverage.
     * Null children and primitive ownership fields are valid; every attempted
     * store to the edge still revokes, even an identical/null replacement. */
    void bindField(Object owner, java.lang.reflect.Field field, Collection<Resource> resources, NativeGraph graph) {
        synchronized (ledger) {
            ledger.requireQuiescent();
            Objects.requireNonNull(owner); Objects.requireNonNull(field); Objects.requireNonNull(graph);
            if (java.lang.reflect.Modifier.isStatic(field.getModifiers())
                    || !field.getDeclaringClass().isInstance(owner) || !field.trySetAccessible())
                throw new IllegalArgumentException("unsupported native owner field");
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
            List<Object> closure = child == null ? List.of() : graph.closure(child);
            preflight(closure);
            // Publish only after ALL reflection/layout/closure/capacity checks.
            for (Resource resource : exact) graphs.put(resource, graph);
            fields.computeIfAbsent(owner, ignored -> new HashMap<>())
                .computeIfAbsent(key, ignored -> new HashSet<>()).addAll(exact);
            if (additional) fieldCount++;
            for (Object value : closure) bind(value, exact, true);
        }
    }

    CustodyLedger.Write beforeField(Object storage, Class<?> owner, String name, String descriptor,
                                    Object reference, String site) {
        synchronized (ledger) {
            if (fields.isEmpty()) return before(storage, reference, site);
            FieldKey key = null;
            if (fields.containsKey(storage))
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
            List<Object> closure = graph.closure(root);
            preflight(closure);
            for (Resource resource : exact) graphs.put(resource, graph);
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
            List<Object> closure = graph.closure(root);
            preflight(closure);
            // Check every descendant, not only the immediately published root.
            for (Object value : closure) if (pending.containsKey(value)
                && !bindings.getOrDefault(value, Set.of()).contains(resource))
                ledger.bindingChanged(Set.of(resource));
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
        }
    }

    /** Called by injected bytecode before the original store/mutator. */
    CustodyLedger.Write before(Object storage, Object newReference, String site) {
        synchronized (ledger) {
            // Single immutable target avoids startup identity-set allocation.
            if (bindings.isEmpty() && fields.isEmpty()) return admitResolved(Collections.singletonList(storage), Set.of(), newReference, site);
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
            Set<NativeGraph> policies = Collections.newSetFromMap(new IdentityHashMap<>());
            policies.addAll(graphs.values());
            try {
                for (Object storage : targets) {
                    if (storage == null) continue;
                    identities.add(storage);
                    discovered.addAll(bindings.getOrDefault(storage, Set.of()));
                    Map<FieldKey, Set<Resource>> edges = fields.get(storage);
                    if (edges != null) {
                        if (fieldAttempt) discovered.addAll(edges.getOrDefault(field, Set.of()));
                        else for (Set<Resource> resources : edges.values()) discovered.addAll(resources);
                    }
                    // Exact JDK view/iterator links, not foreign virtual getters.
                    for (NativeGraph graph : policies) {
                        Object owner = graph.owner(storage);
                        if (owner != null) {
                            identities.add(owner);
                            discovered.addAll(bindings.getOrDefault(owner, Set.of()));
                        }
                    }
                    // CraftBlock wrappers are ephemeral. Resolve their exact
                    // native world/cell, not wrapper equality or snapshot values.
                    if (semantic && blockAddresses != null && blockAddresses.accepts(storage)) {
                        var projection = blockAddresses.project(storage);
                        identities.add(projection.position());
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
            return admitResolved(List.copyOf(identities), Set.copyOf(discovered), newReference, site);
        }
    }

    // Caller holds the ledger lock. Snapshot targets so application-owned arrays
    // passed to the public hook cannot alter completion's identity set.
    private CustodyLedger.Write admitResolved(List<Object> tracked, Set<Resource> exact, Object newReference, String site) {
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
                    propagate(newReference, exact);
                    bind(newReference, exact, true);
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
            if (!bindings.isEmpty() || !fields.isEmpty()) ledger.stop("opaque method invalidated native alias coverage at " + site);
            CustodyLedger.Write write = ledger.beginOpaque(site);
            write.onCompletion(() -> {
                if (!bindings.isEmpty() || !fields.isEmpty()) ledger.stop("native bindings overlapped opaque method at " + site);
            });
            return write;
        }
    }

    CustodyLedger.Write semantic(String site) { return ledger.beginSemantic(site); }

    int boundObjects() { synchronized (ledger) { return bindings.size(); } }
}
