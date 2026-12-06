package com.softmax.craftmax.adapter.core;

import java.util.function.LongSupplier;

/** Server-thread state publication gate. Snapshot time cannot consume the send interval. */
public final class StateCadence {
    private final LongSupplier nanos;
    private long next;
    private boolean published;
    public StateCadence(LongSupplier nanos) { this.nanos = nanos; }
    public boolean publish(int perSecond, Runnable snapshotAndPublish) {
        if (perSecond < 1) throw new IllegalArgumentException("positive state frequency required");
        if (published && nanos.getAsLong() - next < 0) return false;
        snapshotAndPublish.run();
        next = nanos.getAsLong() + (1_000_000_000L + perSecond - 1) / perSecond;
        published = true;
        return true;
    }
    public void reset() { published = false; }
}
