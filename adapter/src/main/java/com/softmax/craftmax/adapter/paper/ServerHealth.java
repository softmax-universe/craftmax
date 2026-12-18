package com.softmax.craftmax.adapter.paper;

import java.util.function.DoubleSupplier;
import java.util.function.LongSupplier;

/** Poll the sampling deadline on the Paper thread and read metrics only when due. */
final class ServerHealth {
    @FunctionalInterface interface Sink { void accept(double tps, double mspt, long at); }
    private static final long INTERVAL_NANOS = 5_000_000_000L;
    private final DoubleSupplier tps, mspt;
    private final LongSupplier monotonic, epoch;
    private long lastSample;
    private final Sink sink;
    ServerHealth(DoubleSupplier tps, DoubleSupplier mspt, LongSupplier monotonic, LongSupplier epoch, Sink sink) {
        this.tps = tps;
        this.mspt = mspt;
        this.monotonic = monotonic;
        this.epoch = epoch;
        this.sink = sink;
        lastSample = monotonic.getAsLong();
    }
    void tick() {
        long now = monotonic.getAsLong();
        if (now - lastSample < INTERVAL_NANOS) return;
        lastSample = now;
        double rate = tps.getAsDouble(), time = mspt.getAsDouble();
        long at = epoch.getAsLong();
        if (Double.isFinite(rate) && Double.isFinite(time) && rate >= 0 && time >= 0 && at >= 0)
            sink.accept(Math.min(20, rate), time, at);
    }
}
