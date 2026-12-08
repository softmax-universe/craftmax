package com.softmax.craftmax.custody;

import java.util.*;

/** Bounded identity closure. Readers are server-binder code, never plugin callbacks.
 * A reader must reject unknown layouts instead of treating them as leaves.
 * This does not certify the reader or the instrumentation's writer coverage. */
final class NativeGraph {
    @FunctionalInterface interface Reader {
        List<Object> children(Object value);
        default Object owner(Object value) { return null; }
    }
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
}
