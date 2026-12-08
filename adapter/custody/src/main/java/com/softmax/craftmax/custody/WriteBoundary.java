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

    WriteBoundary(CustodyLedger ledger, int maxObjects) {
        this.ledger = Objects.requireNonNull(ledger);
        if (maxObjects <= 0) throw new IllegalArgumentException("positive binding bound required");
        this.maxObjects = maxObjects;
    }

    synchronized void bind(Object storage, Collection<Resource> resources) {
        Objects.requireNonNull(storage);
        Set<Resource> exact = Set.copyOf(resources);
        if (exact.isEmpty()) throw new IllegalArgumentException("storage needs a resource");
        if (!bindings.containsKey(storage) && bindings.size() >= maxObjects) {
            ledger.stop("native identity binding capacity exhausted");
            throw new IllegalStateException("native identity binding capacity exhausted");
        }
        bindings.computeIfAbsent(storage, ignored -> new HashSet<>()).addAll(exact);
    }

    /** Called by injected bytecode before the original store/mutator. */
    synchronized void before(Object storage, Object newReference, String site) {
        Set<Resource> resources = bindings.get(storage);
        if (resources == null) return;
        // Copy: binding an assigned alias can merge the same identity's set.
        Set<Resource> exact = Set.copyOf(resources);
        ledger.beforeWrite(exact, site);
        // Keep newly assigned references watched even if a future writer holds
        // them after a world/inventory lookup has moved on. Deep graph admission
        // is a separate binder responsibility, never implied by this one edge.
        if (newReference != null) bind(newReference, exact);
    }

    synchronized int boundObjects() { return bindings.size(); }
}
