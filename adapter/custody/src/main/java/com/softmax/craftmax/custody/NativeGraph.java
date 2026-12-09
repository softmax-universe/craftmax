package com.softmax.craftmax.custody;

import java.util.*;

/** Bounded identity closure. Readers are server-binder code, never plugin callbacks.
 * A reader must reject unknown layouts instead of treating them as leaves.
 * This does not certify the reader or the instrumentation's writer coverage. */
final class NativeGraph {
    @FunctionalInterface interface Reader {
        List<Object> children(Object value);
        default Object owner(Object value) { return null; }
        /** Recheck contextual invariants on retained original roots after a
         * delegate/backing mutation, before releasing the write barrier. */
        default void validatePublication(Object value) { }
        /** Fixed interpretation, read from this SAME closure at admission and
         * each publication. Not mutable terminals and never helper-writable. */
        default Dependencies dependencies(List<Object> closure, Set<CustodyLedger.Resource> resources) {
            return Dependencies.EMPTY;
        }
    }
    record Dependencies(List<BindingPlan.Edge> edges, List<BindingPlan.FixedStorage> storage) {
        static final Dependencies EMPTY = new Dependencies(List.of(), List.of());
        Dependencies {
            edges = List.copyOf(edges); storage = List.copyOf(storage);
            if (edges.stream().anyMatch(edge -> edge.graph() != null))
                throw new IllegalArgumentException("graph dependencies must be fixed");
        }
    }
    record Projection(List<Object> nodes, Dependencies dependencies) { }
    private final Reader reader;
    private final int maxNodes, maxEdges;

    NativeGraph(Reader reader, int maxNodes, int maxEdges) {
        this.reader = Objects.requireNonNull(reader);
        if (maxNodes <= 0 || maxEdges <= 0) throw new IllegalArgumentException("positive graph bounds required");
        this.maxNodes = maxNodes; this.maxEdges = maxEdges;
    }

    List<Object> closure(Object root) {
        Objects.requireNonNull(root);
        Set<Object> seen = Collections.newSetFromMap(new IdentityHashMap<>());
        ArrayDeque<Object> queue = new ArrayDeque<>();
        List<Object> result = new ArrayList<>();
        seen.add(root); queue.add(root);
        long edges = 0;
        while (!queue.isEmpty()) {
            Object value = queue.removeFirst();
            result.add(value);
            List<Object> children = Objects.requireNonNull(reader.children(value), "null graph edges");
            edges += children.size();
            if (edges > maxEdges) throw new IllegalStateException("native graph edge bound exceeded");
            for (Object child : children) {
                if (child == null || !seen.add(child)) continue;
                if (seen.size() > maxNodes) throw new IllegalStateException("native graph node bound exceeded");
                queue.addLast(child);
            }
        }
        return List.copyOf(result);
    }
    Object owner(Object value) { return reader.owner(value); }
    void validatePublication(Object value) { reader.validatePublication(value); }
    Projection project(Object root, Set<CustodyLedger.Resource> resources) {
        List<Object> nodes = closure(root);
        Dependencies dependencies = Objects.requireNonNull(reader.dependencies(nodes, resources));
        for (var edge : dependencies.edges())
            if (!edge.resources().equals(resources)) throw new IllegalArgumentException("dependency consumer mismatch");
        for (var storage : dependencies.storage())
            if (!storage.resources().equals(resources)) throw new IllegalArgumentException("dependency consumer mismatch");
        return new Projection(nodes, dependencies);
    }
}
