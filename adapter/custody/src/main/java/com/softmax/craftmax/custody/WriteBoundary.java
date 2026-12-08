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
            // Copy: binding an assigned alias can merge the same identity's set.
            Set<Resource> exact = resources == null ? Set.of() : Set.copyOf(resources);
            // Publication cannot launder a write admitted before this alias
            // became bound, including a write on another server thread.
            if (newReference != null && pending.containsKey(newReference)) ledger.bindingChanged(exact);
            if (!pending.containsKey(storage) && pending.size() >= maxObjects) {
                ledger.stop("native in-flight identity capacity exhausted");
                throw new IllegalStateException("native in-flight identity capacity exhausted");
            }
            CustodyLedger.Write write = ledger.beginWrite(exact, site);
            pending.merge(storage, 1, Math::addExact);
            write.onCompletion(() -> {
                int remaining = pending.get(storage) - 1;
                if (remaining == 0) pending.remove(storage); else pending.put(storage, remaining);
            });
            // Keep newly assigned references watched even if a future writer holds
            // them after a world/inventory lookup has moved on. This edge inherits
            // the already admitted operation, NOT arbitrary late binder authority.
            // Deep graph admission remains a separate binder responsibility.
            try {
                if (newReference != null && !exact.isEmpty()) bind(newReference, exact, true);
            } catch (RuntimeException | Error failure) { write.failed(); throw failure; }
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
