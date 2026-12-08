package com.softmax.craftmax.custody;

import java.lang.reflect.Field;
import java.util.*;
import com.softmax.craftmax.custody.CustodyLedger.Resource;

/** Immutable server-binder input, NOT a coverage certificate or public grant.
 * Storage roots have a complete bounded reader. Fixed edges only watch the
 * exact owning field; they deliberately do NOT lease a moving entity/chunk.
 * Any attempted fixed-edge write loses custody, even under a helper permit.
 * Build the full ancestry separately and acquire once, never root-by-root. */
final class BindingPlan {
    record FixedStorage(Object root, Set<Resource> resources) {
        FixedStorage { Objects.requireNonNull(root); resources = exact(resources); }
    }
    record Storage(Object root, Set<Resource> resources, NativeGraph graph) {
        Storage { Objects.requireNonNull(root); resources = exact(resources); Objects.requireNonNull(graph); }
    }
    record Edge(Object owner, Field field, Set<Resource> resources, NativeGraph graph) {
        Edge { Objects.requireNonNull(owner); Objects.requireNonNull(field); resources = exact(resources); }
        // null graph = fixed ancestry edge, not a terminal mutable-storage edge
    }
    private final List<Storage> storage;
    private final List<FixedStorage> fixedStorage;
    private final List<Edge> edges;
    private final Set<Resource> resources;
    BindingPlan(List<Storage> storage, List<Edge> edges) {
        this(storage, edges, List.of());
    }
    BindingPlan(List<Storage> storage, List<Edge> edges, List<FixedStorage> fixedStorage) {
        this.storage = List.copyOf(storage); this.edges = List.copyOf(edges);
        this.fixedStorage = List.copyOf(fixedStorage);
        Set<Resource> all = new TreeSet<>();
        for (Storage root : this.storage) all.addAll(root.resources());
        for (Edge edge : this.edges) all.addAll(edge.resources());
        for (FixedStorage root : this.fixedStorage) all.addAll(root.resources());
        if (all.isEmpty()) throw new IllegalArgumentException("binding plan needs resources");
        resources = Set.copyOf(all);
    }
    private static Set<Resource> exact(Set<Resource> resources) {
        Set<Resource> exact = Set.copyOf(resources);
        if (exact.isEmpty()) throw new IllegalArgumentException("binding entry needs resources");
        return exact;
    }
    List<Storage> storage() { return storage; }
    List<FixedStorage> fixedStorage() { return fixedStorage; }
    List<Edge> edges() { return edges; }
    Set<Resource> resources() { return resources; }
}
