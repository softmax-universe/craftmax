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
            Set<Resource> resources = bindings.get(storage);
            List<Object> tracked;
            // Bootstrap JDK views/iterators can mutate a bound map/list without
            // entering instrumented code on that native owner. Resolve only
            // exact reader-approved final owner links, never foreign getters.
            if (storage != null && !graphs.isEmpty()) {
                Set<Object> identities = Collections.newSetFromMap(new IdentityHashMap<>());
                identities.add(storage);
                Set<NativeGraph> policies = Collections.newSetFromMap(new IdentityHashMap<>());
                policies.addAll(graphs.values());
                Set<Resource> discovered = new HashSet<>();
                for (NativeGraph graph : policies) {
                    Object owner = graph.owner(storage);
                    if (owner != null) {
                        identities.add(owner);
                        discovered.addAll(bindings.getOrDefault(owner, Set.of()));
                    }
                }
                if (!discovered.isEmpty()) {
                    bind(storage, discovered, true);
                    resources = bindings.get(storage);
                }
                tracked = List.copyOf(identities);
            } else tracked = Collections.singletonList(storage);
            // Copy: binding an assigned alias can merge the same identity's set.
            Set<Resource> exact = resources == null ? Set.of() : Set.copyOf(resources);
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
            if (!bindings.isEmpty()) ledger.stop("opaque method invalidated native alias coverage at " + site);
            CustodyLedger.Write write = ledger.beginOpaque(site);
            write.onCompletion(() -> {
                if (!bindings.isEmpty()) ledger.stop("native bindings overlapped opaque method at " + site);
            });
            return write;
        }
    }

    CustodyLedger.Write semantic(String site) { return ledger.beginSemantic(site); }

    int boundObjects() { synchronized (ledger) { return bindings.size(); } }
}
