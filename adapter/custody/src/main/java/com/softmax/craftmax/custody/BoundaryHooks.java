package com.softmax.craftmax.custody;

/** Bootstrap-visible, authority-free entry point for injected pre-write hooks. */
public final class BoundaryHooks {
    private static volatile WriteBoundary boundary;
    private BoundaryHooks() {}
    static synchronized void install(WriteBoundary value) {
        if (boundary != null) throw new IllegalStateException("write boundary already installed");
        boundary = java.util.Objects.requireNonNull(value);
    }
    public static void before(Object storage, Object newReference, String site) {
        WriteBoundary current = boundary;
        if (current != null) current.before(storage, newReference, site);
    }
}
